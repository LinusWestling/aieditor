import { IconButton } from '../../../design/controls.tsx';
import { useEscape } from '../../../design/hooks/useEscape.ts';
import { Empty, PanelHeader } from '../../../design/layout.tsx';
import { Sheet } from '../../../design/Sheet.tsx';
import { baseName } from '../../../domains/git/logic.ts';
import { useLinkedPreview } from '../../../domains/preview/data.ts';
import { FileViewer } from '../../../domains/preview/FileViewer.tsx';

/**
 * ph-preview-sheet: the file a `preview:` link in the chat names, in a tall sheet over the chat. Closing it
 * returns to the chat where it was; nothing about the phone's tabs or routes changes.
 */
export function PreviewSheet({ path, onClose }: { path: string; onClose: () => void }) {
  const linked = useLinkedPreview(path);
  useEscape(onClose);
  return (
    <Sheet onClose={onClose} tall gap="var(--s2)" testId="ph-preview-sheet">
      <PanelHeader
        title={<span className="mono ell">{baseName(path)}</span>}
        actions={<IconButton icon="x" label="Close preview" ghost onClick={onClose} />}
      />
      <div className="fill">
        <div className="pviewer">
          {linked.state === 'item' ? (
            <FileViewer item={linked.item} />
          ) : linked.state === 'loading' ? (
            <Empty>Opening…</Empty>
          ) : (
            <Empty tone="t2" icon="file">
              {linked.message}
            </Empty>
          )}
        </div>
      </div>
    </Sheet>
  );
}
