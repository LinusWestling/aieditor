import type { PreviewItem } from '@aieditor/shared';
import { type ReactNode, useCallback, useState } from 'react';
import { IconButton } from '../../design/controls.tsx';
import { Icon } from '../../design/Icon.tsx';
import { Empty } from '../../design/layout.tsx';
import { useApp } from '../../state/app.tsx';
import { desktop } from '../../state/desktop.ts';
import { useSignedUrl } from './useSignedUrl.ts';
import { CsvViewer } from './viewers/CsvViewer.tsx';
import { HtmlViewer } from './viewers/HtmlViewer.tsx';
import { ImageViewer } from './viewers/ImageViewer.tsx';
import { MarkdownViewer } from './viewers/MarkdownViewer.tsx';
import { AudioViewer, VideoViewer } from './viewers/MediaViewer.tsx';
import { OfficeViewer } from './viewers/OfficeViewer.tsx';
import { PdfViewer } from './viewers/PdfViewer.tsx';
import { SvgViewer } from './viewers/SvgViewer.tsx';
import type { ViewerProps } from './viewers/types.ts';

const VIEWERS: Partial<Record<PreviewItem['kind'], (p: ViewerProps) => ReactNode>> = {
  pdf: PdfViewer,
  image: ImageViewer,
  svg: SvgViewer,
  markdown: MarkdownViewer,
  csv: CsvViewer,
  office: OfficeViewer,
  video: VideoViewer,
  audio: AudioViewer,
  html: HtmlViewer,
};

/** One file: header bar (name, viewer tools, open externally / reveal) + the viewer for its kind. */
export function FileViewer({ item }: { item: PreviewItem }) {
  const { repo } = useApp();
  const { url, error, refresh } = useSignedUrl(item.repoId, item.path);
  const [tools, setToolsState] = useState<ReactNode>(null);
  const setTools = useCallback((n: ReactNode) => setToolsState(n), []);
  const abs = repo ? `${repo.path}/${item.path}` : null;
  const Viewer = VIEWERS[item.kind];
  return (
    <section className="panel grow rel" data-testid="preview-viewer" data-kind={item.kind}>
      <div className="ph">
        <span className="mono b ell">{item.path}</span>
        <span className="sp" />
        {tools}
        {desktop?.openPath && abs ? (
          <IconButton
            icon="ext"
            label="Open externally"
            size="s"
            ghost
            onClick={() => desktop?.openPath?.(abs)}
          />
        ) : (
          url && (
            <a
              className="btn icon sm ghost"
              title="Download"
              href={url}
              download={item.path.split('/').pop()}
            >
              <Icon name="ext" size="s" />
            </a>
          )
        )}
        {desktop?.revealPath && abs && (
          <IconButton
            icon="folder"
            label="Reveal in folder"
            size="s"
            ghost
            onClick={() => desktop?.revealPath?.(abs)}
          />
        )}
      </div>
      <div className="fill pv-viewer-body">
        {error ? (
          <Empty
            tone="t2"
            action={
              <button type="button" className="btn sm" onClick={refresh}>
                Retry
              </button>
            }
          >
            Couldn’t open this file: {error}
          </Empty>
        ) : !url ? (
          <Empty>Opening…</Empty>
        ) : Viewer ? (
          <Viewer item={item} url={url} setTools={setTools} />
        ) : (
          <Empty icon="file">
            <div className="t2">No preview for this file type. Download it to open it elsewhere.</div>
          </Empty>
        )}
      </div>
    </section>
  );
}
