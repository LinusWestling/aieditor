/**
 * `hub-shim`: the stdio MCP server an ACP agent launches (ARCHITECTURE §4.4). It is a dumb pipe:
 * each newline-delimited JSON-RPC message from stdin is POSTed to the daemon's loopback hub
 * endpoint with this session's bearer token, and each reply is written to stdout as one line.
 * All policy lives in the daemon. The token comes from the environment, never argv (`ps` shows argv).
 *
 * Usage: node shim.js hub-shim --session <id> --url <loopback url> --token-env <NAME>
 * The token is read from the env var NAME (`<APP_ENV_PREFIX>_HUB_TOKEN`). This file imports nothing
 * but Node built-ins, so it starts fast and runs the same in dev, tests and the packaged app.
 */
import { createInterface } from 'node:readline';

type Id = string | number | null;

const arg = (argv: string[], name: string) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};

export async function runShim(
  argv: string[] = process.argv,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  const url = arg(argv, '--url');
  const tokenEnv = arg(argv, '--token-env');
  const token = tokenEnv ? env[tokenEnv] : undefined;
  if (!url || !token || !/^http:\/\/(127\.0\.0\.1|localhost|\[::1\]):\d+\//.test(url)) {
    process.stderr.write('hub-shim: needs --url <loopback url> and --token-env <set env var>\n');
    process.exitCode = 2;
    return;
  }
  const write = (msg: unknown) => process.stdout.write(`${JSON.stringify(msg)}\n`);
  const inflight = new Set<Promise<void>>();
  const rl = createInterface({ input: process.stdin, crlfDelay: Number.POSITIVE_INFINITY });

  const forward = async (line: string) => {
    let id: Id | undefined;
    try {
      const parsed = JSON.parse(line) as { id?: Id };
      id = Array.isArray(parsed) ? undefined : parsed.id;
    } catch {
      write({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } });
      return;
    }
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
          authorization: `Bearer ${token}`,
        },
        body: line,
      });
      const text = await res.text();
      if (res.status === 202 || !text) return;
      if (!res.ok && !res.headers.get('content-type')?.includes('application/json')) {
        if (id !== undefined)
          write({ jsonrpc: '2.0', id, error: { code: -32000, message: `hub: ${res.status} ${text}` } });
        return;
      }
      process.stdout.write(`${text.trim()}\n`);
    } catch (e) {
      if (id !== undefined) {
        write({
          jsonrpc: '2.0',
          id,
          error: { code: -32000, message: `hub unreachable: ${(e as Error).message}` },
        });
      }
    }
  };

  for await (const raw of rl) {
    const line = raw.trim();
    if (!line) continue;
    const p = forward(line).finally(() => inflight.delete(p));
    inflight.add(p);
  }
  await Promise.allSettled(inflight);
}

// Entry point when run as a script: `node shim.js hub-shim --session <id>`.
if (process.argv.includes('hub-shim')) {
  runShim().catch((e) => {
    process.stderr.write(`hub-shim: ${(e as Error).message}\n`);
    process.exitCode = 1;
  });
}
