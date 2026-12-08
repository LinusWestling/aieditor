/** Minimal structured logger. Never log tokens, prompts or file contents. */
export interface Logger {
  info(msg: string, extra?: Record<string, unknown>): void;
  warn(msg: string, extra?: Record<string, unknown>): void;
  error(msg: string, extra?: Record<string, unknown>): void;
  child(scope: string): Logger;
}

export function createLogger(scope = 'daemon', quiet = false): Logger {
  const out = (level: string, msg: string, extra?: Record<string, unknown>) => {
    if (quiet && level === 'info') return;
    const line = `[${new Date().toISOString()}] ${level} ${scope}: ${msg}${extra ? ` ${JSON.stringify(extra)}` : ''}`;
    (level === 'error' ? console.error : console.log)(line);
  };
  return {
    info: (m, e) => out('info', m, e),
    warn: (m, e) => out('warn', m, e),
    error: (m, e) => out('error', m, e),
    child: (s) => createLogger(`${scope}/${s}`, quiet),
  };
}
