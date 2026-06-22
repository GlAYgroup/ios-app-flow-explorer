import type { AppiumDriver } from './driver';
import { logger, errorMessage } from '../utils/logger';

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 現在画面のスクリーンショットを base64 (PNG) で取得する。 */
export async function takeScreenshotBase64(driver: AppiumDriver): Promise<string> {
  return driver.takeScreenshot();
}

/** ウィンドウサイズ (論理ポイント) を取得する。 */
export async function getWindowSize(
  driver: AppiumDriver
): Promise<{ width: number; height: number }> {
  const rect = await driver.getWindowRect();
  return { width: rect.width, height: rect.height };
}

/**
 * 指定座標 (論理ポイント) を tap する。
 * W3C pointer action を基本とし、失敗時は XCUITest の mobile: tap にフォールバック。
 */
export async function tapAt(driver: AppiumDriver, x: number, y: number): Promise<void> {
  const px = Math.round(x);
  const py = Math.round(y);
  try {
    await driver
      .action('pointer', { parameters: { pointerType: 'touch' } })
      .move({ x: px, y: py, duration: 0 })
      .down()
      .pause(60)
      .up()
      .perform();
  } catch (err) {
    logger.debug(`pointer action 失敗、mobile: tap にフォールバック: ${errorMessage(err)}`);
    await driver.execute('mobile: tap', { x: px, y: py });
  }
}

/**
 * 指定座標を長押しする (XCUITest の mobile: touchAndHold を優先)。
 * 失敗時は W3C pointer action にフォールバック。Vision LLM が提案する
 * 「長押しメニュー」「ピン留め」等の隠しジェスチャを実行するために使う。
 */
export async function longPressAt(
  driver: AppiumDriver,
  x: number,
  y: number,
  durationSec = 0.9
): Promise<void> {
  const px = Math.round(x);
  const py = Math.round(y);
  try {
    await driver.execute('mobile: touchAndHold', { x: px, y: py, duration: durationSec });
    return;
  } catch (err) {
    logger.debug(
      `mobile: touchAndHold 失敗、pointer action にフォールバック: ${errorMessage(err)}`
    );
  }
  await driver
    .action('pointer', { parameters: { pointerType: 'touch' } })
    .move({ x: px, y: py, duration: 0 })
    .down()
    .pause(Math.max(300, Math.round(durationSec * 1000)))
    .up()
    .perform();
}

/**
 * 指定座標をダブルタップする (XCUITest の mobile: doubleTap を優先)。
 * 失敗時は W3C pointer action にフォールバック。Vision LLM が提案する
 * 「ダブルタップで like」「ダブルタップで拡大」等のジェスチャを実行するために使う。
 */
export async function doubleTapAt(
  driver: AppiumDriver,
  x: number,
  y: number
): Promise<void> {
  const px = Math.round(x);
  const py = Math.round(y);
  try {
    await driver.execute('mobile: doubleTap', { x: px, y: py });
    return;
  } catch (err) {
    logger.debug(
      `mobile: doubleTap 失敗、pointer action にフォールバック: ${errorMessage(err)}`
    );
  }
  const action = driver
    .action('pointer', { parameters: { pointerType: 'touch' } })
    .move({ x: px, y: py, duration: 0 })
    .down()
    .pause(40)
    .up()
    .pause(80)
    .down()
    .pause(40)
    .up();
  await action.perform();
}

/**
 * from から to へスワイプする (iOS エッジスワイプ戻る、シートの下スワイプ等に使う)。
 * 座標は論理ポイント。
 */
export async function swipe(
  driver: AppiumDriver,
  from: { x: number; y: number },
  to: { x: number; y: number },
  durationMs = 350
): Promise<void> {
  await driver
    .action('pointer', { parameters: { pointerType: 'touch' } })
    .move({ x: Math.round(from.x), y: Math.round(from.y), duration: 0 })
    .down()
    .pause(120)
    .move({ x: Math.round(to.x), y: Math.round(to.y), duration: durationMs })
    .pause(60)
    .up()
    .perform();
}

/** bundleId でアプリを前面に起動する。 */
export async function activateApp(driver: AppiumDriver, bundleId: string): Promise<void> {
  await driver.execute('mobile: activateApp', { bundleId });
}

/**
 * 現在フォアグラウンドにあるアプリの bundleId を返す。取得失敗時は空文字。
 * 探索が対象アプリの外 (Safari/Chrome 等) に出ていないかの判定に使う。
 */
export async function getActiveAppBundleId(driver: AppiumDriver): Promise<string> {
  try {
    const info = (await driver.execute('mobile: activeAppInfo')) as {
      bundleId?: string;
    };
    return info && typeof info.bundleId === 'string' ? info.bundleId : '';
  } catch {
    return '';
  }
}

/** bundleId でアプリを終了する。失敗しても例外は投げない。 */
export async function terminateApp(driver: AppiumDriver, bundleId: string): Promise<void> {
  try {
    await driver.execute('mobile: terminateApp', { bundleId });
  } catch (err) {
    logger.warn(`アプリ終了に失敗 (無視して継続): ${errorMessage(err)}`);
  }
}

/** アプリを終了して再起動する (探索パスの再現に使う)。 */
export async function relaunchApp(driver: AppiumDriver, bundleId: string): Promise<void> {
  await terminateApp(driver, bundleId);
  await sleep(700);
  await activateApp(driver, bundleId);
  await sleep(1500);
}

/**
 * ソフトウェアキーボードを閉じる (ベストエフォート)。
 * 失敗しても例外は投げない (呼び出し側のスワイプ等のフォールバックに任せる)。
 */
export async function dismissKeyboard(driver: AppiumDriver): Promise<void> {
  try {
    await driver.execute('mobile: hideKeyboard', {});
  } catch {
    /* ignore: キーボードが無い・閉じられない場合は呼び出し側で対処する */
  }
}
