import type { PreviewItem } from '@aieditor/shared';
import { describe, expect, it } from 'vitest';
import { linkedPreview } from './linked.ts';

const item = (repoId: string, path: string): PreviewItem => ({
  id: `${repoId}:${path}`,
  repoId,
  path,
  kind: 'html',
  size: 1,
  mtimeMs: 1,
  origin: 'file',
});
const base = { want: 'docs/a.html', repoId: 'r1', located: undefined, other: undefined };

describe('linkedPreview', () => {
  it('waits for the open repository list', () => {
    expect(linkedPreview({ ...base, items: undefined })).toEqual({ state: 'loading' });
  });

  it('finds the file in the open repository without asking the daemon', () => {
    const hit = item('r1', 'docs/a.html');
    expect(linkedPreview({ ...base, items: [item('r1', 'x.png'), hit] })).toEqual({
      state: 'item',
      item: hit,
    });
  });

  it('waits for preview.locate when the file is not in the list', () => {
    expect(linkedPreview({ ...base, items: [] })).toEqual({ state: 'loading' });
  });

  it('reports a file the daemon cannot find, or one in this repository that is not previewable', () => {
    expect(linkedPreview({ ...base, items: [], located: null })).toEqual({
      state: 'missing',
      message: 'Not a previewable file: docs/a.html',
    });
    expect(
      linkedPreview({ ...base, items: [], located: { abs: '/r1/docs/a.html', repoId: 'r1' } }).state,
    ).toBe('missing');
  });

  it('reports a file outside every known repository', () => {
    expect(linkedPreview({ ...base, items: [], located: { abs: '/tmp/a.html', repoId: null } })).toEqual({
      state: 'missing',
      message: '/tmp/a.html is not in a repository this app knows.',
    });
  });

  it("shows a file from another known repository from that repository's list, without switching", () => {
    const located = { abs: '/code/other/docs/a.html', repoId: 'r2' };
    expect(linkedPreview({ ...base, items: [], located })).toEqual({ state: 'loading' });
    const hit = item('r2', 'docs/a.html');
    expect(
      linkedPreview({ ...base, items: [], located, other: { path: '/code/other/', items: [hit] } }),
    ).toEqual({
      state: 'item',
      item: hit,
    });
    expect(
      linkedPreview({ ...base, items: [], located, other: { path: '/code/other', items: [] } }).state,
    ).toBe('missing');
  });
});
