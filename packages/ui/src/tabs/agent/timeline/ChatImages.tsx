import type { ChatImage } from '@aieditor/shared';
import { useCallback, useEffect, useState } from 'react';
import { IconButton } from '../../../design/controls.tsx';
import { useEscape } from '../../../design/hooks/useEscape.ts';
import { Icon } from '../../../design/Icon.tsx';
import { useApp } from '../../../state/app.tsx';

/** Signed URL of an attached image; `retry` mints a new one (they expire after 30 min). */
function useImageUrl(sessionId: string, imageId: string) {
  const { api, conn } = useApp();
  const [url, setUrl] = useState<string>();
  const [tick, setTick] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: tick forces a new URL.
  useEffect(() => {
    if (conn !== 'open') return;
    let live = true;
    api.call('session.imageUrl', { sessionId, imageId }).then(
      (r) => live && setUrl(r.url),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [api, conn, sessionId, imageId, tick]);
  return { url, retry: useCallback(() => setTick((t) => t + 1), []) };
}

/** PNG blob of the image: the clipboard takes PNG only, so other formats are redrawn. */
async function pngBlob(url: string): Promise<Blob> {
  const blob = await (await fetch(url)).blob();
  if (blob.type === 'image/png') return blob;
  const bmp = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  canvas.getContext('2d')?.drawImage(bmp, 0, 0);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('could not convert the image'))), 'image/png'),
  );
}

/** Thumbnails of the images attached to a user message; click for the large view (copy, save). */
export function ChatImages({ sessionId, images }: { sessionId: string; images: ChatImage[] }) {
  const [open, setOpen] = useState<ChatImage | null>(null);
  return (
    <div className="ag-imgs" data-testid="msg-images">
      {images.map((im) => (
        <Thumb key={im.id} sessionId={sessionId} image={im} onOpen={() => setOpen(im)} />
      ))}
      {open && <Lightbox sessionId={sessionId} image={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Thumb({ sessionId, image, onOpen }: { sessionId: string; image: ChatImage; onOpen: () => void }) {
  const { url, retry } = useImageUrl(sessionId, image.id);
  return (
    <button type="button" className="ag-img" title="Open image" onClick={onOpen}>
      {url ? <img src={url} alt={image.name} onError={retry} /> : <span className="ag-img-ph" />}
    </button>
  );
}

function Lightbox({
  sessionId,
  image,
  onClose,
}: {
  sessionId: string;
  image: ChatImage;
  onClose: () => void;
}) {
  const { toast } = useApp();
  const { url, retry } = useImageUrl(sessionId, image.id);
  useEscape(onClose);
  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob(url) })]);
      toast('Image copied', 'info');
    } catch (e) {
      toast(`Could not copy the image: ${(e as Error).message}`, 'error');
    }
  };
  return (
    <div className="ag-lightbox" role="dialog" aria-modal="true" data-testid="image-viewer" onClick={onClose}>
      <div className="ag-lightbox-bar" onClick={(e) => e.stopPropagation()}>
        <span className="t2 sm ell">{image.name}</span>
        <span className="sp" />
        <button type="button" className="btn sm" disabled={!url} data-testid="image-copy" onClick={copy}>
          <Icon name="copy" size="s" />
          Copy
        </button>
        <a
          className={`btn sm${url ? '' : ' disabled'}`}
          href={url}
          download={image.name}
          data-testid="image-save"
        >
          <Icon name="download" size="s" />
          Save
        </a>
        <IconButton icon="x" label="Close" size="s" ghost onClick={onClose} />
      </div>
      {url && <img src={url} alt={image.name} onError={retry} onClick={(e) => e.stopPropagation()} />}
    </div>
  );
}
