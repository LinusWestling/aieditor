/**
 * File and command steps as ACP tool calls. Edits really change files in cwd, reads and searches
 * look at the real checkout, commands are never run (their output is scripted).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { REPO_CONFIG_DIR } from '@aieditor/shared';
import { applyEdit, deleteFile, insideCwd, OutsideCwdError, readText } from '../files.ts';
import { readsOutside } from '../scenario/policy.ts';
import type { Step } from '../scenarios.ts';
import type { Turn } from './runner.ts';
import { toolCall } from './toolCall.ts';
import { type Target, textBlock } from './turnTypes.ts';

const abs = (t: Target, rel: string) => path.join(t.rec.cwd, rel);

export async function readStep(
  turn: Turn,
  step: Extract<Step, { type: 'read' }>,
  t: Target,
  signal: AbortSignal,
): Promise<void> {
  const outside = readsOutside(step);
  await toolCall(
    turn,
    t,
    {
      kind: 'read',
      title: `Read ${step.path}`,
      rawInput: { file_path: outside ? step.path : abs(t, step.path) },
      locations: [{ path: outside ? step.path : abs(t, step.path), line: 1 }],
    },
    { kind: 'read', outsideRepo: outside },
    async () => {
      await turn.sleep(250, signal);
      if (outside) return { ok: true, content: [textBlock(`(outside the checkout: ${step.path})`)] };
      const text = readText(t.rec.cwd, step.path);
      if (text === null) return { ok: false, content: [textBlock(`File not found: ${step.path}`)] };
      const lines = text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
      return { ok: true, content: [textBlock(`${lines} lines`)], rawOutput: { lines } };
    },
    signal,
  );
}

export async function searchStep(
  turn: Turn,
  step: Extract<Step, { type: 'search' }>,
  t: Target,
  signal: AbortSignal,
): Promise<void> {
  await toolCall(
    turn,
    t,
    { kind: 'search', title: step.title ?? `grep "${step.query}"`, rawInput: { pattern: step.query } },
    { kind: 'search' },
    async () => {
      await turn.sleep(300, signal);
      const hits = grep(t.rec.cwd, step.query);
      const files = [...new Set(hits.map((h) => h.path))];
      const summary =
        step.result ?? `${hits.length} match${hits.length === 1 ? '' : 'es'} in ${files.length} files`;
      return {
        ok: true,
        content: [
          textBlock([summary, ...hits.slice(0, 8).map((h) => `${h.path}:${h.line}: ${h.text}`)].join('\n')),
        ],
        rawOutput: { matches: hits.slice(0, 50) },
      };
    },
    signal,
  );
}

export async function editStep(
  turn: Turn,
  step: Extract<Step, { type: 'edit' }>,
  t: Target,
  signal: AbortSignal,
): Promise<void> {
  let outside = false;
  try {
    insideCwd(t.rec.cwd, step.path);
  } catch (e) {
    if (!(e instanceof OutsideCwdError)) throw e;
    outside = true;
  }
  const file = outside ? step.path : abs(t, step.path);
  await toolCall(
    turn,
    t,
    {
      kind: 'edit',
      title: step.title ?? `Edit ${step.path}`,
      rawInput: {
        file_path: file,
        old_string: step.find ?? '',
        new_string: step.replace ?? step.content ?? '',
      },
      locations: [{ path: file }],
    },
    { kind: 'edit', outsideRepo: outside },
    async () => {
      await turn.sleep(200, signal);
      if (outside)
        return { ok: false, content: [textBlock(`Refused: ${step.path} is outside the checkout.`)] };
      const r = applyEdit(t.rec.cwd, step.path, step);
      return {
        ok: true,
        content: [{ type: 'diff', path: r.abs, oldText: r.oldText, newText: r.newText }],
        rawOutput: { additions: r.additions, deletions: r.deletions, line: r.firstLine },
      };
    },
    signal,
  );
}

export async function deleteStep(
  turn: Turn,
  step: Extract<Step, { type: 'delete' }>,
  t: Target,
  signal: AbortSignal,
): Promise<void> {
  const file = abs(t, step.path);
  await toolCall(
    turn,
    t,
    {
      kind: 'delete',
      title: `Delete ${step.path}`,
      rawInput: { file_path: file },
      locations: [{ path: file }],
    },
    { kind: 'delete' },
    async () => {
      const r = deleteFile(t.rec.cwd, step.path);
      return {
        ok: r.oldText !== null,
        content:
          r.oldText === null
            ? [textBlock('File not found')]
            : [{ type: 'diff', path: file, oldText: r.oldText, newText: '' }],
      };
    },
    signal,
  );
}

export async function executeStep(
  turn: Turn,
  step: Extract<Step, { type: 'execute' }>,
  t: Target,
  signal: AbortSignal,
): Promise<void> {
  const lines = step.output ?? [];
  const total = step.durationMs ?? 800;
  const per = total / Math.max(lines.length, 1);
  await toolCall(
    turn,
    t,
    {
      kind: 'execute',
      title: step.command,
      rawInput: { command: step.command, cwd: t.rec.cwd },
    },
    { kind: 'execute', command: step.command, network: step.network, outsideRepo: step.outsideRepo },
    async (id) => {
      let acc = '';
      for (const line of lines) {
        await turn.sleep(per, signal);
        acc += `${line}\n`;
        // Live output: the whole text so far (ACP content replaces the array).
        turn.send(t, { sessionUpdate: 'tool_call_update', toolCallId: id, content: [textBlock(acc)] });
      }
      if (lines.length === 0) await turn.sleep(total, signal);
      const exitCode = step.exitCode ?? 0;
      return {
        ok: exitCode === 0,
        content: [textBlock(acc || (exitCode === 0 ? '(no output)' : `exit code ${exitCode}`))],
        rawOutput: { exitCode, stdout: acc, durationMs: total },
      };
    },
    signal,
  );
}

export async function fetchStep(
  turn: Turn,
  step: Extract<Step, { type: 'fetch' }>,
  t: Target,
  signal: AbortSignal,
): Promise<void> {
  await toolCall(
    turn,
    t,
    { kind: 'fetch', title: step.title ?? step.url, rawInput: { url: step.url } },
    { kind: 'fetch', network: true },
    async () => {
      await turn.sleep(600, signal);
      return { ok: true, content: [textBlock(step.result ?? `Fetched ${step.url}`)] };
    },
    signal,
  );
}

/** Tiny real grep over the checkout (skips .git, node_modules, binaries, big files). */
function grep(cwd: string, query: string): { path: string; line: number; text: string }[] {
  const hits: { path: string; line: number; text: string }[] = [];
  let seen = 0;
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (seen > 400 || hits.length > 200) return;
      if (e.name === '.git' || e.name === 'node_modules' || e.name.startsWith(REPO_CONFIG_DIR)) continue;
      const file = path.join(dir, e.name);
      if (e.isDirectory()) walk(file);
      else if (e.isFile() && /\.(ts|tsx|js|mjs|json|md|csv|txt|css|html)$/.test(e.name)) {
        seen++;
        if (statSync(file).size > 200_000) continue;
        const lines = readFileSync(file, 'utf8').split('\n');
        lines.forEach((text, i) => {
          if (text.includes(query))
            hits.push({ path: path.relative(cwd, file), line: i + 1, text: text.trim() });
        });
      }
    }
  };
  try {
    walk(cwd);
  } catch {
    /* unreadable dir: report what we have */
  }
  return hits;
}
