import * as path from 'node:path';
import * as dotenv from 'dotenv';
import { z } from 'zod';

// override: true で .env ファイルの値を必ず優先する。
// Claude Code 等の実行環境は ANTHROPIC_API_KEY / ANTHROPIC_BASE_URL を
// (空文字含めて) 環境変数に注入することがあり、override しないと dotenv は
// 既存の環境変数を尊重して .env ファイルの値を読み込まない。
dotenv.config({ override: true });

function positiveNumber(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

const RawConfigSchema = z.object({
  iosUdid: z.string(),
  iosPlatformVersion: z.string(),
  iosDeviceName: z.string(),
  iosBundleId: z.string(),
  iosXcodeOrgId: z.string(),
  iosXcodeSigningId: z.string(),
  iosWdaBundleId: z.string(),
  iosUsePreinstalledWda: z.boolean(),
  exploreMaxDepth: z.number().int().positive(),
  exploreMaxActionsPerScreen: z.number().int().positive(),
  exploreMaxTotalScreens: z.number().int().positive(),
  outputDir: z.string(),
  figmaMode: z.string(),
  appiumHost: z.string(),
  appiumPort: z.number().int().positive(),
  // Vision LLM (Claude) 設定。視覚的タップ慣習 (ストーリー右端タップ等) を補う。
  visionEnabled: z.boolean(),
  visionMaxCandidatesPerScreen: z.number().int().nonnegative(),
  visionModel: z.string(),
  // 認証は 2 通り受け付ける。API キー (従量課金) があればそちらを優先し、
  // 無ければサブスクの OAuth トークン (claude setup-token で発行) を使う。
  anthropicApiKey: z.string(),
  anthropicAuthToken: z.string(),
});

type RawConfig = z.infer<typeof RawConfigSchema>;

export interface Config extends RawConfig {
  outputDirAbs: string;
  /**
   * 事前ビルド済み WebDriverAgent を置く derivedDataPath (プロジェクト直下 .wda)。
   * ここに WDA がビルド済みなら capabilities で usePrebuiltWDA を有効化し、
   * Appium に自前ビルド (iOS 26+ 実機で xcodebuild code 65 になる) をさせない。
   */
  wdaDerivedDataPath: string;
  screensDir: string;
  sourcesDir: string;
  flowJsonPath: string;
  flowMmdPath: string;
  figjamPromptPath: string;
  reportPath: string;
  logPath: string;
}

/**
 * Loads configuration from process.env (populated from .env via dotenv).
 * Missing values fall back to sensible defaults; bundleId is allowed to be
 * empty here so `setup` / `export` / `report` work without a device — use
 * {@link assertBundleId} before any command that needs the target app.
 */
export function loadConfig(): Config {
  const env = process.env;
  const raw = RawConfigSchema.parse({
    iosUdid: env.IOS_UDID ?? '',
    iosPlatformVersion: env.IOS_PLATFORM_VERSION ?? '',
    iosDeviceName: env.IOS_DEVICE_NAME || 'iPhone',
    iosBundleId: env.IOS_BUNDLE_ID ?? '',
    iosXcodeOrgId: env.IOS_XCODE_ORG_ID ?? '',
    iosXcodeSigningId: env.IOS_XCODE_SIGNING_ID || 'Apple Development',
    iosWdaBundleId: env.IOS_WDA_BUNDLE_ID ?? '',
    iosUsePreinstalledWda:
      (env.IOS_USE_PREINSTALLED_WDA ?? '').trim().toLowerCase() === 'true',
    exploreMaxDepth: positiveNumber(env.EXPLORE_MAX_DEPTH, 3),
    exploreMaxActionsPerScreen: positiveNumber(env.EXPLORE_MAX_ACTIONS_PER_SCREEN, 8),
    exploreMaxTotalScreens: positiveNumber(env.EXPLORE_MAX_TOTAL_SCREENS, 50),
    outputDir: env.OUTPUT_DIR || 'output',
    figmaMode: env.FIGMA_MODE || 'figjam',
    appiumHost: env.APPIUM_HOST || '127.0.0.1',
    appiumPort: positiveNumber(env.APPIUM_PORT, 4723),
    visionEnabled: (env.VISION_ENABLED ?? 'true').trim().toLowerCase() !== 'false',
    visionMaxCandidatesPerScreen: positiveNumber(env.VISION_MAX_CANDIDATES_PER_SCREEN, 6),
    visionModel: env.VISION_MODEL || 'claude-sonnet-4-6',
    anthropicApiKey: env.ANTHROPIC_API_KEY ?? '',
    anthropicAuthToken: env.ANTHROPIC_AUTH_TOKEN ?? '',
  });

  const outputDirAbs = path.resolve(process.cwd(), raw.outputDir);
  return {
    ...raw,
    outputDirAbs,
    wdaDerivedDataPath: path.resolve(process.cwd(), '.wda'),
    screensDir: path.join(outputDirAbs, 'screens'),
    sourcesDir: path.join(outputDirAbs, 'sources'),
    flowJsonPath: path.join(outputDirAbs, 'flow.json'),
    flowMmdPath: path.join(outputDirAbs, 'flow.mmd'),
    figjamPromptPath: path.join(outputDirAbs, 'figjam_prompt.md'),
    reportPath: path.join(outputDirAbs, 'report.md'),
    logPath: path.join(outputDirAbs, 'explore.log'),
  };
}

/** Throws a human-readable error if the target app bundleId is not set. */
export function assertBundleId(config: Config): void {
  if (!config.iosBundleId.trim()) {
    throw new Error(
      'IOS_BUNDLE_ID が未設定です。.env をコピーして対象アプリの bundleId を設定してください ' +
        '(cp .env.example .env)。'
    );
  }
}

/** Throws if the UDID is not set (real-device exploration needs it). */
export function assertUdid(config: Config): void {
  if (!config.iosUdid.trim()) {
    throw new Error(
      'IOS_UDID が未設定です。Xcode > Devices and Simulators または ' +
        '`xcrun xctrace list devices` で UDID を確認し .env に設定してください。'
    );
  }
}

/** Anthropic SDK へ渡す認証情報。kind に応じて送信ヘッダが変わる。 */
export interface AnthropicAuth {
  /** apiKey は x-api-key ヘッダ、authToken は Authorization: Bearer で送られる。 */
  kind: 'apiKey' | 'authToken';
  value: string;
}

/**
 * .env の ANTHROPIC_API_KEY / ANTHROPIC_AUTH_TOKEN のどちらに値が入っていても
 * 認証情報を解決する。値の「形式」で種別を自動判定するため、利用者がどちらの
 * 変数に貼っても正しく動く:
 *   - `sk-ant-api...`  → API キー   → x-api-key ヘッダ (kind='apiKey')
 *   - `sk-ant-oat...`  → OAuth トークン → Bearer ヘッダ   (kind='authToken')
 *   - それ以外          → API キー扱い (x-api-key)
 * どちらの変数も空なら null (Vision 層は無効化される)。
 */
export function resolveAnthropicAuth(config: Config): AnthropicAuth | null {
  for (const raw of [config.anthropicApiKey, config.anthropicAuthToken]) {
    const value = raw.trim();
    if (!value) continue;
    if (value.startsWith('sk-ant-oat')) return { kind: 'authToken', value };
    return { kind: 'apiKey', value };
  }
  return null;
}

/**
 * Vision LLM (Claude) が有効かつ認証情報が設定されているかを返す。
 * 認証情報が無ければ Vision 層は無効化される (a11y 候補のみで探索)。
 */
export function isVisionUsable(config: Config): boolean {
  return config.visionEnabled && resolveAnthropicAuth(config) !== null;
}
