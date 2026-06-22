import type {
  Bounds,
  CandidateCategory,
  TapCandidate,
  UiElement,
} from '../model/types';
import { shortHash } from '../utils/hash';

/** タップ対象として強い要素タイプ。 */
const PRIMARY_TAPPABLE = new Set([
  'XCUIElementTypeButton',
  'XCUIElementTypeCell',
  'XCUIElementTypeLink',
  'XCUIElementTypeMenuItem',
]);

/** name/label があれば候補に含める弱い要素タイプ。 */
const SECONDARY_TAPPABLE = new Set([
  'XCUIElementTypeStaticText',
  'XCUIElementTypeImage',
  'XCUIElementTypeOther',
]);

/** 入力系・操作系で tap 探索に不向きなため除外する要素タイプ。 */
const SKIP_TYPES = new Set([
  'XCUIElementTypeTextField',
  'XCUIElementTypeSecureTextField',
  'XCUIElementTypeSearchField',
  'XCUIElementTypeTextView',
  'XCUIElementTypeSwitch',
  'XCUIElementTypeSlider',
  'XCUIElementTypePicker',
  'XCUIElementTypePickerWheel',
  'XCUIElementTypeKeyboard',
  'XCUIElementTypeKey',
]);

/** カテゴリごとの基本優先度 (大きいほど先に試す)。 */
const CATEGORY_PRIORITY: Record<CandidateCategory, number> = {
  tab: 100,
  nav: 80,
  cta: 60,
  list: 40,
  menu: 30,
  control: 15,
  // gesture は Vision LLM 経由でしか出ない (visionCandidates.ts 側で priority を上書きする)
  gesture: 70,
  other: 10,
};

/** カテゴリごとの基本信頼度。 */
const CATEGORY_CONFIDENCE: Record<CandidateCategory, number> = {
  tab: 0.9,
  nav: 0.8,
  cta: 0.7,
  list: 0.6,
  menu: 0.55,
  control: 0.5,
  gesture: 0.65,
  other: 0.3,
};

const CONTROL_WORDS = [
  'close',
  'back',
  'done',
  'cancel',
  'filter',
  'sort',
  '閉じる',
  '戻る',
  '完了',
  'キャンセル',
  'フィルタ',
  '絞り込',
  '並び替え',
  '並べ替え',
];

/**
 * ユーザー指定の重点機能キーワード。これらを含む候補は優先的に探索する
 * (友だち追加・招待リンク・通知・コメント・チャット 等を取りこぼさないため)。
 */
const TARGET_WORDS = [
  '追加',
  '招待',
  'invite',
  '通知',
  'コメント',
  'comment',
  'チャット',
  'chat',
  'メッセージ',
  'message',
  '友だち',
  'フレンド',
  'friend',
  'リンク',
];

function center(b: Bounds): { cx: number; cy: number } {
  return { cx: b.x + b.width / 2, cy: b.y + b.height / 2 };
}

function centerInside(outer: Bounds, inner: Bounds): boolean {
  const { cx, cy } = center(inner);
  return (
    cx >= outer.x &&
    cx <= outer.x + outer.width &&
    cy >= outer.y &&
    cy <= outer.y + outer.height
  );
}

function displayText(el: UiElement): string {
  return (el.label || el.name || el.value || '').trim();
}

function detectCategory(el: UiElement): CandidateCategory {
  if (el.ancestorTypes.includes('XCUIElementTypeTabBar')) return 'tab';
  if (el.ancestorTypes.includes('XCUIElementTypeNavigationBar')) return 'nav';
  if (el.type === 'XCUIElementTypeCell') return 'list';
  if (
    el.type === 'XCUIElementTypeMenuItem' ||
    el.ancestorTypes.includes('XCUIElementTypeMenu')
  ) {
    return 'menu';
  }
  const text = `${el.label} ${el.name}`.toLowerCase();
  if (CONTROL_WORDS.some((w) => text.includes(w))) return 'control';
  if (el.type === 'XCUIElementTypeButton' || el.type === 'XCUIElementTypeLink') {
    return 'cta';
  }
  return 'other';
}

function isVisibleOnScreen(
  el: UiElement,
  win: { width: number; height: number }
): boolean {
  const b = el.bounds;
  if (b.width <= 1 || b.height <= 1) return false;
  const { cx, cy } = center(b);
  if (cx < 0 || cy < 0 || cx > win.width || cy > win.height) return false;
  // 画面ほぼ全体を覆うコンテナは tap 対象にしない
  const coversScreen = b.width >= win.width * 0.98 && b.height >= win.height * 0.95;
  if (coversScreen) return false;
  return true;
}

function buildCandidate(
  el: UiElement,
  win: { width: number; height: number }
): TapCandidate {
  const category = detectCategory(el);
  const text = displayText(el);

  let priority = CATEGORY_PRIORITY[category];
  let confidence = CATEGORY_CONFIDENCE[category];

  if (text) {
    priority += 5;
    confidence += 0.05;
  }
  if (el.accessible) {
    priority += 3;
  }
  // 横幅の広いボタンは主要 CTA とみなして加点
  if (category === 'cta' && el.bounds.width >= win.width * 0.5) {
    priority += 12;
    confidence += 0.05;
  }
  // 画面上部に近いほど (タブ/ナビ以外も) わずかに加点して安定ソート
  priority += Math.max(0, 4 - (center(el.bounds).cy / Math.max(win.height, 1)) * 4);

  // ユーザー指定の重点機能 (追加/招待/通知/コメント/チャット 等) は優先的に探索する
  if (
    TARGET_WORDS.some((w) =>
      `${el.label} ${el.name} ${el.value}`.toLowerCase().includes(w.toLowerCase())
    )
  ) {
    priority += 35;
    confidence += 0.05;
  }

  confidence = Math.min(1, Number(confidence.toFixed(3)));

  const reason = buildReason(category, el, text);
  const elementId = `el_${shortHash(
    `${el.type}|${el.indexPath}|${text}|${el.bounds.x},${el.bounds.y},${el.bounds.width},${el.bounds.height}`
  )}`;

  return {
    elementId,
    label: el.label,
    name: el.name,
    value: el.value,
    type: el.type,
    bounds: el.bounds,
    confidence,
    reason,
    category,
    priority: Number(priority.toFixed(3)),
  };
}

