import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { type PreviewItem, REPO_CONFIG_DIR } from '@aieditor/shared';
import type { DaemonContext } from '../../core/context.ts';
import { fail } from '../../core/errors.ts';
import { readJson, writeJson } from '../../core/jsonFile.ts';
import { resolveInside } from '../../core/paths.ts';
import type { Router } from '../../core/router.ts';
import { Signer } from '../../core/signing.ts';
import { git } from '../git/runner.ts';
import { createFilesRoute, signedFileUrl } from './files.ts';
import { isPreviewable, kindOf } from './kinds.ts';

const MAX_OUTPUTS = 200;
const MAX_FILES = 3000;

interface StoredOutput {
  repoId: string;
  path: string;
  sessionId: string;
  at: number;
}

/**
 * Preview tab backend (D11): the file list, the agent-outputs feed and signed file URLs.
 * Files are served by `files.ts` from /api/files/ with a sandboxing CSP; HTML and SVG are never
 * executed on the app origin.
 */
export function registerPreview(router: Router, ctx: DaemonContext): void {
  const signer = new Signer();
  const store = path.join(ctx.config.dataDir, 'preview-outputs.json');
  let outputs: StoredOutput[] = [];
  const loaded = readJson<StoredOutput[]>(store, []).then(
    (o) => {
      outputs = Array.isArray(o) ? o : [];
    },
    () => undefined,
  );
  ctx.httpRoutes.push(createFilesRoute(signer, ctx.repos));

  const item = async (repoRoot: string, o: StoredOutput): Promise<PreviewItem | null> => {
    const abs = await resolveInside(repoRoot, o.path).catch(() => null);
    const st = abs ? await stat(abs).catch(() => null) : null;
    if (!st?.isFile()) return null;
    return {
      id: `${o.repoId}:${o.path}`,
      repoId: o.repoId,
      path: o.path,
      kind: kindOf(o.path),
      size: st.size,
      mtimeMs: o.at,
      sessionId: o.sessionId,
      origin: 'agent-output',
    };
  };

  /** Which repo does an agent-written path belong to? Absolute paths by prefix; relative ones by the most recent repo. */
  const repoFor = (p: string): { id: string; rel: string } | null => {
    const recent = ctx.repos.recent();
    if (path.isAbsolute(p)) {
      const hit = recent.find((r) => p === r.path || p.startsWith(r.path + path.sep));
      return hit ? { id: hit.id, rel: path.relative(hit.path, p) } : null;
    }
    const first = recent[0];
    return first ? { id: first.id, rel: p } : null;
  };

  // Agent outputs: files a session wrote (toolcall.updated.changes/locations), previewable kinds only.
  ctx.bus.onAny((topic, data) => {
    if (topic !== 'toolcall.updated') return;
    const tc = data as import('@aieditor/shared').ToolCall;
    if (tc.status !== 'completed') return;
    const paths = [...(tc.changes ?? []).map((c) => c.path)];
    for (const p of paths) void recordOutput(p, tc.sessionId);
  });

  async function recordOutput(p: string, sessionId: string): Promise<void> {
    const target = repoFor(p);
    if (!target || target.rel.startsWith('..') || !isPreviewable(kindOf(target.rel))) return;
    await loaded;
    const entry: StoredOutput = { repoId: target.id, path: target.rel, sessionId, at: Date.now() };
    outputs = [entry, ...outputs.filter((o) => !(o.repoId === entry.repoId && o.path === entry.path))].slice(
      0,
      MAX_OUTPUTS,
    );
    await writeJson(store, outputs).catch(() => undefined);
    const repo = await ctx.repos.require(entry.repoId).catch(() => null);
    const it = repo ? await item(repo.path, entry) : null;
    if (it) ctx.bus.emit('preview.output', it);
  }

  router.register('preview.list', async ({ repoId }) => {
    const repo = await ctx.repos.require(repoId);
    await loaded;
    const result: PreviewItem[] = [];
    const seen = new Set<string>();
    for (const o of outputs.filter((x) => x.repoId === repoId)) {
      const it = await item(repo.path, o);
      if (it) {
        result.push(it);
        seen.add(it.path);
      }
    }
    for (const rel of await listFiles(repo.path)) {
      if (seen.has(rel) || !isPreviewable(kindOf(rel))) continue;
      const st = await stat(path.join(repo.path, rel)).catch(() => null);
      if (!st?.isFile()) continue;
      result.push({
        id: `${repoId}:${rel}`,
        repoId,
        path: rel,
        kind: kindOf(rel),
        size: st.size,
        mtimeMs: st.mtimeMs,
        origin: 'file',
      });
    }
    return result;
  });

  router.register('preview.url', async ({ repoId, path: rel }) => {
    const repo = await ctx.repos.require(repoId);
    const abs = await resolveInside(repo.path, rel);
    const st = await stat(abs).catch(() => null);
    if (!st?.isFile()) fail('not_found', 'not a file');
    return signedFileUrl(signer, repoId, path.relative(repo.path, abs));
  });
}

/** Tracked + untracked-but-not-ignored files; falls back to a shallow walk outside git. */
async function listFiles(root: string): Promise<string[]> {
  try {
    const out = await git(root, ['ls-files', '-co', '--exclude-standard', '-z']);
    return out
      .split('\0')
      .filter((f) => f && !f.startsWith(`${REPO_CONFIG_DIR}/`))
      .slice(0, MAX_FILES);
  } catch {
    const names = await readdir(root).catch(() => [] as string[]);
    return names.filter((n) => !n.startsWith('.'));
  }
}
