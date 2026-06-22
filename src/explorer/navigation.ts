import type { AppiumDriver } from '../appium/driver';
import { tapAt, swipe, sleep, relaunchApp } from '../appium/actions';
import { getPageSource, parseSource } from '../appium/source';
import type { Bounds, ScreenSignature, TapAction, UiElement } from '../model/types';
import { isReturnMatch } from './screenIdentity';
import { logger } from '../utils/logger';

/** 戻る系ボタンとみなすラベル/名前のキーワード。 */
const BACK_WORDS = [
  'close',
  'done',
  'cancel',
  'back',
  'dismiss',
  'discard',
  '戻る',
  'もどる',
  '閉じる',
  '完了',
  'キャンセル',
  '破棄',
  '×',
  '✕',
  '✖',
  '＜',
  '‹',
  '◀',
];

type BackStrategy =
  | { kind: 'tap'; method: string; x: number; y: number }
  | { kind: 'swipe'; method: string; from: { x: number; y: number }; to: { x: number; y: number } };

function center(b: Bounds): { x: number; y: number } {
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

/**
 * 戻る操作の候補を、成功しやすい順に組み立てる。
 *  1. iOS エッジスワイプ戻る (左端→右) — プッシュ遷移に強い
 *  2. ナビゲーションバー左端のボタン
 *  3. Close/Done/Cancel/破棄/戻る/閉じる 等のラベルを持つボタン
 *  4. シートを下方向にスワイプして閉じる — モーダル/シートに有効
 *  5. 左上付近の back affordance (固定座標)
 */
function buildBackStrategies(
  elements: UiElement[],
  win: { width: number; height: number }
): BackStrategy[] {
  const strategies: BackStrategy[] = [];

  // 1. iOS エッジスワイプ戻る
  strategies.push({
    kind: 'swipe',
    method: 'iOSエッジスワイプ戻る',
    from: { x: 2, y: win.height * 0.5 },
    to: { x: win.width * 0.92, y: win.height * 0.5 },
  });

  // 2. ナビゲーションバー内の左端ボタン
  const navButtons = elements
    .filter(
      (e) =>
        e.type === 'XCUIElementTypeButton' &&
        e.ancestorTypes.includes('XCUIElementTypeNavigationBar') &&
        e.enabled &&
        e.bounds.width > 0 &&
        e.bounds.height > 0
    )
    .sort((a, b) => a.bounds.x - b.bounds.x);
  if (navButtons.length > 0) {
    const c = center(navButtons[0].bounds);
    strategies.push({ kind: 'tap', method: 'iOS戻るボタン(ナビバー左端)', x: c.x, y: c.y });
  }

  // 3. 戻る系ラベルを持つボタン
  for (const el of elements) {
    if (el.type !== 'XCUIElementTypeButton' || !el.enabled) continue;
    if (el.bounds.width <= 0 || el.bounds.height <= 0) continue;
    const text = `${el.label} ${el.name}`.toLowerCase();
    const hit = BACK_WORDS.find((w) => text.includes(w.toLowerCase()));
    if (hit) {
      const c = center(el.bounds);
      const labelText = (el.label || el.name).trim() || hit;
      strategies.push({ kind: 'tap', method: `戻る系ボタン(${labelText})`, x: c.x, y: c.y });
    }
  }

  // 4. シートを下スワイプして閉じる (モーダル/ボトムシート向け)
  strategies.push({
    kind: 'swipe',
    method: 'シート下スワイプで閉じる',
    from: { x: win.width * 0.5, y: win.height * 0.04 },
    to: { x: win.width * 0.5, y: win.height * 0.78 },
  });

  // 5. 左上付近の back affordance (固定座標)
  strategies.push({
    kind: 'tap',
    method: '左上back affordance(座標)',
    x: Math.max(20, win.width * 0.06),
    y: Math.max(52, win.height * 0.07),
  });

  return dedupeStrategies(strategies);
}

function dedupeStrategies(list: BackStrategy[]): BackStrategy[] {
  const seen = new Set<string>();
  const out: BackStrategy[] = [];
  for (const s of list) {
    const key =
      s.kind === 'tap'
        ? `tap:${Math.round(s.x / 6)}:${Math.round(s.y / 6)}`
        : `swipe:${s.method}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  return out;
}

export interface BackResult {
  ok: boolean;
  method: string;
}

/** goBack が現在画面を撮り直すためのコールバック型。 */
export type CaptureSignatureFn = () => Promise<{
  signature: ScreenSignature;
  elements: UiElement[];
  windowSize: { width: number; height: number };
}>;

async function runStrategy(driver: AppiumDriver, strat: BackStrategy): Promise<void> {
  if (strat.kind === 'tap') {
    await tapAt(driver, strat.x, strat.y);
  } else {
    await swipe(driver, strat.from, strat.to);
  }
}

/**
 * 戻り先 (targetSig) の画面へ戻る操作を、成功しやすい順に試す。
 * 各試行のあと画面を撮り直し、targetSig とゆるく一致したら成功とみなす。
 * すべて失敗したら ok:false (呼び出し側で再起動+リプレイにフォールバック)。
 */
export async function goBack(
  driver: AppiumDriver,
  current: { elements: UiElement[]; windowSize: { width: number; height: number } },
  targetSig: ScreenSignature,
  capture: CaptureSignatureFn
): Promise<BackResult> {
  const strategies = buildBackStrategies(current.elements, current.windowSize);

  for (const strat of strategies) {
    logger.debug(`戻る操作を試行: ${strat.method}`);
    try {
      await runStrategy(driver, strat);
      await sleep(1100);
    } catch (err) {
      logger.debug(`戻る操作に失敗 (次の方法へ): ${String(err)}`);
      continue;
    }
    const after = await capture();
    if (isReturnMatch(after.signature, targetSig)) {
      logger.debug(`戻る操作に成功: ${strat.method}`);
      return { ok: true, method: strat.method };
    }
  }
  return { ok: false, method: 'none' };
}

/**
 * アプリを再起動し、保存済みの探索パスを再現する。
 * 各ステップではラベルから要素を再探索し、見つかればその要素の中心を tap する
 * (座標固定のリプレイは深い画面ほどズレて失敗するため、ラベル優先で再現性を上げる)。
 * goBack が失敗したときのフォールバック。
 */
export async function replayPath(
  driver: AppiumDriver,
  bundleId: string,
  path: TapAction[]
): Promise<void> {
  logger.info(`アプリを再起動し探索パスを再現します (${path.length} ステップ)`);
  await relaunchApp(driver, bundleId);
  for (const step of path) {
    try {
      const point = await resolveStepPoint(driver, step);
      await tapAt(driver, point.x, point.y);
      await sleep(1100);
    } catch (err) {
      logger.warn(`パス再現中の tap に失敗 (継続): ${String(err)}`);
    }
  }
}

/**
 * リプレイ時、ステップのラベルから現在画面の要素を再探索して tap 座標を解決する。
 * ラベルが一致する可視要素が見つかればその中心を、見つからなければ記録座標を返す
 * (左右ページング等の合成タップはラベルが要素に無いので記録座標が使われる)。
 */
async function resolveStepPoint(
  driver: AppiumDriver,
  step: TapAction
): Promise<{ x: number; y: number }> {
  const fallback = { x: step.x, y: step.y };
  const label = step.label.trim();
  if (!label || label.length > 40) return fallback;
  try {
    const elements = parseSource(await getPageSource(driver));
    const hit = elements.find((e) => {
      if (e.bounds.width <= 1 || e.bounds.height <= 1) return false;
      const text = `${e.label} ${e.name} ${e.value}`.trim();
      return text === label || (label.length >= 2 && text.includes(label));
    });
    if (hit) {
      return {
        x: hit.bounds.x + hit.bounds.width / 2,
        y: hit.bounds.y + hit.bounds.height / 2,
      };
    }
  } catch {
    /* 取得失敗時は記録座標にフォールバック */
  }
  return fallback;
}
