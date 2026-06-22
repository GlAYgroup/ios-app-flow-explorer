import type { TapCandidate, BlockedCandidate } from '../model/types';

/**
 * 危険操作とみなす日本語キーワード。
 * これらを label / name / value に含む要素は tap 候補から除外する。
 */
export const FORBIDDEN_JP: readonly string[] = [
  '購入',
  '課金',
  '支払',
  '決済',
  '注文',
  '退会',
  '解約',
  'ログアウト',
  'サインアウト',
  'ログイン',
  'サインイン',
  '通報',
  'ブロック',
  '電話',
  '発信',
  '予約確定',
  '登録完了',
];

/** 危険操作とみなす英語キーワード (大文字小文字を無視して部分一致)。 */
export const FORBIDDEN_EN: readonly string[] = [
  'buy',
  'purchase',
  'pay',
  'checkout',
  'order',
  'unsubscribe',
  'cancel subscription',
  'logout',
  'log out',
  'sign out',
  'sign in',
  'report',
  'block',
  'call',
  'confirm booking',
];

export interface SafetyResult {
  safe: boolean;
  matchedWord?: string;
}

/**
 * 1 つの候補が危険操作に該当するか判定する。
 * 安全側に倒すため、部分一致 (含む) で判定する。過剰除外は許容する。
 */
export function checkSafety(candidate: TapCandidate): SafetyResult {
  const raw = `${candidate.label} ${candidate.name} ${candidate.value}`;
  const lower = raw.toLowerCase();

  for (const word of FORBIDDEN_JP) {
    if (raw.includes(word)) return { safe: false, matchedWord: word };
  }
  for (const word of FORBIDDEN_EN) {
    if (lower.includes(word.toLowerCase())) return { safe: false, matchedWord: word };
  }
  return { safe: true };
}

/** 候補一覧を「安全」「除外」に振り分ける。 */
export function partitionBySafety(candidates: TapCandidate[]): {
  safe: TapCandidate[];
  blocked: BlockedCandidate[];
} {
  const safe: TapCandidate[] = [];
  const blocked: BlockedCandidate[] = [];
  for (const candidate of candidates) {
    const result = checkSafety(candidate);
    if (result.safe) {
      safe.push(candidate);
    } else {
      blocked.push({ candidate, matchedWord: result.matchedWord ?? '' });
    }
  }
  return { safe, blocked };
}
