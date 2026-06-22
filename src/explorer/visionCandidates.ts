import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { resolveAnthropicAuth, type Config } from '../config';
import type {
  Bounds,
  CandidateCategory,
  Gesture,
  TapCandidate,
} from '../model/types';
import { shortHash } from '../utils/hash';
import { logger, errorMessage } from '../utils/logger';

/**
 * Vision LLM 出力の zod スキーマ。Claude の戻り値検証に使う。
 * 余計なフィールドは許容するが、必須項目は厳しめに型を見る。
 */
const VisionGestureSchema = z.enum([
  'tap',
  'longPress',
  'doubleTap',
  'edgeSwipeRight',
  'edgeSwipeLeft',
  'swipeUp',
  'swipeDown',
  'swipeLeft',
  'swipeRight',
]);

const VisionCandidateSchema = z.object({
  label: z.string().min(1),
  gesture: VisionGestureSchema,
  x: z.number(),
  y: z.number(),
  reason: z.string().default(''),
  expectedOutcome: z.string().default(''),
  confidence: z.number().min(0).max(1).default(0.6),
  // category は LLM が任意に返してよいが、未指定なら 'gesture' を割り当てる
  category: z
    .enum(['tab', 'nav', 'cta', 'list', 'menu', 'control', 'gesture', 'other'])
    .optional(),
});

const VisionResponseSchema = z.object({
  candidates: z.array(VisionCandidateSchema),
});

export interface VisionInput {
  /** スクリーンショット PNG (base64)。 */
  pngBase64: string;
  /** 論理ポイントでのウィンドウサイズ。Claude には正規化座標として渡す。 */
  windowSize: { width: number; height: number };
  /** 画面タイトル (Claude へのコンテキスト)。 */
  title: string;
  /** 画面上の主要ラベル (Claude へのコンテキスト)。重複検出にも使う。 */
  labels: string[];
  /** a11y で既に抽出済みの候補ラベル。Claude に重複しないよう伝える。 */
  existingLabels: string[];
  /** 探索済みの画面タイトル (任意。"未訪問領域へ" の誘導用)。 */
  visitedTitles?: string[];
}

/**
 * Vision LLM (Claude) を呼び出して、a11y ツリーには現れない隠しジェスチャ候補や
 * 視覚的慣習に基づくタップ候補を抽出する。失敗時 (API エラー・JSON 不正・キー未設定等)
 * は空配列を返す ＝ 既存の a11y 候補だけで探索を継続する。
 */
export async function extractVisionCandidates(
  config: Config,
  input: VisionInput
): Promise<TapCandidate[]> {
  if (!config.visionEnabled) return [];
  const auth = resolveAnthropicAuth(config);
  if (!auth) {
    logger.debug(
      'ANTHROPIC_API_KEY / ANTHROPIC_AUTH_TOKEN が未設定のため Vision 抽出をスキップ'
    );
    return [];
  }
  if (!input.pngBase64) return [];

  // 値の形式で API キー (x-api-key) か OAuth トークン (Bearer) かを自動判定する。
  const client =
    auth.kind === 'apiKey'
      ? new Anthropic({ apiKey: auth.value })
      : new Anthropic({ authToken: auth.value });
  const prompt = buildPrompt(input, config.visionMaxCandidatesPerScreen);

  let text: string;
  try {
    const response = await client.messages.create({
      model: config.visionModel,
      max_tokens: 1500,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'image',
              source: { type: 'base64', media_type: 'image/png', data: input.pngBase64 },
            },
            { type: 'text', text: prompt },
          ],
        },
      ],
    });
    text = extractText(response);
  } catch (err) {
    logger.warn(`Vision LLM 呼び出しに失敗 (継続): ${errorMessage(err)}`);
    return [];
  }

  let parsed: z.infer<typeof VisionResponseSchema>;
  try {
    const json = parseJson(text);
    parsed = VisionResponseSchema.parse(json);
  } catch (err) {
    logger.warn(`Vision LLM の応答 JSON を解析できませんでした (継続): ${errorMessage(err)}`);
    logger.debug(`応答本文: ${text.slice(0, 400)}`);
    return [];
  }

  const candidates = parsed.candidates
    .map((raw) => toTapCandidate(raw, input.windowSize))
    .filter((c): c is TapCandidate => c !== null);

  logger.info(`Vision LLM 候補: ${candidates.length} 件抽出`);
  return candidates;
}

function extractText(
  response: Anthropic.Messages.Message
): string {
  for (const block of response.content) {
    if (block.type === 'text') return block.text;
  }
  return '';
}

/**
 * Claude の応答テキストから JSON 部分を取り出す。
 * モデルが ```json ... ``` で囲んでくる場合や、説明文を前後に付けてくる場合に備え、
 * 最初の '{' から最後の '}' までを切り出して JSON.parse する。
 */
function parseJson(text: string): unknown {
  const trimmed = text.trim();
  const direct = tryParse(trimmed);
  if (direct !== undefined) return direct;
  const fenced = /```(?:json)?\s*([\s\S]*?)```/m.exec(trimmed);
  if (fenced) {
    const inner = tryParse(fenced[1].trim());
    if (inner !== undefined) return inner;
  }
  const first = trimmed.indexOf('{');
  const last = trimmed.lastIndexOf('}');
  if (first >= 0 && last > first) {
    const sliced = tryParse(trimmed.slice(first, last + 1));
    if (sliced !== undefined) return sliced;
  }
  throw new Error('Vision response did not contain JSON');
}

