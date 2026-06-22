import * as path from 'node:path';
import { assertBundleId, isVisionUsable, type Config } from '../config';
import {
  connectDriver,
  disconnectDriver,
  type AppiumDriver,
} from '../appium/driver';
import {
  activateApp,
  dismissKeyboard,
  doubleTapAt,
  getActiveAppBundleId,
  getWindowSize,
  longPressAt,
  sleep,
  swipe,
  takeScreenshotBase64,
  tapAt,
} from '../appium/actions';
import { getPageSource, parseSource } from '../appium/source';
import { extractCandidates, mergeCandidates } from './candidateExtractor';
import { partitionBySafety } from './safetyGuard';
import { extractVisionCandidates } from './visionCandidates';
import {
  buildSignature,
  compareSignatures,
  extractLabels,
  extractTitle,
  isReturnMatch,
  withoutKeyboard,
} from './screenIdentity';
import { goBack, replayPath } from './navigation';
import { FlowStore } from '../model/flowStore';
import type {
  AppInfo,
  ScreenSignature,
  TapAction,
  TapCandidate,
  UiElement,
} from '../model/types';
import { ensureDir, writeBase64Png, writeText, timestampSlug } from '../utils/fs';
import { logger, errorMessage } from '../utils/logger';

export interface ExploreOptions {
  dryRun: boolean;
  maxDepth: number;
  maxActionsPerScreen: number;
  maxTotalScreens: number;
}

/** メモリ上に保持する 1 回分のキャプチャ結果。 */
interface Captured {
  pngBase64: string;
  pngBuffer: Buffer;
  rawSource: string;
  elements: UiElement[];
  windowSize: { width: number; height: number };
  signature: ScreenSignature;
  title: string;
  labels: string[];
}

const CATEGORY_JP: Record<string, string> = {
  tab: 'タブ切替',
  nav: 'ナビ操作',
  cta: 'ボタン操作',
  list: '項目を開く',
  menu: 'メニュー選択',
  control: '操作',
  other: 'タップ',
};

function candidateActionLabel(c: TapCandidate): string {
  const text = (c.label || c.name || c.value).trim();
  return text || CATEGORY_JP[c.category] || 'タップ';
}

function candidateSummary(c: TapCandidate): string {
  const text = (c.label || c.name || c.value).trim();
  const gesture = c.gesture ?? 'tap';
  const gestureTag = gesture === 'tap' ? '' : ` <${gesture}>`;
  const sourceTag = c.source === 'vision' ? ' [vision]' : '';
  return `${c.type}${text ? ` 「${text}」` : ''} [${c.category}]${gestureTag}${sourceTag}`;
}

function tapPointOf(c: TapCandidate): { x: number; y: number } {
  return {
    x: c.bounds.x + c.bounds.width / 2,
    y: c.bounds.y + c.bounds.height / 2,
  };
}

function toTapAction(c: TapCandidate): TapAction {
  const point = tapPointOf(c);
  const gesture = c.gesture ?? 'tap';
  return {
    label: candidateActionLabel(c),
    actionType: gesture,
    elementSummary: candidateSummary(c),
    x: point.x,
    y: point.y,
    confidence: c.confidence,
    gesture,
    source: c.source ?? 'a11y',
  };
}

/**
 * 候補のジェスチャー種別に応じて実機操作をディスパッチする。
 * tap/longPress/doubleTap は座標タップ系、edgeSwipe* と swipe* は方向スワイプ。
 * Vision LLM が生成する隠しジェスチャ (ストーリー右端タップ等) を実行するための
 * 統一エントリポイント。
 */
