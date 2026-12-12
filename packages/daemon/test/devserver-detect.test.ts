import { type ChildProcess, spawn } from 'node:child_process';
import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  detectServers,
  inside,
  isAgentProcess,
  parseAddress,
  parseLsofListen,
} from '../src/modules/devserver/detect.ts';

describe('dev servers started outside the app', () => {
  it('reads lsof listeners: one per pid and port, IPv4 loopback preferred', () => {
    const out = [
      'p10',
      'cnode',
      'f20',
      'n[::1]:5173',
      'f21',
      'n127.0.0.1:5173',
      'p11',
      'cpostgres',
      'f3',
      'n*:5432',
    ].join('\n');
    expect(parseLsofListen(out)).toEqual([
      { pid: 10, name: 'node', port: 5173, host: '127.0.0.1' },
      { pid: 11, name: 'postgres', port: 5432, host: '127.0.0.1' },
    ]);
    expect(parseAddress('[::]:3000')).toEqual({ host: '::1', port: 3000 });
    expect(parseAddress('192.168.1.4:8080')).toEqual({ host: '192.168.1.4', port: 8080 });
    expect(parseAddress('garbage')).toBeNull();
  });

  it('never takes a coding agent for a dev server', () => {
    expect(isAgentProcess('claude', '/x/claude.app/Contents/MacOS/claude --output-format stream-json')).toBe(
      true,
    );
    expect(isAgentProcess('node', 'node /usr/local/bin/gemini --acp')).toBe(true);
    expect(isAgentProcess('codex', 'codex app-server')).toBe(true);
    expect(isAgentProcess('mcode', '/home/user/.minimax-code/bin/mcode acp')).toBe(true);
    expect(isAgentProcess('node', 'node /repo/node_modules/.bin/vite')).toBe(false);
  });

  it('matches folders, not name prefixes', () => {
    expect(inside('/a/repo/web', ['/a/repo'])).toBe(true);
    expect(inside('/a/repo', ['/a/repo'])).toBe(true);
    expect(inside('/a/repo-other', ['/a/repo'])).toBe(false);
  });

  const kids: ChildProcess[] = [];
  afterEach(() => {
    for (const k of kids.splice(0)) k.kill();
  });

  const serve = (cwd: string, http: boolean) =>
    new Promise<number>((resolve, reject) => {
      const code = http
        ? "const s=require('http').createServer((q,r)=>r.end('hi'));s.listen(0,'127.0.0.1',()=>console.log(s.address().port))"
        : "const s=require('net').createServer(c=>c.destroy());s.listen(0,'127.0.0.1',()=>console.log(s.address().port))";
      const k = spawn(process.execPath, ['-e', code], { cwd, stdio: ['ignore', 'pipe', 'inherit'] });
      kids.push(k);
      k.stdout?.once('data', (d: Buffer) => resolve(Number(String(d).trim())));
      k.once('error', reject);
    });

  it.skipIf(process.platform === 'win32')(
    'finds an HTTP server running inside the repo, and only that',
    async () => {
      const repo = realpathSync(mkdtempSync(path.join(tmpdir(), 'det-repo-')));
      const other = realpathSync(mkdtempSync(path.join(tmpdir(), 'det-other-')));
      const [mine, raw, elsewhere] = await Promise.all([
        serve(repo, true),
        serve(repo, false),
        serve(other, true),
      ]);
      const found = await detectServers([repo], { pids: new Set([process.pid]), ports: new Set() });
      const ports = found.map((f) => f.port);
      expect(ports).toContain(mine);
      expect(ports).not.toContain(raw); // not HTTP
      expect(ports).not.toContain(elsewhere); // another folder
      const f = found.find((x) => x.port === mine);
      expect(f?.cwd).toBe(repo);
      expect(f?.command).toContain('-e');
      const skipped = await detectServers([repo], { pids: new Set(), ports: new Set([mine]) });
      expect(skipped.map((x) => x.port)).not.toContain(mine);
    },
    20_000,
  );
});
