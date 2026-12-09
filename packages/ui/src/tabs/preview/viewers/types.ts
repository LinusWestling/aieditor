import type { PreviewItem } from '@aieditor/shared';

export interface ViewerProps {
  item: PreviewItem;
  /** Signed URL of the file. */
  url: string;
  /** Slot in the viewer bar for tool controls. */
  setTools: (node: React.ReactNode) => void;
}
