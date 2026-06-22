import type {
  AppInfo,
  Flow,
  Screen,
  ScreenSignature,
  TapAction,
  Transition,
  Warning,
} from './types';
import { FlowSchema } from './types';
import { compareSignatures, templateIdOf } from '../explorer/screenIdentity';
import { shortHash } from '../utils/hash';
import { writeJson } from '../utils/fs';

/** flow.json の screen と、永続化しない同一判定用シグネチャの組。 */
export interface StoredScreen {
  screen: Screen;
  signature: ScreenSignature;
}

export interface RegisterScreenArgs {
  signature: ScreenSignature;
  title: string;
  labels: string[];
  screenshotPath: string;
  sourcePath: string;
  depth: number;
}

/**
 * 探索中の画面・遷移・警告を蓄積し、flow.json を構築・保存する。
 * 同一画面はシグネチャ比較でまとめ、重複する遷移・警告は除外する。
 */
export class FlowStore {
  private readonly app: AppInfo;
  private readonly screens: StoredScreen[] = [];
  private readonly transitions: Transition[] = [];
  private readonly warnings: Warning[] = [];
  private screenSeq = 0;
  private transitionSeq = 0;
  private readonly transitionKeys = new Set<string>();
  private readonly warningKeys = new Set<string>();

  constructor(app: AppInfo) {
    this.app = app;
  }

  get screenCount(): number {
    return this.screens.length;
  }

  get storedScreens(): readonly StoredScreen[] {
    return this.screens;
  }

  /** シグネチャが同一画面とみなせる既存画面を探す。 */
  findScreen(signature: ScreenSignature): StoredScreen | undefined {
    return this.screens.find(
      (s) => compareSignatures(s.signature, signature).sameScreen
    );
  }

  /** 新しい画面を登録して返す。id は screen_001 形式で採番する。 */
  registerScreen(args: RegisterScreenArgs): StoredScreen {
    this.screenSeq += 1;
    const id = `screen_${String(this.screenSeq).padStart(3, '0')}`;
    const screen: Screen = {
      id,
      templateId: templateIdOf(args.signature),
      title: args.title,
      description: this.describe(args),
      screenshotPath: args.screenshotPath,
      sourcePath: args.sourcePath,
      hash: args.signature.pHash || shortHash(args.signature.structuralSig, 16),
      labels: args.labels,
      depth: args.depth,
    };
    const stored: StoredScreen = { screen, signature: args.signature };
    this.screens.push(stored);
    return stored;
  }

  private describe(args: RegisterScreenArgs): string {
    const head = args.labels.slice(0, 3).join(' / ');
    return head
      ? `深さ${args.depth} / 主要ラベル: ${head}`
      : `深さ${args.depth} / ラベルなし`;
  }

  /** 遷移を追加する。同一の遷移は 1 件にまとめる。 */
  addTransition(from: string, to: string, action: TapAction): Transition | undefined {
    const key = `${from}->${to}::${action.label}::${action.actionType}`;
    if (this.transitionKeys.has(key)) return undefined;
    this.transitionKeys.add(key);
    this.transitionSeq += 1;
    const transition: Transition = {
      id: `t_${String(this.transitionSeq).padStart(3, '0')}`,
      from,
      to,
      actionLabel: action.label,
      actionType: action.actionType,
      elementSummary: action.elementSummary,
      confidence: action.confidence,
    };
    this.transitions.push(transition);
    return transition;
  }

  /** 警告を追加する。同一内容は 1 件にまとめる。 */
  addWarning(type: string, message: string, screenId: string): void {
    const key = `${type}::${message}::${screenId}`;
    if (this.warningKeys.has(key)) return;
    this.warningKeys.add(key);
    this.warnings.push({ type, message, screenId });
  }

  /** flow.json のオブジェクトを組み立てる。 */
  build(): Flow {
    return {
      app: this.app,
      screens: this.screens.map((s) => s.screen),
      transitions: this.transitions,
      warnings: this.warnings,
    };
  }

  /** zod で検証してから flow.json を書き出す。 */
  async save(filePath: string): Promise<Flow> {
    const flow = FlowSchema.parse(this.build());
    await writeJson(filePath, flow);
    return flow;
  }
}
