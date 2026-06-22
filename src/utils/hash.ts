import { createHash } from 'node:crypto';

/** Full SHA-1 hex digest of a string. */
export function sha1(input: string): string {
  return createHash('sha1').update(input).digest('hex');
}

/** Shortened SHA-1 hex digest (default 12 chars) for compact IDs. */
export function shortHash(input: string, len = 12): string {
  return sha1(input).slice(0, len);
}

/**
 * Hamming distance between two equal-length bit strings ('0'/'1').
 * If lengths differ, returns the larger length (treated as fully dissimilar).
 */
export function hammingBits(a: string, b: string): number {
  if (a.length !== b.length) return Math.max(a.length, b.length);
  let distance = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) distance++;
  }
  return distance;
}

/**
 * Normalized similarity (0..1) between two bit strings based on Hamming
 * distance. 1 = identical, 0 = completely different.
 */
export function bitSimilarity(a: string, b: string): number {
  if (!a.length || !b.length) return 0;
  const len = Math.max(a.length, b.length);
  return 1 - hammingBits(a, b) / len;
}
