import type { GitOpResult, GitStatus, GitStatusEntry } from '@aieditor/shared';
import { useState } from 'react';
import { useAction } from '../../api/action.ts';
import { Checkbox } from '../../design/controls.tsx';
import { baseName } from '../../domains/git/logic.ts';
import { useApp } from '../../state/app.tsx';
import { BackButton } from './PhoneHeader.tsx';
import type { PhoneNav } from './PhoneMain.tsx';
import { staged } from './review.ts';

/* ---------------- ph-commit ---------------- */

export function CommitPage({
  status,
  nav,
  onResult,
}: {
  status?: GitStatus;
  nav: PhoneNav;
  onResult: (r: GitOpResult) => void;
}) {
  const { api, repo } = useApp();
  const stagedList = status?.entries.filter(staged) ?? [];
  const all = status?.entries.filter((e) => e.worktree !== 'ignored') ?? [];
  const [which, setWhich] = useState<'staged' | 'all'>(stagedList.length ? 'staged' : 'all');
  const [msg, setMsg] = useState('');
  const [push, setPush] = useState(true);
  const upstream = status?.branch.upstream;
  const names = (l: GitStatusEntry[]) =>
    l
      .slice(0, 3)
      .map((e) => baseName(e.path))
      .join(', ') + (l.length > 3 ? '…' : '');
  const untracked = all.filter((e) => e.worktree === 'untracked').length;
  const tracked = all.length - untracked;

  const [go, busy] = useAction(async () => {
    if (!repo) return;
    const c = await api.call('git.commit', {
      repoId: repo.id,
      message: msg.trim(),
      ...(which === 'all' ? { all: true } : {}),
    });
    if (!c.ok || !push) {
      onResult(c);
      return nav.back();
    }
    const p = await api.call('git.push', { repoId: repo.id, ...(upstream ? {} : { setUpstream: true }) });
    onResult(p);
    nav.back();
  });
  return (
    <>
      <div className="phd">
        <BackButton onBack={nav.back} />
        <div className="ttl grow">Commit &amp; push</div>
      </div>
      <div className="pbody">
        <div className="pscroll pad" data-testid="ph-commit">
          <button
            type="button"
            className={`opt${which === 'staged' ? ' on' : ''}`}
            disabled={!stagedList.length}
            onClick={() => setWhich('staged')}
          >
            <span className={`radio${which === 'staged' ? ' on' : ''}`} />
            <div>
              <b className="sm">What’s staged on desktop</b>
              <div className="t3 xs">
                {stagedList.length
                  ? `${stagedList.length} file${stagedList.length === 1 ? '' : 's'} · ${names(stagedList)}`
                  : 'Nothing staged'}
              </div>
            </div>
          </button>
          <button
            type="button"
            className={`opt${which === 'all' ? ' on' : ''}`}
            onClick={() => setWhich('all')}
          >
            <span className={`radio${which === 'all' ? ' on' : ''}`} />
            <div>
              <b className="sm">All changes to tracked files</b>
              <div className="t3 xs">
                {tracked} file{tracked === 1 ? '' : 's'}
                {untracked
                  ? ` · ${untracked} new file${untracked === 1 ? '' : 's'} stay out (add them on the desktop)`
                  : ''}
              </div>
            </div>
          </button>
          <label className="in ta pmid">
            <textarea
              className="bare pre-wrap"
              value={msg}
              onChange={(e) => setMsg(e.target.value)}
              placeholder="Commit message"
            />
          </label>
          {/* biome-ignore lint/a11y/noLabelWithoutControl: the Checkbox inside is a <button>, a labelable control; tapping the text toggles it */}
          <label className="row sm">
            <Checkbox on={push} onChange={setPush} label="Push" />
            Push to {upstream ?? `origin/${status?.branch.branch ?? ''}`}
          </label>
          <span className="sp" />
          <button
            type="button"
            className="btn pri lg block"
            disabled={!msg.trim() || busy}
            onClick={() => void go()}
          >
            {busy ? 'Working…' : push ? 'Commit & push' : 'Commit'}
          </button>
        </div>
      </div>
    </>
  );
}