async function performGesture(
  driver: AppiumDriver,
  candidate: TapCandidate,
  win: { width: number; height: number }
): Promise<void> {
  const point = tapPointOf(candidate);
  const gesture = candidate.gesture ?? 'tap';
  switch (gesture) {
    case 'tap':
      await tapAt(driver, point.x, point.y);
      return;
    case 'longPress':
      await longPressAt(driver, point.x, point.y);
      return;
    case 'doubleTap':
      await doubleTapAt(driver, point.x, point.y);
      return;
    case 'edgeSwipeRight':
      // 左端 → 右へ。iOS の標準 "戻る" ジェスチャ。
      await swipe(
        driver,
        { x: 2, y: win.height * 0.5 },
        { x: win.width * 0.92, y: win.height * 0.5 }
      );
      return;
    case 'edgeSwipeLeft':
      // 右端 → 左へ。"進む" 系のジェスチャ。
      await swipe(
        driver,
        { x: win.width - 2, y: win.height * 0.5 },
        { x: win.width * 0.08, y: win.height * 0.5 }
      );
      return;
    case 'swipeUp':
      await swipe(driver, point, {
        x: point.x,
        y: Math.max(20, point.y - win.height * 0.45),
      });
      return;
    case 'swipeDown':
      await swipe(driver, point, {
        x: point.x,
        y: Math.min(win.height - 20, point.y + win.height * 0.45),
      });
      return;
    case 'swipeLeft':
      await swipe(driver, point, {
        x: Math.max(20, point.x - win.width * 0.45),
        y: point.y,
      });
      return;
    case 'swipeRight':
      await swipe(driver, point, {
        x: Math.min(win.width - 20, point.x + win.width * 0.45),
        y: point.y,
      });
      return;
    default:
      await tapAt(driver, point.x, point.y);
  }
}

function deriveAppName(elements: UiElement[], bundleId: string): string {
  const appEl = elements.find((e) => e.type === 'XCUIElementTypeApplication');
  const name = appEl ? (appEl.name || appEl.label).trim() : '';
  return name || bundleId;
}

/**
 * 対象アプリのネイティブ画面ではない「外部UI」を検出する。
 * アプリ内Webビュー (SFSafariViewController) や iOS システムUI (写真ピッカー等) を判定し、
 * 外部UIなら理由文字列を、ネイティブ画面なら空文字を返す。
 * これらは bundleId が対象アプリのままなので bundleId 判定では検知できない。
 */
function detectForeignUi(elements: UiElement[]): string {
  if (elements.some((e) => e.type === 'XCUIElementTypeWebView')) {
    return 'アプリ内Webビュー';
  }
  const text = elements.map((e) => `${e.type} ${e.name} ${e.label}`).join(' \n ');
  if (/PUPicker|PhotosUIPrivate|PXPicker|PhotosPicker|PXG[A-Za-z]/i.test(text)) {
    return 'iOS写真ピッカー';
  }
  // iOS 共有シート (UIActivityViewController)。対象アプリ本体の画面ではないため記録しない。
  if (
    /UIActivityContentView|ActivityListView|SharingServicePicker|ShareSheet|RemoteContainerView/i.test(
      text
    )
  ) {
    return 'iOS共有シート';
  }
  if (text.includes('フォーマットのオプション') && text.includes('アドレス')) {
    return 'アプリ内ブラウザ';
  }
  return '';
}

/**
 * 投稿ビューア (動画/投稿の再生画面) らしさを判定する。
 * 画面の大部分を占める動画/画像のメディア要素があれば、左右タップによる
 * 投稿ページングを補足探索する対象とみなす。
 */
function looksLikePostViewer(
  elements: UiElement[],
  win: { width: number; height: number }
): boolean {
  if (win.width <= 0 || win.height <= 0) return false;
  return elements.some((e) => {
    const isMedia =
      e.type === 'XCUIElementTypeImage' || /video|player|avplayer/i.test(e.type);
    return (
      isMedia &&
      e.bounds.width >= win.width * 0.55 &&
      e.bounds.height >= win.height * 0.3 &&
      e.bounds.y < win.height * 0.65
    );
  });
}

/**
 * 探索のエントリポイント。
 * dry-run では候補抽出までで停止し、本探索では DFS で画面遷移を収集して
 * flow.json を保存する。
 */
