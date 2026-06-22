import { z } from 'zod';

// =========================================================
// 探索中に使う内部型 (flow.json には永続化しない)
// =========================================================

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** UIツリーから抽出した 1 要素。 */
export interface UiElement {
  type: string;
  name: string;
  label: string;
  value: string;
  enabled: boolean;
  visible: boolean;
  accessible: boolean;
  bounds: Bounds;
  /** ツリー上の深さ (ルート = 0)。 */
  depth: number;
  /** ツリー上のインデックスパス (例: "0/2/1")。 */
  indexPath: string;
  /** 祖先要素の type 一覧 (tab bar / nav bar 判定に使う)。 */
  ancestorTypes: string[];
}

export type CandidateCategory =
  | 'tab'
  | 'nav'
  | 'cta'
  | 'list'
  | 'menu'
  | 'control'
  | 'gesture'
  | 'other';

/**
 * 候補を実行するためのジェスチャー種別。
 * - `tap` がデフォルト。アクセシビリティツリーから抽出された全候補はこれ。
 * - 残りは Vision LLM が「人間が触りそうな隠しジェスチャ」として提案するもの
 *   (Instagram ストーリー右端タップで次へ進む、長押しメニュー、ダブルタップで like 等)。
 */
export type Gesture =
  | 'tap'
  | 'longPress'
  | 'doubleTap'
  | 'edgeSwipeRight'
  | 'edgeSwipeLeft'
  | 'swipeUp'
  | 'swipeDown'
  | 'swipeLeft'
  | 'swipeRight';

/** 候補抽出元。Vision LLM 由来か通常のアクセシビリティツリー由来かを区別する。 */
export type CandidateSource = 'a11y' | 'vision';

/** tap 候補 1 件。 */
export interface TapCandidate {
  elementId: string;
  label: string;
  name: string;
  value: string;
  type: string;
  bounds: Bounds;
  confidence: number;
  reason: string;
  category: CandidateCategory;
  /** 優先度スコア (大きいほど先に試す)。 */
  priority: number;
  /** 実行するジェスチャー。省略時は 'tap'。 */
  gesture?: Gesture;
  /** 抽出元。省略時は 'a11y'。 */
  source?: CandidateSource;
  /** Vision LLM が予測した遷移先の説明 (補助情報・図のラベル候補)。 */
  expectedOutcome?: string;
}

/** safetyGuard で除外された候補。 */
export interface BlockedCandidate {
  candidate: TapCandidate;
  matchedWord: string;
}

/** 画面の同一判定に使うシグネチャ。 */
export interface ScreenSignature {
  /** 構造の多重集合シグネチャ (cosine 類似度用)。 */
  structuralSig: string;
  /** 構造のキー (templateId のもとになる)。 */
  structuralKey: string;
  /** スクリーンショットの dHash (ビット列)。 */
  pHash: string;
  /** 主要ラベル集合。 */
  labelSet: string[];
}

/** 探索パス再現用の 1 アクション。 */
export interface TapAction {
  label: string;
  /**
   * 実行されたアクションの種別。'tap' | 'page-tap' | 'longPress' | 'doubleTap'
   * | 'edgeSwipeRight' | 'swipeUp' | ... など。flow.json のラベル分けに使う。
   */
  actionType: string;
  elementSummary: string;
  x: number;
  y: number;
  confidence: number;
  /** 実行されたジェスチャー (補助情報。replay 時のディスパッチに使う)。 */
  gesture?: Gesture;
  /** 抽出元 (Vision/a11y) の追跡用。 */
  source?: CandidateSource;
}

// =========================================================
// flow.json スキーマ (zod で検証する永続データ)
// =========================================================

export const AppInfoSchema = z.object({
  name: z.string(),
  bundleId: z.string(),
  deviceName: z.string(),
  capturedAt: z.string(),
});

export const ScreenSchema = z.object({
  id: z.string(),
  templateId: z.string(),
  title: z.string(),
  description: z.string(),
  screenshotPath: z.string(),
  sourcePath: z.string(),
  hash: z.string(),
  labels: z.array(z.string()),
  depth: z.number(),
});

export const TransitionSchema = z.object({
  id: z.string(),
  from: z.string(),
  to: z.string(),
  actionLabel: z.string(),
  actionType: z.string(),
  elementSummary: z.string(),
  confidence: z.number(),
});

export const WarningSchema = z.object({
  type: z.string(),
  message: z.string(),
  screenId: z.string(),
});

export const FlowSchema = z.object({
  app: AppInfoSchema,
  screens: z.array(ScreenSchema),
  transitions: z.array(TransitionSchema),
  warnings: z.array(WarningSchema),
});

export type AppInfo = z.infer<typeof AppInfoSchema>;
export type Screen = z.infer<typeof ScreenSchema>;
export type Transition = z.infer<typeof TransitionSchema>;
export type Warning = z.infer<typeof WarningSchema>;
export type Flow = z.infer<typeof FlowSchema>;

/** flow.json をパースして検証する。失敗時は zod のエラーを投げる。 */
export function parseFlow(data: unknown): Flow {
  return FlowSchema.parse(data);
}