function buildReason(
  category: CandidateCategory,
  el: UiElement,
  text: string
): string {
  const labelPart = text ? `「${text}」` : '(ラベルなし)';
  switch (category) {
    case 'tab':
      return `ボトムタブ内の要素${labelPart}`;
    case 'nav':
      return `ナビゲーションバー内の要素${labelPart}`;
    case 'cta':
      return `主要アクション候補${labelPart} (${el.type})`;
    case 'list':
      return `リスト/カード項目${labelPart}`;
    case 'menu':
      return `メニュー項目${labelPart}`;
    case 'control':
      return `閉じる/戻る/フィルタ等の操作${labelPart}`;
    default:
      return `その他のタップ候補${labelPart} (${el.type})`;
  }
}

/**
 * UIツリーから tap 候補を抽出し、優先度の高い順に並べて返す。
 *
 * 優先順位: bottom tab > navigation item > primary CTA > list/card item
 *           > menu item > close/back/filter/sort。
 */
export function extractCandidates(
  elements: UiElement[],
  windowSize: { width: number; height: number }
): TapCandidate[] {
  const win = {
    width: windowSize.width > 0 ? windowSize.width : 1,
    height: windowSize.height > 0 ? windowSize.height : 1,
  };

  const primary: TapCandidate[] = [];
  const secondary: TapCandidate[] = [];

  for (const el of elements) {
    if (SKIP_TYPES.has(el.type)) continue;
    // ソフトウェアキーボードのキー・機能ボタンは探索対象にしない
    // (キーボード状態が別画面として登録され、探索の深さ・回数が浪費される問題への対策)
    if (el.ancestorTypes.includes('XCUIElementTypeKeyboard')) continue;
    if (!el.enabled || !el.visible) continue;
    if (!isVisibleOnScreen(el, win)) continue;

    const isPrimary = PRIMARY_TAPPABLE.has(el.type);
    const isSecondary = SECONDARY_TAPPABLE.has(el.type);
    if (!isPrimary && !isSecondary) continue;

    const text = displayText(el);
    // 弱いタイプはテキスト or accessible がないとノイズになるので除外
    if (isSecondary && !text && !el.accessible) continue;

    const candidate = buildCandidate(el, win);
    if (isPrimary) primary.push(candidate);
    else secondary.push(candidate);
  }

  // primary に内包される secondary は重複なので除外する
  const survivingSecondary = secondary.filter(
    (s) => !primary.some((p) => p !== s && centerInside(p.bounds, s.bounds))
  );

  const all = dedupe([...primary, ...survivingSecondary]);
  all.sort((a, b) => b.priority - a.priority);
  return all;
}

/**
 * a11y 由来の候補と Vision LLM 由来の候補をマージする。
 * - Vision の gesture='tap' 候補のうち、a11y 候補と同じ場所のものは a11y を優先 (重複排除)
 * - Vision の非タップ候補 (longPress / edgeSwipe / doubleTap 等) は a11y では拾えないので常に保持
 * - マージ後は priority 降順でソートして返す
 */
export function mergeCandidates(
  a11y: TapCandidate[],
  vision: TapCandidate[]
): TapCandidate[] {
  if (vision.length === 0) return a11y;

  const VICINITY = 28; // 論理ポイント。同一タップとみなす距離

  const a11yCenters = a11y.map((c) => center(c.bounds));
  const a11yLabels = new Set(
    a11y
      .map((c) => (c.label || c.name || c.value).trim().toLowerCase())
      .filter((s) => s.length > 0)
  );

  const surviving: TapCandidate[] = [];
  for (const v of vision) {
    const isTap = (v.gesture ?? 'tap') === 'tap';
    if (isTap) {
      const vc = center(v.bounds);
      // 同一座標近傍に a11y 候補がある → Vision のタップ提案は破棄
      const nearA11y = a11yCenters.some(
        (p) => Math.abs(p.cx - vc.cx) <= VICINITY && Math.abs(p.cy - vc.cy) <= VICINITY
      );
      if (nearA11y) continue;
      // ラベル文字列が a11y の何かと一致する → 同じ要素を別座標で指してると見て破棄
      const vLabel = (v.label || '').trim().toLowerCase();
      if (vLabel && a11yLabels.has(vLabel)) continue;
    }
    surviving.push(v);
  }

  const merged = [...a11y, ...surviving];
  merged.sort((a, b) => b.priority - a.priority);
  return merged;
}

/** ほぼ同じ位置・同じテキストの候補を 1 件にまとめる。 */
function dedupe(candidates: TapCandidate[]): TapCandidate[] {
  const seen = new Map<string, TapCandidate>();
  for (const c of candidates) {
    const { cx, cy } = center(c.bounds);
    const key = `${Math.round(cx / 8)}:${Math.round(cy / 8)}:${(
      c.label ||
      c.name ||
      c.value
    ).trim()}`;
    const existing = seen.get(key);
    if (!existing || c.priority > existing.priority) {
      seen.set(key, c);
    }
  }
  return [...seen.values()];
}
