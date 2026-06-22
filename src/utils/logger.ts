type Level = 'debug' | 'info' | 'warn' | 'error';

const COLORS: Record<Level, string> = {
  debug: '\x1b[90m',
  info: '\x1b[36m',
  warn: '\x1b[33m',
  error: '\x1b[31m',
};
const BOLD = '\x1b[1m';
const MAGENTA = '\x1b[35m';
const RESET = '\x1b[0m';

function ts(): string {
  return new Date().toISOString().replace('T', ' ').replace('Z', '');
}

function emit(level: Level, msg: string, rest: unknown[]): void {
  const tag = `${COLORS[level]}[${ts()}] ${level.toUpperCase().padEnd(5)}${RESET}`;
  const stream = level === 'error' || level === 'warn' ? console.error : console.log;
  stream(`${tag} ${msg}`, ...rest);
}

export const logger = {
  debug: (msg: string, ...rest: unknown[]): void => emit('debug', msg, rest),
  info: (msg: string, ...rest: unknown[]): void => emit('info', msg, rest),
  warn: (msg: string, ...rest: unknown[]): void => emit('warn', msg, rest),
  error: (msg: string, ...rest: unknown[]): void => emit('error', msg, rest),
  /** Section header for readable CLI output. */
  step: (msg: string): void => {
    console.log(`\n${BOLD}${MAGENTA}=== ${msg} ===${RESET}`);
  },
  /** Plain line with no timestamp (for lists / human-facing output). */
  plain: (msg = ''): void => {
    console.log(msg);
  },
};

/** Extracts a human-readable message from any thrown value. */
export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}
