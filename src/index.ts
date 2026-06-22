import * as path from 'node:path';
import { loadConfig, type Config } from './config';
import { runExplore, type ExploreOptions } from './explorer/explore';
import { flowToMermaid } from './export/mermaid';
import { buildFigjamPrompt } from './export/figjamPrompt';
import { buildReport } from './export/report';
import { parseFlow } from './model/types';
import { fileExists, readJson, writeText } from './utils/fs';
import { logger, errorMessage } from './utils/logger';

interface ParsedArgs {
  flags: Set<string>;
  nums: Record<string, number>;
}

function parseArgs(argv: string[]): ParsedArgs {
  const flags = new Set<string>();
  const nums: Record<string, number> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) continue;
    const key = arg.slice(2);
    if (key === 'dry-run') {
      flags.add('dry-run');
      continue;
    }
    const next: string | undefined = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      const n = Number(next);
      if (Number.isFinite(n)) nums[key] = n;
      i++;
    } else {
      flags.add(key);
    }
  }
  return { flags, nums };
}

function rel(config: Config, absPath: string): string {
  return path.relative(process.cwd(), absPath);
}

// =========================================================
// setup
// =========================================================

function runSetup(): void {
  const config = loadConfig();
  logger.step('環境確認手順');
  const show = (v: string): string => (v ? v : '(未設定)');
  const lines = [
    'このツールを使う前に、以下を順に確認してください。',
    '',
    '[1] Node.js / 依存パッケージ',
    '    node -v            # 18 以上であること',
    '    npm install        # 未実行なら実行する',
    '',
    '[2] Appium と XCUITest Driver',
    '    npx appium -v',
    '    npx appium driver list --installed',
    '    未インストールなら: npx appium driver install xcuitest',
    '',
    '[3] iPhone 実機接続',
    '    - USB で Mac に接続し、iPhone 側で「このコンピュータを信頼」を許可',
    '    - 設定 > プライバシーとセキュリティ > デベロッパモード を ON',
    '    - Xcode > Window > Devices and Simulators で端末が認識されているか確認',
    '    UDID 確認: xcrun xctrace list devices',
    '',
    '[4] 対象アプリ (人間が手動で準備する)',
    '    - App Store から実機にインストール済みであること',
    '    - 手動で起動し、必要ならログイン・初期設定を済ませること',
    '    - bundleId を調べる (例: ideviceinstaller -l)',
    '',
    '[5] .env の設定 (cp .env.example .env)',
    `    IOS_UDID         = ${show(config.iosUdid)}`,
    `    IOS_BUNDLE_ID    = ${show(config.iosBundleId)}`,
    `    IOS_DEVICE_NAME  = ${show(config.iosDeviceName)}`,
    `    IOS_PLATFORM_VERSION = ${show(config.iosPlatformVersion)}`,
    `    IOS_XCODE_ORG_ID = ${show(config.iosXcodeOrgId)}`,
    `    探索設定: depth=${config.exploreMaxDepth} / maxActions=${config.exploreMaxActionsPerScreen} / maxScreens=${config.exploreMaxTotalScreens}`,
    `    Appium 接続先: http://${config.appiumHost}:${config.appiumPort}/`,
    '',
    '[6] Figma MCP (FigJam 出力用 / Claude Code 側で設定)',
    '    推奨: claude plugin install figma@claude-plugins-official',
    '    代替: claude mcp add --transport http figma https://mcp.figma.com/mcp',
    '    その後 Claude Code 内で /mcp を開き figma を Authenticate する',
    '',
    '[7] Appium Server を起動 (別ターミナルで起動したままにする)',
    '    npm run appium',
    '',
    '[8] 接続確認 (まずは必ず dry-run から)',
    '    npm run explore -- --dry-run',
  ];
  for (const line of lines) logger.plain(line);

  const problems: string[] = [];
  if (!config.iosBundleId) problems.push('IOS_BUNDLE_ID が未設定です');
  if (!config.iosUdid) problems.push('IOS_UDID が未設定です');
  logger.plain('');
  if (problems.length > 0) {
    logger.warn(`未設定の項目があります: ${problems.join(' / ')}`);
  } else {
    logger.info('.env の必須項目は設定済みです。Appium を起動して dry-run を実行してください。');
  }
}

// =========================================================
// explore
// =========================================================

