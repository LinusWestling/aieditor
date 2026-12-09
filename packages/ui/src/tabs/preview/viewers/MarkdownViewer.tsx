import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { useEffect, useMemo, useState } from 'react';
import { Icon } from '../../../design/Icon.tsx';
import { useApp } from '../../../state/app.tsx';
import { useFetched } from '../useSignedUrl.ts';
import type { ViewerProps } from './types.ts';

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A') {
    node.setAttribute('rel', 'noopener noreferrer');
    node.setAttribute('target', '_blank');
  }
});

/** Markdown → HTML → DOMPurify (no scripts, no event handlers, no iframes/forms). */
export const renderMarkdown = (md: string): string =>
  DOMPurify.sanitize(marked.parse(md, { async: false, gfm: true }) as string, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['style', 'form', 'input', 'iframe'],
  });

export function MarkdownViewer({ url, setTools }: ViewerProps) {
  const { setTab } = useApp();
  const [mode, setMode] = useState<'rendered' | 'source'>('rendered');
  const { data, error } = useFetched<string>(url, 'text');
  const html = useMemo(() => (data === undefined ? '' : renderMarkdown(data)), [data]);
  useEffect(() => {
    setTools(
      <>
        <span className="seg">
          <button
            type="button"
            className={mode === 'rendered' ? 'on' : ''}
            onClick={() => setMode('rendered')}
          >
            Rendered
          </button>
          <button type="button" className={mode === 'source' ? 'on' : ''} onClick={() => setMode('source')}>
            Source
          </button>
        </span>
        <button type="button" className="btn sm" onClick={() => setTab('review')}>
          <Icon name="edit" size="s" />
          Edit
        </button>
      </>,
    );
  }, [mode, setTab, setTools]);
  if (error) return <div className="empty t2">Could not load: {error}</div>;
  if (mode === 'source')
    return (
      <div className="fill" style={{ overflow: 'auto' }}>
        <pre className="term" style={{ whiteSpace: 'pre-wrap', color: 'var(--text)' }}>
          {data}
        </pre>
      </div>
    );
  return (
    <div className="fill" style={{ overflow: 'auto', padding: 'var(--s6)' }}>
      <div
        className="paper md"
        data-testid="pv-md"
        style={{ width: 'min(720px, 100%)', margin: '0 auto', fontFamily: 'var(--font)' }}
        // biome-ignore lint/security/noDangerouslySetInnerHtml: sanitised by DOMPurify in renderMarkdown
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
}
