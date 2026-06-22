import sharp from 'sharp';
import type { ScreenSignature, UiElement } from '../model/types';
import { shortHash, bitSimilarity } from '../utils/hash';

// --- 同一画面判定のしきい値 (調整可能) ---
/** 構造 cosine 類似度がこの値以上なら「構造が同じ」とみなす。 */
const STRUCTURAL_SAME = 0.92;
/** ラベル集合の Jaccard 類似度がこの値以上なら「内容が近い」。 */
const LABEL_SAME = 0.6;
/** スクリーンショット pHash の類似度がこの値以上なら「内容が近い」。 */
const PHASH_SAME = 0.88;

const MAX_LABELS = 24;

function displayText(el: UiElement): string {
  return (el.label || el.name || el.value || '').trim();
}

function normalize(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** キーボード関連の要素タイプ。 */
const KEYBOARD_TYPES = new Set(['XCUIElementTypeKeyboard', 'XCUIElementTypeKey']);

/**
 * ソフトウェアキーボード配下の要素を除いた配列を返す。
 * 画面同一判定をキーボードの有無・種類 (日本語/QWERTY/絵文字) に左右されないよう、
 * 署名計算・ラベル抽出・タイトル抽出の前にこのフィルタを通す。
 */
export function withoutKeyboard(elements: UiElement[]): UiElement[] {
  return elements.filter(
    (e) =>
      !KEYBOARD_TYPES.has(e.type) &&
      !e.ancestorTypes.some((t) => KEYBOARD_TYPES.has(t))
  );
}

/**
 * 署名から除外する揮発的ラベル (時刻・相対時刻・動画の再生位置など) を判定する。
 * これらは同じ画面でも毎回変わるため、署名に含めると同一画面が別画面に分裂し、
 * 戻り判定 (isReturnMatch) も失敗しやすくなる。
 */
export function isVolatileLabel(text: string): boolean {
  const t = text.trim();
  if (!t) return true;
  if (/^[-−+]?\d{1,2}:\d{2}(:\d{2})?$/.test(t)) return true; // 0:10 / 04:40 / 1:02:03
  if (/^\d+(\.\d+)?$/.test(t)) return true; // 純粋な数値
  if (/(経過|残り|分前|時間前|日前|秒前|前に戻る|先に進む)/.test(t)) return true;
  if (/^(今日|昨日|たった今|now)/i.test(t)) return true;
  return false;
}

// =========================================================
// perceptual hash (dHash)
// =========================================================

/**
 * スクリーンショット (PNG) の dHash を 64bit のビット列文字列で返す。
 * 失敗時は空文字列を返す (pHash 比較はスキップされる)。
 */
export async function computePerceptualHash(png: Buffer): Promise<string> {
  if (!png || png.length === 0) return '';
  try {
    const width = 9;
    const height = 8;
    const { data, info } = await sharp(png)
      .greyscale()
      .resize(width, height, { fit: 'fill' })
      .raw()
      .toBuffer({ resolveWithObject: true });
    const ch = info.channels;
    let bits = '';
    for (let row = 0; row < height; row++) {
      for (let col = 0; col < width - 1; col++) {
        const left = data[(row * width + col) * ch];
        const right = data[(row * width + col + 1) * ch];
        bits += left < right ? '1' : '0';
      }
    }
    return bits;
  } catch {
    return '';
  }
}

// =========================================================
// 構造シグネチャ
// =========================================================

/**
 * UIツリーの構造シグネチャを計算する。
 * - structuralSig: type@depth ごとの出現数 (cosine 類似度に使う)
 * - structuralKey: type@depth の集合 (templateId のもとになる。件数差に寛容)
 */
export function computeStructural(elements: UiElement[]): {
  structuralSig: string;
  structuralKey: string;
} {
  const counts = new Map<string, number>();
  for (const el of elements) {
    const key = `${el.type}@${el.depth}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const sortedKeys = [...counts.keys()].sort();
  const structuralSig = sortedKeys.map((k) => `${k}:${counts.get(k)}`).join(';');
  const structuralKey = sortedKeys.join(';');
  return { structuralSig, structuralKey };
}

function parseSig(sig: string): Map<string, number> {
  const map = new Map<string, number>();
  for (const part of sig.split(';')) {
    if (!part) continue;
    const idx = part.lastIndexOf(':');
    if (idx < 0) continue;
    map.set(part.slice(0, idx), Number(part.slice(idx + 1)) || 0);
  }
  return map;
}

function cosine(a: Map<string, number>, b: Map<string, number>): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  const keys = new Set([...a.keys(), ...b.keys()]);
  for (const k of keys) {
    const va = a.get(k) ?? 0;
    const vb = b.get(k) ?? 0;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function jaccard(a: string[], b: string[]): number {
  const setA = new Set(a);
  const setB = new Set(b);
  if (setA.size === 0 && setB.size === 0) return 1;
  let inter = 0;
  for (const x of setA) {
    if (setB.has(x)) inter++;
  }
  const union = setA.size + setB.size - inter;
  return union === 0 ? 0 : inter / union;
}

// =========================================================
// ラベル / タイトル抽出
// =========================================================

/** 画面の主要ラベル (表示用、原文のまま) を抽出する。 */
export function extractLabels(elements: UiElement[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const el of elements) {
    if (
      el.type !== 'XCUIElementTypeStaticText' &&
      el.type !== 'XCUIElementTypeButton' &&
      el.type !== 'XCUIElementTypeCell' &&
      el.type !== 'XCUIElementTypeNavigationBar'
    ) {
      continue;
    }
    const text = displayText(el);
    if (!text) continue;
    const clipped = text.length > 80 ? `${text.slice(0, 80)}…` : text;
    const key = normalize(clipped);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clipped);
    if (out.length >= MAX_LABELS) break;
  }
  return out;
}

/** 画面タイトルを推定する (ナビバー名 > 上部テキスト > 最初のラベル)。 */
export function extractTitle(
  allElements: UiElement[],
  windowSize: { width: number; height: number }
): string {
  const clip = (t: string): string => (t.length > 80 ? `${t.slice(0, 80)}…` : t);
  // キーボードのキー (「→」等) がタイトルに化けないよう除外する
  const elements = withoutKeyboard(allElements);

  const navBar = elements.find(
    (e) => e.type === 'XCUIElementTypeNavigationBar' && (e.name || e.label).trim()
  );
  if (navBar) return clip((navBar.name || navBar.label).trim());

  const navText = elements.find(
    (e) =>
      e.type === 'XCUIElementTypeStaticText' &&
      e.ancestorTypes.includes('XCUIElementTypeNavigationBar') &&
      displayText(e)
  );
  if (navText) return clip(displayText(navText));

  const topTexts = elements
    .filter(
      (e) =>
        e.type === 'XCUIElementTypeStaticText' &&
        displayText(e) &&
        e.bounds.height > 0 &&
        e.bounds.y < windowSize.height * 0.25
    )
    .sort((a, b) => a.bounds.y - b.bounds.y);
  if (topTexts.length > 0) return clip(displayText(topTexts[0]));

  const any = elements.find((e) => displayText(e));
  return any ? clip(displayText(any)) : '';
}

// =========================================================
// シグネチャの組み立てと比較
// =========================================================

/** 1 画面分のシグネチャ (構造 + pHash + ラベル集合) を組み立てる。 */
export async function buildSignature(
  elements: UiElement[],
  png: Buffer
): Promise<ScreenSignature> {
  // キーボード配下を除外し、揮発的ラベルを落としてから署名を計算する
  // (キーボードの有無や時刻表示の変動で同一画面が分裂しないように)
  const stable = withoutKeyboard(elements);
  const { structuralSig, structuralKey } = computeStructural(stable);
  const pHash = await computePerceptualHash(png);
  const labelSet = extractLabels(stable)
    .map(normalize)
    .filter((t) => !isVolatileLabel(t))
    .slice(0, MAX_LABELS);
  return { structuralSig, structuralKey, pHash, labelSet };
}

export interface SignatureComparison {
  /** 同一画面 (同じ画面とみなして再探索しない)。 */
  sameScreen: boolean;
  /** 同一テンプレート (構造は同じだが内容が違う = リスト詳細など)。 */
  sameTemplate: boolean;
  structuralScore: number;
  labelScore: number;
  pHashScore: number;
}

/**
 * 2 つのシグネチャを比較する。
 * - 構造が十分近く、かつ内容 (ラベル or pHash) も近ければ「同一画面」。
 * - 構造キーが一致すれば「同一テンプレート」(内容違いでも同テンプレ)。
 */
export function compareSignatures(
  a: ScreenSignature,
  b: ScreenSignature
): SignatureComparison {
  const structuralScore = cosine(parseSig(a.structuralSig), parseSig(b.structuralSig));
  const labelScore = jaccard(a.labelSet, b.labelSet);
  const pHashScore =
    a.pHash && b.pHash ? bitSimilarity(a.pHash, b.pHash) : 0;

  const structureClose = structuralScore >= STRUCTURAL_SAME;
  const contentClose = labelScore >= LABEL_SAME || pHashScore >= PHASH_SAME;
  const sameScreen = structureClose && contentClose;
  const sameTemplate = a.structuralKey === b.structuralKey;

  return { sameScreen, sameTemplate, structuralScore, labelScore, pHashScore };
}

/** シグネチャから templateId を生成する (同じ構造なら同じ ID)。 */
export function templateIdOf(sig: ScreenSignature): string {
  return `tpl_${shortHash(sig.structuralKey, 10)}`;
}

/**
 * 「戻り先の画面に到達できたか」を判定するゆるい一致。
 * 完全一致 (sameScreen) でなくても、同一テンプレート (構造が同じ) であれば
 * 同じ画面に戻れたとみなす。動画再生位置の違いやリスト内容の変動で
 * 内容シグネチャがずれても、戻る操作の成功を取りこぼさないための判定。
 */
export function isReturnMatch(a: ScreenSignature, b: ScreenSignature): boolean {
  const cmp = compareSignatures(a, b);
  return cmp.sameScreen || (cmp.sameTemplate && cmp.structuralScore >= 0.85);
}
