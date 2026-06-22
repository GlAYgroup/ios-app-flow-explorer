import { remote } from 'webdriverio';
import type { Config } from '../config';
import { buildCapabilities } from './capabilities';
import { logger, errorMessage } from '../utils/logger';

/** webdriverio の Browser インスタンス。Appium セッションを表す。 */
export type AppiumDriver = Awaited<ReturnType<typeof remote>>;

/**
 * Appium サーバへ接続し、対象アプリのセッションを開始する。
 * 失敗時は原因候補をまとめた分かりやすいエラーを投げる。
 */
export async function connectDriver(config: Config): Promise<AppiumDriver> {
  const capabilities = buildCapabilities(config);
  logger.info(`Appium へ接続します: http://${config.appiumHost}:${config.appiumPort}/`);
  logger.debug(`capabilities: ${JSON.stringify(capabilities)}`);

  try {
    const driver = await remote({
      hostname: config.appiumHost,
      port: config.appiumPort,
      path: '/',
      logLevel: 'error',
      connectionRetryCount: 1,
      connectionRetryTimeout: 600000,
      capabilities,
    });
    logger.info('Appium セッションを開始しました');
    return driver;
  } catch (err) {
    throw new Error(formatConnectionError(err, config));
  }
}

/** セッションを安全に終了する。失敗しても例外は投げない。 */
export async function disconnectDriver(driver: AppiumDriver | undefined): Promise<void> {
  if (!driver) return;
  try {
    await driver.deleteSession();
    logger.info('Appium セッションを終了しました');
  } catch (err) {
    logger.warn(`セッション終了時にエラー (無視): ${errorMessage(err)}`);
  }
}

function formatConnectionError(err: unknown, config: Config): string {
  return [
    'Appium への接続またはセッション開始に失敗しました。',
    `  詳細: ${errorMessage(err)}`,
    '',
    '考えられる原因と確認事項:',
    '  1. Appium Server が起動していない',
    '       → 別ターミナルで "npm run appium" を実行',
    `  2. 接続先が違う`,
    `       → .env の APPIUM_HOST(=${config.appiumHost}) / APPIUM_PORT(=${config.appiumPort})`,
    '  3. XCUITest Driver が未インストール',
    '       → "npx appium driver install xcuitest"',
    '  4. iPhone が Mac に認識されていない',
    '       → Xcode > Window > Devices and Simulators で確認',
    '  5. iPhone 側で「このコンピュータを信頼」未許可、または Developer Mode 無効',
    `  6. UDID が違う / 未設定`,
    `       → .env の IOS_UDID (現在: ${config.iosUdid || '未設定'})`,
    `  7. bundleId が違う / 対象アプリ未インストール`,
    `       → .env の IOS_BUNDLE_ID (現在: ${config.iosBundleId || '未設定'})`,
    '  8. WebDriverAgent の署名が未完了',
    '       → README の「WebDriverAgent の署名について」を参照',
  ].join('\n');
}
