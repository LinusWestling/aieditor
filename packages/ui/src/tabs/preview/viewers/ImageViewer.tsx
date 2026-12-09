import { useEffect, useState } from 'react';
import { formatBytes } from '../useSignedUrl.ts';
import type { ViewerProps } from './types.ts';

export function ImageViewer({ item, url, setTools }: ViewerProps) {
  const [fit, setFit] = useState(true);
  const [dim, setDim] = useState<string>('');
  useEffect(() => {
    setTools(
      <>
        <span className="t3 xs">
          {dim} {dim && '·'} {formatBytes(item.size)}
        </span>
        <span className="seg">
          <button type="button" className={fit ? 'on' : ''} onClick={() => setFit(true)}>
            Fit
          </button>
          <button type="button" className={fit ? '' : 'on'} onClick={() => setFit(false)}>
            1:1
          </button>
        </span>
      </>,
    );
  }, [fit, dim, item.size, setTools]);
  return (
    <div className="canvas" style={{ alignItems: fit ? 'center' : 'flex-start', overflow: 'auto' }}>
      <img
        src={url}
        alt={item.path}
        data-testid="pv-image"
        onLoad={(e) => setDim(`${e.currentTarget.naturalWidth} × ${e.currentTarget.naturalHeight}`)}
        style={
          fit
            ? {
                maxWidth: '100%',
                maxHeight: '100%',
                objectFit: 'contain',
                borderRadius: 10,
                boxShadow: '0 20px 50px -20px #000a',
                border: '1px solid var(--line-2)',
              }
            : { maxWidth: 'none', border: '1px solid var(--line-2)' }
        }
      />
    </div>
  );
}
