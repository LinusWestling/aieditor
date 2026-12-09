import { useEffect, useState } from 'react';
import { Icon } from '../../../design/Icon.tsx';
import { useFetched } from '../useSignedUrl.ts';
import type { ViewerProps } from './types.ts';

/** SVG is only ever shown through <img>: scripts inside never run. Source is shown as inert text. */
export function SvgViewer({ item, url, setTools }: ViewerProps) {
  const [mode, setMode] = useState<'render' | 'source'>('render');
  const src = useFetched<string>(mode === 'source' ? url : undefined, 'text');
  useEffect(() => {
    setTools(
      <>
        <span className="seg">
          <button type="button" className={mode === 'render' ? 'on' : ''} onClick={() => setMode('render')}>
            Render
          </button>
          <button type="button" className={mode === 'source' ? 'on' : ''} onClick={() => setMode('source')}>
            Source
          </button>
        </span>
        <span className="chip">
          <Icon name="shield" size="s" />
          scripts disabled
        </span>
      </>,
    );
  }, [mode, setTools]);
  if (mode === 'source')
    return (
      <div className="fill" style={{ overflow: 'auto' }}>
        <pre
          className="term"
          style={{ whiteSpace: 'pre-wrap', color: 'var(--text)' }}
          data-testid="pv-svg-source"
        >
          {src.data ?? src.error ?? 'Loading…'}
        </pre>
      </div>
    );
  return (
    <div className="canvas" style={{ alignItems: 'center' }}>
      <div
        style={{
          background: '#fff',
          borderRadius: 10,
          padding: 20,
          boxShadow: '0 20px 50px -24px #000a',
          maxWidth: '100%',
          maxHeight: '100%',
          overflow: 'auto',
        }}
      >
        <img
          src={url}
          alt={item.path}
          data-testid="pv-svg"
          style={{ display: 'block', maxWidth: '100%', maxHeight: '70vh' }}
        />
      </div>
    </div>
  );
}
