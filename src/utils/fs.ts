import * as fs from 'node:fs';
import { promises as fsp } from 'node:fs';
import * as path from 'node:path';

export async function ensureDir(dir: string): Promise<void> {
  await fsp.mkdir(dir, { recursive: true });
}

export async function writeText(filePath: string, content: string): Promise<void> {
  await ensureDir(path.dirname(filePath));
  await fsp.writeFile(filePath, content, 'utf8');
}

export async function writeJson(filePath: string, data: unknown): Promise<void> {
  await writeText(filePath, `${JSON.stringify(data, null, 2)}\n`);
}

export async function readText(filePath: string): Promise<string> {
  return fsp.readFile(filePath, 'utf8');
}

export async function readJson<T = unknown>(filePath: string): Promise<T> {
  return JSON.parse(await readText(filePath)) as T;
}

export function fileExists(filePath: string): boolean {
  return fs.existsSync(filePath);
}

/** Write a base64-encoded PNG (e.g. from Appium takeScreenshot) to disk. */
export async function writeBase64Png(filePath: string, base64: string): Promise<void> {
  await ensureDir(path.dirname(filePath));
  await fsp.writeFile(filePath, Buffer.from(base64, 'base64'));
}

/** Filesystem-safe timestamp slug, e.g. 20260517-143022-123. */
export function timestampSlug(d: Date = new Date()): string {
  const p = (n: number, len = 2): string => String(n).padStart(len, '0');
  return (
    `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}` +
    `-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}` +
    `-${p(d.getMilliseconds(), 3)}`
  );
}
