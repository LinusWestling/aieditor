import type { PreviewItem, SessionSummary } from '@aieditor/shared';
import { useMemo, useState } from 'react';
import { useEvent, useRpc } from '../../api/hooks.ts';
import { Avatar, Icon } from '../../design/Icon.tsx';
import { useApp } from '../../state/app.tsx';
import { DevServerPane } from '../../tabs/preview/DevServerPane.tsx';
import { FileViewer } from '../../tabs/preview/FileViewer.tsx';
import type { PhoneNav } from './PhoneMain.tsx';

const KIND_ICON: Record<string, string> = {
  pdf: 'pdf',
  image: 'image',
  svg: 'shape',
  markdown: 'file',
  csv: 'table',
  video: 'video',
  audio: 'audio',
  office: 'file',
  html: 'globe',
};

/* ---------------- ph-preview ---------------- */

export function PreviewHome({ nav, sessions }: { nav: PhoneNav; sessions: SessionSummary[] }) {
  const { repo } = useApp();
  const list = useRpc('preview.list', repo ? { repoId: repo.id } : null);
  const states = useRpc('devserver.state', repo ? { repoId: repo.id } : null);
  const configs = useRpc('devserver.configs', repo ? { repoId: repo.id } : null);
  const [live, setLive] = useState<PreviewItem[]>([]);
  useEvent(
    'preview.output',
    (i) => i.repoId === repo?.id && setLive((c) => [i, ...c.filter((x) => x.id !== i.id)]),
  );
  useEvent('devserver.state', () => states.reload());
  const items = useMemo(() => {
    const m = new Map<string, PreviewItem>();
    for (const i of [...live, ...(list.data ?? [])]) if (!m.has(i.id)) m.set(i.id, i);
    return [...m.values()];
  }, [live, list.data]);
  const outputs = items.filter((i) => i.origin === 'agent-output').sort((a, b) => b.mtimeMs - a.mtimeMs);
  const files = items.filter((i) => i.origin === 'file');
  const prov = (sid?: string) => sessions.find((s) => s.id === sid)?.provider;
  const phoneCfgs = (configs.data ?? []).filter((c) => c.phone);
  return (
    <>
      <div className="phd">
        <div className="grow">
          <div className="ttl">Preview</div>
        </div>
        {nav.me}
      </div>
      <div className="pbody">
        <div className="pscroll pad" data-testid="ph-preview">
          <div className="cap">Agent outputs</div>
          {outputs.length ? (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--s3)' }}>
              {outputs.slice(0, 8).map((o) => {
                const p = prov(o.sessionId);
                return (
                  <button
                    type="button"
                    key={o.id}
                    className="card"
                    style={{ overflow: 'hidden', padding: 0 }}
                    onClick={() => nav.view(o)}
                  >
                    <div
                      className="thumb"
                      style={{ height: 80, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                    >
                      <Icon name={KIND_ICON[o.kind] ?? 'file'} />
                    </div>
                    <div className="row xs" style={{ padding: 'var(--s2)' }}>
                      {p && <Avatar provider={p} size="s" />}
                      <span className="mono ell">{o.path.split('/').pop()}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="t3 sm">Files your agents write show up here.</div>
          )}
          <div className="cap" style={{ marginTop: 'var(--s2)' }}>
            Live
          </div>
          {phoneCfgs.length ? (
            phoneCfgs.map((c) => {
              const st = states.data?.find((s) => s.configId === c.id);
              return (
                <button type="button" key={c.id} className="card pad row" onClick={nav.dev}>
                  <span
                    className={`dot ${st?.status === 'running' ? 'run' : st?.status === 'crashed' ? 'err' : 'idle'}`}
                  />
                  <b className="sm">Dev server · {c.name}</b>
                  <span className="sp" />
                  <span className="t3 xs">:{c.port}</span>
                  <Icon name="cr" size="s" />
                </button>
              );
            })
          ) : (
            <div className="t3 sm">
              No dev server is shared with the phone. Turn on “Phone” in its run configuration on the
              computer.
            </div>
          )}
          <div className="cap" style={{ marginTop: 'var(--s2)' }}>
            Files
          </div>
          {files.slice(0, 40).map((f) => (
            <button type="button" key={f.id} className="card pad row" onClick={() => nav.view(f)}>
              <Icon name={KIND_ICON[f.kind] ?? 'file'} size="s" />
              <span className="sm mono ell">{f.path}</span>
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

/* ---------------- ph-view ---------------- */

export function ViewPage({ item, nav }: { item: PreviewItem; nav: PhoneNav }) {
  return (
    <>
      <div className="phd">
        <button
          type="button"
          className="btn icon ghost"
          style={{ marginLeft: -8 }}
          onClick={nav.back}
          aria-label="Back"
        >
          <Icon name="cl" size="l" />
        </button>
        <div className="ttl grow mono ell" style={{ fontSize: 'var(--t-md)' }}>
          {item.path.split('/').pop()}
        </div>
      </div>
      <div className="pbody">
        <div className="pviewer" data-testid="ph-view">
          <FileViewer item={item} />
        </div>
      </div>
    </>
  );
}

/* ---------------- ph-dev ---------------- */

export function DevPage({ nav }: { nav: PhoneNav }) {
  return (
    <>
      <div className="phd">
        <button
          type="button"
          className="btn icon ghost"
          style={{ marginLeft: -8 }}
          onClick={nav.back}
          aria-label="Back"
        >
          <Icon name="cl" size="l" />
        </button>
        <div className="grow">
          <div className="ttl">Dev server</div>
          <div className="t3 xs">via the preview proxy · logs are read-only</div>
        </div>
      </div>
      <div className="pbody">
        <div className="pscroll" style={{ display: 'flex', flexDirection: 'column' }} data-testid="ph-dev">
          <DevServerPane />
        </div>
      </div>
    </>
  );
}
