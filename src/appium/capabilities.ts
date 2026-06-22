import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Config } from '../config';

export type AppiumCapabilities = Record<string, unknown>;

/**
 * XCUITest 用の W3C capabilities を組み立てる。
 *
 * 重要: noReset / fullReset を使い、ユーザーが手動でログイン済みの状態を壊さない。
 * このツールはアプリのインストールもログインも行わないため、`app` capability は
 * 指定せず、既にインストール済みのアプリを bundleId で起動する。
 */
export function buildCapabilities(config: Config): AppiumCapabilities {
  const caps: AppiumCapabilities = {
    platformName: 'iOS',
    'appium:automationName': 'XCUITest',
    'appium:deviceName': config.iosDeviceName,
    'appium:bundleId': config.iosBundleId,
    // 既存のアプリデータ (ログイン状態など) を保持する
    'appium:noReset': true,
    'appium:fullReset': false,
    // 探索中にセッションが切れないよう長めに設定
    'appium:newCommandTimeout': 300,
    'appium:wdaLaunchTimeout': 300000,
    'appium:wdaConnectionTimeout': 120000,
    // accessibility tree を安定して取得するための設定
    'appium:waitForQuiescence': false,
    'appium:showXcodeLog': false,
  };

  if (config.iosUdid) {
    caps['appium:udid'] = config.iosUdid;
  }
  if (config.iosPlatformVersion) {
    caps['appium:platformVersion'] = config.iosPlatformVersion;
  }
  // 実機で WebDriverAgent の署名が必要な場合に使う
  if (config.iosXcodeOrgId) {
    caps['appium:xcodeOrgId'] = config.iosXcodeOrgId;
    caps['appium:xcodeSigningId'] = config.iosXcodeSigningId;
  }
  // Xcode で WebDriverAgent の Bundle ID を変更した場合に合わせる
  if (config.iosWdaBundleId) {
    caps['appium:updatedWDABundleId'] = config.iosWdaBundleId;
  }
  // インストール済みの WebDriverAgent をそのまま使う (再ビルド・再インストールしない)
  if (config.iosUsePreinstalledWda) {
    caps['appium:usePreinstalledWDA'] = true;
  }

  // .wda に事前ビルド済みの WebDriverAgent があれば、それを使うよう Appium に指示する。
  // Appium の自前ビルドは -allowProvisioningUpdates を付けないため、iOS 26+ の実機で
  // xcodebuild code 65 (署名失敗) になる。usePrebuiltWDA + derivedDataPath で
  // ビルド工程をスキップさせ、事前ビルド済みアプリを test-without-building で起動する。
  if (
    !config.iosUsePreinstalledWda &&
    fs.existsSync(path.join(config.wdaDerivedDataPath, 'Build', 'Products'))
  ) {
    caps['appium:usePrebuiltWDA'] = true;
    caps['appium:derivedDataPath'] = config.wdaDerivedDataPath;
  }

  return caps;
}