export async function runExplore(config: Config, options: ExploreOptions): Promise<void> {
  assertBundleId(config);
  if (!config.iosUdid.trim()) {
    logger.warn(
      'IOS_UDID が未設定です。複数端末が接続されていると接続に失敗する場合があります。'
    );
  }
  await ensureDir(config.screensDir);
  await ensureDir(config.sourcesDir);

  let driver: AppiumDriver | undefined;
  try {
    driver = await connectDriver(config);
    const d = driver;
    await activateApp(d, config.iosBundleId);
    await sleep(1500);

    /** 現在画面をメモリ上にキャプチャする (ファイル保存はしない)。 */
    const capture = async (): Promise<Captured> => {
      const pngBase64 = await takeScreenshotBase64(d);
      const pngBuffer = Buffer.from(pngBase64, 'base64');
      const rawSource = await getPageSource(d);
      const elements = parseSource(rawSource);
      const windowSize = await getWindowSize(d);
      const signature = await buildSignature(elements, pngBuffer);
      return {
        pngBase64,
        pngBuffer,
        rawSource,
        elements,
        windowSize,
        signature,
        title: extractTitle(elements, windowSize),
        labels: extractLabels(withoutKeyboard(elements)),
      };
    };

    /** キャプチャをスクショ/UIツリーのファイルとして保存し、相対パスを返す。 */
    const persist = async (
      cap: Captured
    ): Promise<{ screenshotPath: string; sourcePath: string }> => {
      const slug = timestampSlug();
      const screenshotAbs = path.join(config.screensDir, `${slug}.png`);
      const sourceAbs = path.join(config.sourcesDir, `${slug}.xml`);
      await writeBase64Png(screenshotAbs, cap.pngBase64);
      await writeText(sourceAbs, cap.rawSource);
      return {
        screenshotPath: path.relative(process.cwd(), screenshotAbs),
        sourcePath: path.relative(process.cwd(), sourceAbs),
      };
    };

    logger.step('初期画面をキャプチャ');
    const first = await capture();
    logger.info(`初期画面: 「${first.title || '(タイトル不明)'}」 / 要素数 ${first.elements.length}`);

    if (options.dryRun) {
      await runDryRun(config, options, first, persist);
    } else {
      await runFullExplore(config, options, d, first, capture, persist);
    }
  } finally {
    await disconnectDriver(driver);
  }
}

// =========================================================
// dry-run
// =========================================================

async function runDryRun(
  config: Config,
  options: ExploreOptions,
  first: Captured,
  persist: (cap: Captured) => Promise<{ screenshotPath: string; sourcePath: string }>
): Promise<void> {
  logger.step('dry-run: 候補抽出のみ (tap は実行しません)');
  const { screenshotPath, sourcePath } = await persist(first);
  const a11yCandidates = extractCandidates(first.elements, first.windowSize);
  let candidates = a11yCandidates;
  // dry-run でも Vision 候補を可視化する (1画面分の API コールのみで、Vision の質を確認できる)
  if (isVisionUsable(config)) {
    try {
      const existingLabels = a11yCandidates
        .map((c) => (c.label || c.name || c.value).trim())
        .filter((s) => s.length > 0);
      const visionCandidates = await extractVisionCandidates(config, {
        pngBase64: first.pngBase64,
        windowSize: first.windowSize,
        title: first.title,
        labels: first.labels,
        existingLabels,
        visitedTitles: [],
      });
      if (visionCandidates.length > 0) {
        candidates = mergeCandidates(a11yCandidates, visionCandidates);
      }
    } catch (err) {
      logger.warn(`Vision 候補取得で例外 (継続): ${errorMessage(err)}`);
    }
  }
  const { safe, blocked } = partitionBySafety(candidates);

  logger.plain('');
  logger.plain('==================== dry-run 結果 ====================');
  logger.plain(`接続した端末名      : ${config.iosDeviceName}`);
  logger.plain(`対象アプリ bundleId : ${config.iosBundleId}`);
  logger.plain(`画面タイトル(推定)  : ${first.title || '(不明)'}`);
  logger.plain(`スクリーンショット  : ${screenshotPath}`);
  logger.plain(`UIツリー            : ${sourcePath}`);
  logger.plain('');
  logger.plain(`-- tap候補 (安全) : ${safe.length}件 ----------------------`);
  if (safe.length === 0) {
    logger.plain('  (候補なし。WebView 中心のアプリの可能性があります)');
  }
  safe.forEach((c, i) => {
    const text = (c.label || c.name || c.value).trim() || '(ラベルなし)';
    logger.plain(
      `  [${String(i + 1).padStart(2)}] (${c.category}) 「${text}」  ` +
        `conf=${c.confidence}  priority=${c.priority}`
    );
    logger.plain(
      `       ${c.type}  bounds=(${c.bounds.x},${c.bounds.y},${c.bounds.width},${c.bounds.height})`
    );
    logger.plain(`       理由: ${c.reason}`);
  });
  logger.plain('');
  logger.plain(`-- safetyGuard で除外 : ${blocked.length}件 ----------------`);
  if (blocked.length === 0) {
    logger.plain('  (除外なし)');
  }
  blocked.forEach((b, i) => {
    const text = (b.candidate.label || b.candidate.name || b.candidate.value).trim();
    logger.plain(
      `  [${String(i + 1).padStart(2)}] 「${text || '(ラベルなし)'}」  ` +
        `← 禁止ワード「${b.matchedWord}」に一致`
    );
  });
  logger.plain('');
  logger.plain('==================== 次に実行すべきコマンド ====================');
  logger.plain('  候補が妥当そうなら本探索へ:');
  logger.plain(
    `    npm run explore -- --depth ${options.maxDepth} --max-actions ${options.maxActionsPerScreen}`
  );
  logger.plain('  その後、図とレポートを生成:');
  logger.plain('    npm run export:figjam');
  logger.plain('    npm run report');
  logger.plain('================================================================');
}