async function runExploreCommand(argv: string[]): Promise<void> {
  const config = loadConfig();
  const args = parseArgs(argv);
  const options: ExploreOptions = {
    dryRun: args.flags.has('dry-run'),
    maxDepth: args.nums['depth'] ?? config.exploreMaxDepth,
    maxActionsPerScreen: args.nums['max-actions'] ?? config.exploreMaxActionsPerScreen,
    maxTotalScreens: args.nums['max-screens'] ?? config.exploreMaxTotalScreens,
  };
  logger.info(
    `explore: dryRun=${options.dryRun} depth=${options.maxDepth} ` +
      `maxActions=${options.maxActionsPerScreen} maxScreens=${options.maxTotalScreens}`
  );
  await runExplore(config, options);
}

// =========================================================
// export:figjam
// =========================================================

async function runExportFigjam(): Promise<void> {
  const config = loadConfig();
  if (!fileExists(config.flowJsonPath)) {
    throw new Error(
      `flow.json が見つかりません (${rel(config, config.flowJsonPath)})。` +
        '先に `npm run explore` を実行してください。'
    );
  }
  logger.step('flow.json から flow.mmd / figjam_prompt.md を生成');
  const flow = parseFlow(await readJson(config.flowJsonPath));

  const mermaid = flowToMermaid(flow);
  await writeText(config.flowMmdPath, mermaid);
  logger.info(`生成しました: ${rel(config, config.flowMmdPath)}`);

  const prompt = buildFigjamPrompt(flow.app.name, mermaid);
  await writeText(config.figjamPromptPath, prompt);
  logger.info(`生成しました: ${rel(config, config.figjamPromptPath)}`);

  logger.plain('');
  logger.plain('次の手順で FigJam に画面遷移図を作成してください:');
  logger.plain(`  1. ${rel(config, config.figjamPromptPath)} の内容をすべてコピーする`);
  logger.plain('  2. Claude Code に貼り付ける (Figma MCP が Authenticate 済みであること)');
  logger.plain('  3. Figma MCP の generate_diagram tool が FigJam に図を生成する');
}

// =========================================================
// report
// =========================================================

async function runReport(): Promise<void> {
  const config = loadConfig();
  if (!fileExists(config.flowJsonPath)) {
    throw new Error(
      `flow.json が見つかりません (${rel(config, config.flowJsonPath)})。` +
        '先に `npm run explore` を実行してください。'
    );
  }
  logger.step('flow.json から report.md を生成');
  const flow = parseFlow(await readJson(config.flowJsonPath));
  const report = buildReport(flow);
  await writeText(config.reportPath, report);
  logger.info(`生成しました: ${rel(config, config.reportPath)}`);
  logger.info(
    `画面 ${flow.screens.length} / 遷移 ${flow.transitions.length} / 警告 ${flow.warnings.length}`
  );
}

// =========================================================
// usage / main
// =========================================================

function printUsage(): void {
  logger.plain('iOS App Flow Explorer');
  logger.plain('');
  logger.plain('使い方:');
  logger.plain('  npm run setup                            環境確認手順を表示');
  logger.plain('  npm run appium                           Appium Server を起動');
  logger.plain('  npm run explore -- --dry-run             接続確認 + 候補抽出のみ');
  logger.plain('  npm run explore -- --depth 2 --max-actions 5   本探索 (flow.json 生成)');
  logger.plain('  npm run export:figjam                    flow.mmd / figjam_prompt.md を生成');
  logger.plain('  npm run report                           report.md を生成');
  logger.plain('');
  logger.plain('explore のオプション:');
  logger.plain('  --dry-run            tap せず候補抽出までで停止');
  logger.plain('  --depth N            探索の最大深さ');
  logger.plain('  --max-actions N      1画面で試す tap 数');
  logger.plain('  --max-screens N      探索する画面数の上限');
}

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2);
  switch (command) {
    case 'setup':
      runSetup();
      return;
    case 'explore':
      await runExploreCommand(rest);
      return;
    case 'export:figjam':
      await runExportFigjam();
      return;
    case 'report':
      await runReport();
      return;
    case undefined:
    case 'help':
    case '--help':
    case '-h':
      printUsage();
      return;
    default:
      logger.error(`不明なコマンド: ${command}`);
      printUsage();
      process.exitCode = 1;
  }
}

main().catch((err) => {
  logger.error(errorMessage(err));
  process.exitCode = 1;
});