function tryParse(text: string): unknown | undefined {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * Vision 候補 1 件を TapCandidate に正規化する。
 * - 座標を window 範囲にクランプ
 * - 既存 TapCandidate と同じ形にするため bounds を合成 (40x40 の小箱)
 * - source='vision' を立て、後段で a11y 候補と区別できるようにする
 */
function toTapCandidate(
  raw: z.infer<typeof VisionCandidateSchema>,
  win: { width: number; height: number }
): TapCandidate | null {
  const width = Math.max(1, win.width);
  const height = Math.max(1, win.height);
  const x = clamp(raw.x, 0, width);
  const y = clamp(raw.y, 0, height);
  // 画面外候補は捨てる (Vision がたまに変な座標を返すことがあるため)
  if (x <= 0 || y <= 0 || x >= width || y >= height) return null;

  const bounds: Bounds = {
    x: Math.max(0, Math.round(x - 20)),
    y: Math.max(0, Math.round(y - 20)),
    width: 40,
    height: 40,
  };
  const category: CandidateCategory = raw.category ?? 'gesture';
  const gesture: Gesture = raw.gesture;
  const label = raw.label.trim();

  // Vision 候補の優先度。a11y 候補と並べた時に「a11y より少し下」になるよう設計。
  // ただし非タップジェスチャは a11y では拾えないので加点して優先する。
  let priority = 45 + raw.confidence * 30;
  if (gesture !== 'tap') priority += 25;

  return {
    elementId: `vx_${shortHash(`${label}|${gesture}|${x},${y}`)}`,
    label,
    name: '',
    value: '',
    type: 'VisionCandidate',
    bounds,
    confidence: Number(raw.confidence.toFixed(3)),
    reason: composeReason(raw),
    category,
    priority: Number(priority.toFixed(3)),
    gesture,
    source: 'vision',
    expectedOutcome: raw.expectedOutcome || undefined,
  };
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function composeReason(raw: z.infer<typeof VisionCandidateSchema>): string {
  const head = `Vision: ${raw.gesture}`;
  const reason = raw.reason ? ` — ${raw.reason}` : '';
  const outcome = raw.expectedOutcome ? ` (予測: ${raw.expectedOutcome})` : '';
  return `${head}${reason}${outcome}`;
}

function buildPrompt(input: VisionInput, maxCandidates: number): string {
  const labels = input.labels.slice(0, 12).join(' / ') || '(なし)';
  const existing = input.existingLabels.slice(0, 16).join(' / ') || '(なし)';
  const visited = (input.visitedTitles ?? []).slice(0, 12).join(' / ') || '(なし)';
  const { width, height } = input.windowSize;

  return [
    'あなたはiOSアプリの画面遷移を網羅探索しているエージェントの Vision サブシステムです。',
    'スクリーンショットを見て、人間が触る可能性が高いタップ・ジェスチャ候補を JSON で返してください。',
    '',
    '## 重要指針 (必ず守る)',
    '1. **アクセシビリティツリーに現れない隠しジェスチャを最優先で発見する**',
    '   例: Instagram ストーリーは画面右端タップで次の投稿。長押しでメニュー表示。',
    '       ダブルタップで like。エッジスワイプで戻る/進む。スクロール先の領域。',
    '       カードを左右スワイプして並べ替え/削除。スワイプアップで詳細表示。',
    '2. **既に抽出済みの a11y 候補と重複しない**: 下記リストの label と同じ要素は出さない。',
    '3. **危険操作は出さない**: 購入/課金/送信/投稿/削除/退会/ログアウト/サインアウト/ブロック/通報/シェア/電話/予約確定。',
    '4. **探索の前提を壊す操作も出さない**: ログイン状態破棄、アプリ強制終了、アカウント切替。',
    `5. 座標は論理ポイント (window ${width}×${height}) に正規化して返す。原点は左上 (0,0)。`,
    '6. 確信が低い候補は出さない (confidence < 0.4 は除外)。',
    '',
    '## 現在の画面コンテキスト',
    `- タイトル: ${input.title || '(不明)'}`,
    `- 画面上のラベル: ${labels}`,
    `- a11y で既に抽出済み (重複させない): ${existing}`,
    `- 既に探索済みの画面: ${visited}`,
    '',
    '## 出力フォーマット',
    'JSON のみ。マークダウンのコードフェンスや説明文は付けない。',
    '```',
    '{',
    '  "candidates": [',
    '    {',
    '      "label": "ストーリーを次に進める",',
    '      "gesture": "tap",',
    `      "x": ${Math.round(width * 0.9)},`,
    `      "y": ${Math.round(height * 0.5)},`,
    '      "reason": "ストーリー画面は右端タップで次の投稿に進むのが慣習",',
    '      "expectedOutcome": "次のストーリー投稿が表示される",',
    '      "confidence": 0.85,',
    '      "category": "gesture"',
    '    }',
    '  ]',
    '}',
    '```',
    '',
    'gesture は以下のいずれか:',
    '  tap, longPress, doubleTap, edgeSwipeRight, edgeSwipeLeft,',
    '  swipeUp, swipeDown, swipeLeft, swipeRight',
    'category は tab/nav/cta/list/menu/control/gesture/other のいずれか (省略可、省略時は gesture)。',
    `最大 ${maxCandidates} 件、確信度の高い順。候補が無ければ空配列 []。`,
  ].join('\n');
}