// =========================================================
// 本探索 (DFS / 局所バックトラック)
// =========================================================

async function runFullExplore(
  config: Config,
  options: ExploreOptions,
  driver: AppiumDriver,
  first: Captured,
  capture: () => Promise<Captured>,
  persist: (cap: Captured) => Promise<{ screenshotPath: string; sourcePath: string }>
): Promise<void> {
  const appInfo: AppInfo = {
    name: deriveAppName(first.elements, config.iosBundleId),
    bundleId: config.iosBundleId,
    deviceName: config.iosDeviceName,
    capturedAt: new Date().toISOString(),
  };
  const store = new FlowStore(appInfo);

  // flow.json を逐次保存する (長時間探索が途中で中断されても結果が残るように)
  const saveProgress = async (): Promise<void> => {
    try {
      await store.save(config.flowJsonPath);
    } catch (err) {
      logger.warn(`flow.json の中間保存に失敗 (継続): ${errorMessage(err)}`);
    }
  };

  // ルート画面を登録
  const firstPaths = await persist(first);
  const rootStored = store.registerScreen({
    signature: first.signature,
    title: first.title,
    labels: first.labels,
    screenshotPath: firstPaths.screenshotPath,
    sourcePath: firstPaths.sourcePath,
    depth: 0,
  });
  logger.info(`ルート画面を登録: ${rootStored.screen.id} 「${rootStored.screen.title}」`);
  await saveProgress();

  const explored = new Set<string>();
  let limitReached = false;

  /** sig の画面に戻れているか確認し、必要なら戻る操作/再起動リプレイで復帰する。 */
  const returnTo = async (
    sig: ScreenSignature,
    pathFromRoot: TapAction[]
  ): Promise<boolean> => {
    let cur = await capture();
    if (isReturnMatch(cur.signature, sig)) return true;
    // キーボードが開いていれば閉じる (戻るジェスチャ・ナビバーの妨げになるため)
    if (cur.elements.some((e) => e.type === 'XCUIElementTypeKeyboard')) {
      await dismissKeyboard(driver);
      await sleep(700);
      cur = await capture();
      if (isReturnMatch(cur.signature, sig)) return true;
    }
    // 1段戻る (エッジスワイプ / 戻るボタン / シート下スワイプ)
    const back = await goBack(
      driver,
      { elements: cur.elements, windowSize: cur.windowSize },
      sig,
      capture
    );
    if (back.ok) return true;
    // それでも戻れなければ再起動してパスを再現
    await replayPath(driver, config.iosBundleId, pathFromRoot);
    cur = await capture();
    return isReturnMatch(cur.signature, sig);
  };

  /**
   * 投稿ビューア画面で、左右タップによる投稿ページングを補足探索する。
   * 画面右 1/3 タップ = 次の投稿、左 1/3 タップ = 前の投稿。前後の投稿を数件
   * キャプチャし「次の投稿へ(右タップ)」「前の投稿へ(左タップ)」の遷移として記録する。
   * 投稿は構造が同じため findScreen では別画面にならないので、ここでは常に新規登録し
   * ページング列として図に残す (画面数の上限内)。
   */
  async function explorePaging(
    viewerId: string,
    viewerSig: ScreenSignature,
    depth: number,
    pathFromRoot: TapAction[]
  ): Promise<void> {
    if (!(await returnTo(viewerSig, pathFromRoot))) return;
    const win = (await capture()).windowSize;
    const leftPoint = {
      x: Math.round(win.width * 0.12),
      y: Math.round(win.height * 0.45),
    };
    const rightPoint = {
      x: Math.round(win.width * 0.88),
      y: Math.round(win.height * 0.45),
    };

    const pageStep = async (
      fromId: string,
      point: { x: number; y: number },
      label: string
    ): Promise<string | undefined> => {
      if (limitReached || store.screenCount >= options.maxTotalScreens) {
        return undefined;
      }
      try {
        await tapAt(driver, point.x, point.y);
        await sleep(1300);
      } catch {
        return undefined;
      }
      const active = await getActiveAppBundleId(driver);
      if (active && active !== config.iosBundleId) {
        await activateApp(driver, config.iosBundleId);
        await sleep(1500);
        return undefined;
      }
      const after = await capture();
      if (detectForeignUi(after.elements)) return undefined;
      const paths = await persist(after);
      const action: TapAction = {
        label,
        actionType: 'page-tap',
        elementSummary: `投稿ページング: ${label}`,
        x: point.x,
        y: point.y,
        confidence: 0.9,
      };
      const stored = store.registerScreen({
        signature: after.signature,
        title: after.title || '投稿',
        labels: after.labels,
        screenshotPath: paths.screenshotPath,
        sourcePath: paths.sourcePath,
        depth: depth + 1,
      });
      store.addTransition(fromId, stored.screen.id, action);
      await saveProgress();
      logger.info(`  → ページング ${stored.screen.id} (${label})`);
      return stored.screen.id;
    };

    logger.step(`画面 ${viewerId}: 投稿の左右ページングを探索`);
    // 次の投稿へ最大 2 回進む
    let curId = viewerId;
    for (let i = 0; i < 2; i++) {
      const next = await pageStep(curId, rightPoint, '次の投稿へ（右タップ）');
      if (!next) break;
      curId = next;
    }
    // 前の投稿へ戻る動線を 1 回記録する
    await pageStep(curId, leftPoint, '前の投稿へ（左タップ）');
    await returnTo(viewerSig, pathFromRoot);
  }

  /**
   * 1画面を DFS で探索する。呼び出し時点でその画面に居る前提。
   * 新規の子画面を見つけたら、いま居る位置のまま即座に再帰する
   * (深い画面でも「1段戻る」だけで復帰でき、navigate-failed を抑えられる)。
   */
  async function exploreDfs(
    screenId: string,
    sig: ScreenSignature,
    cap: Captured,
    depth: number,
    pathFromRoot: TapAction[]
  ): Promise<void> {
    if (limitReached || explored.has(screenId)) return;
    explored.add(screenId);
    if (depth >= options.maxDepth) {
      logger.info(`${screenId}: 深さ上限 (${options.maxDepth}) のため展開しません`);
      return;
    }

    logger.step(`画面 ${screenId} を探索 (depth ${depth} / 累計画面 ${store.screenCount})`);
    const a11yCandidates = extractCandidates(cap.elements, cap.windowSize);
    let candidates = a11yCandidates;
    // Vision LLM が有効なら、a11y では拾えない隠しジェスチャ (ストーリー右端タップ、
    // 長押しメニュー、ダブルタップ、エッジスワイプ等) を抽出してマージする。
    if (isVisionUsable(config)) {
      try {
        const visitedTitles = [...store.storedScreens].map((s) => s.screen.title);
        const existingLabels = a11yCandidates
          .map((c) => (c.label || c.name || c.value).trim())
          .filter((s) => s.length > 0);
        const visionCandidates = await extractVisionCandidates(config, {
          pngBase64: cap.pngBase64,
          windowSize: cap.windowSize,
          title: cap.title,
          labels: cap.labels,
          existingLabels,
          visitedTitles,
        });
        if (visionCandidates.length > 0) {
          candidates = mergeCandidates(a11yCandidates, visionCandidates);
        }
      } catch (err) {
        logger.warn(`Vision 候補取得で例外 (継続): ${errorMessage(err)}`);
      }
    }
    const { safe, blocked } = partitionBySafety(candidates);
    for (const b of blocked) {
      const text = (b.candidate.label || b.candidate.name || b.candidate.value).trim();
      store.addWarning(
        'danger-skip',
        `禁止ワード「${b.matchedWord}」に一致するため除外: 「${text || '(ラベルなし)'}」`,
        screenId
      );
    }
    const toTry = safe.slice(0, options.maxActionsPerScreen);
    logger.info(
      `候補 ${candidates.length}件 / 安全 ${safe.length}件 / 除外 ${blocked.length}件 ` +
        `→ 上位 ${toTry.length}件を試行`
    );

    let consecutiveReturnFails = 0;
    for (const candidate of toTry) {
      if (limitReached) break;

      // 各候補を試す前に、この画面に居ることを保証する。
      // 戻れない場合はこの候補だけスキップし、画面ごと放棄しない
      // (back-failed で残り候補を全て捨て、探索が浅くなる問題への対策)。
      if (!(await returnTo(sig, pathFromRoot))) {
        consecutiveReturnFails += 1;
        store.addWarning(
          'return-skip',
          `${screenId} へ戻れずこの候補をスキップ: ${candidateSummary(candidate)}`,
          screenId
        );
        logger.warn(
          `  ${screenId} へ戻れないため候補をスキップ (${consecutiveReturnFails}回連続)`
        );
        // 連続して戻れない画面は実機操作では再到達が困難なため、
        // 残りの候補を打ち切って次の画面へ進む (1画面での時間浪費を防ぐ)。
        if (consecutiveReturnFails >= 2) {
          store.addWarning(
            'return-abandon',
            `${screenId} へ連続して戻れないため残りの候補探索を打ち切り`,
            screenId
          );
          logger.warn(`  ${screenId}: 連続復帰失敗のため残り候補を打ち切ります`);
          break;
        }
        continue;
      }
      consecutiveReturnFails = 0;

      const action = toTapAction(candidate);
      const gestureLabel = action.gesture ?? 'tap';
      logger.info(`  ${gestureLabel}: ${action.elementSummary}`);

      try {
        await performGesture(driver, candidate, cap.windowSize);
        await sleep(1300);
      } catch (err) {
        store.addWarning(
          'tap-failed',
          `${gestureLabel} に失敗: ${action.elementSummary} (${errorMessage(err)})`,
          screenId
        );
        logger.warn(`  ${gestureLabel} 失敗 (継続): ${errorMessage(err)}`);
        continue;
      }

      // 対象アプリ外 (Safari/Chrome 等) に出ていないか確認。
      // 出ていたら復帰は次候補冒頭の returnTo に任せる (画面ごと放棄しない)。
      const activeBundle = await getActiveAppBundleId(driver);
      if (activeBundle && activeBundle !== config.iosBundleId) {
        logger.warn(`  → アプリ外 (${activeBundle}) に遷移。記録せず復帰します`);
        store.addWarning(
          'left-app',
          `アプリ外 (${activeBundle}) へ遷移したため探索せず復帰: ${action.elementSummary}`,
          screenId
        );
        await activateApp(driver, config.iosBundleId);
        await sleep(1500);
        continue;
      }

      let afterCap: Captured;
      try {
        afterCap = await capture();
      } catch (err) {
        store.addWarning(
          'tap-failed',
          `画面取得に失敗: ${action.elementSummary} (${errorMessage(err)})`,
          screenId
        );
        logger.warn(`  画面取得 失敗 (継続): ${errorMessage(err)}`);
        continue;
      }

      // 画面が変わらなければ遷移として記録しない (まだこの画面に居る)
      if (compareSignatures(afterCap.signature, sig).sameScreen) {
        logger.info('  → 画面遷移なし');
        continue;
      }

      // Webビュー / 写真ピッカー / 共有シート等の外部UIは記録せず復帰
      const foreignUi = detectForeignUi(afterCap.elements);
      if (foreignUi) {
        logger.warn(`  → ${foreignUi} に遷移。記録せず復帰します`);
        store.addWarning(
          'foreign-skip',
          `${foreignUi} に遷移したため記録せず復帰: ${action.elementSummary}`,
          screenId
        );
        continue;
      }

      // 遷移先の画面を特定 (既存 or 新規)
      let target = store.findScreen(afterCap.signature);
      let isNew = false;
      if (!target) {
        if (store.screenCount >= options.maxTotalScreens) {
          limitReached = true;
          logger.warn(`画面数が上限 (${options.maxTotalScreens}) に達しました`);
        } else {
          const paths = await persist(afterCap);
          target = store.registerScreen({
            signature: afterCap.signature,
            title: afterCap.title,
            labels: afterCap.labels,
            screenshotPath: paths.screenshotPath,
            sourcePath: paths.sourcePath,
            depth: depth + 1,
          });
          isNew = true;
          logger.info(
            `  → 新規画面 ${target.screen.id} 「${target.screen.title}」 (累計 ${store.screenCount})`
          );
        }
      } else {
        logger.info(`  → 既知画面 ${target.screen.id} 「${target.screen.title}」`);
      }

      if (target) {
        store.addTransition(screenId, target.screen.id, action);
        await saveProgress();
        // 新規画面なら、いま居る位置のまま再帰 (移動コストなし)
        if (isNew && !limitReached) {
          await exploreDfs(
            target.screen.id,
            afterCap.signature,
            afterCap,
            depth + 1,
            [...pathFromRoot, action]
          );
        }
      }
      // 末尾での returnTo は不要 — 次候補の冒頭で returnTo を行う
    }

    // 投稿ビューア画面 (動画/投稿の再生画面) なら、左右タップによる投稿ページングを補足探索する
    if (!limitReached && looksLikePostViewer(cap.elements, cap.windowSize)) {
      await explorePaging(screenId, sig, depth, pathFromRoot);
    }
  }

  logger.step('DFS 探索を開始');
  try {
    await exploreDfs(rootStored.screen.id, first.signature, first, 0, []);
  } catch (err) {
    logger.error(`探索中に想定外のエラー: ${errorMessage(err)}`);
    store.addWarning('explore-aborted', `想定外のエラーで探索を中断: ${errorMessage(err)}`, '');
  }

  logger.step('flow.json を保存');
  const flow = await store.save(config.flowJsonPath);
  logger.info(`保存しました: ${path.relative(process.cwd(), config.flowJsonPath)}`);

  logger.plain('');
  logger.plain('==================== 探索結果サマリ ====================');
  logger.plain(`アプリ名     : ${flow.app.name}`);
  logger.plain(`bundleId     : ${flow.app.bundleId}`);
  logger.plain(`画面数       : ${flow.screens.length}`);
  logger.plain(`遷移数       : ${flow.transitions.length}`);
  logger.plain(`警告数       : ${flow.warnings.length} (うち危険除外 ${
    flow.warnings.filter((w) => w.type === 'danger-skip').length
  }件)`);
  if (limitReached) {
    logger.plain(`※ 画面数が上限 (${options.maxTotalScreens}) に達したため探索を打ち切りました`);
  }
  logger.plain('');
  logger.plain('次のコマンド:');
  logger.plain('  npm run export:figjam   # flow.mmd と figjam_prompt.md を生成');
  logger.plain('  npm run report          # 画面一覧・遷移一覧レポートを生成');
  logger.plain('========================================================');
}
