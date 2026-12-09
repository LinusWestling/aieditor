import path from 'node:path';
import type { PreviewKind } from '@aieditor/shared';

const KINDS: Record<string, PreviewKind> = {
  '.pdf': 'pdf',
  '.png': 'image',
  '.jpg': 'image',
  '.jpeg': 'image',
  '.gif': 'image',
  '.webp': 'image',
  '.avif': 'image',
  '.bmp': 'image',
  '.ico': 'image',
  '.svg': 'svg',
  '.md': 'markdown',
  '.markdown': 'markdown',
  '.csv': 'csv',
  '.tsv': 'csv',
  '.docx': 'office',
  '.pptx': 'office',
  '.xlsx': 'office',
  '.mp4': 'video',
  '.webm': 'video',
  '.mov': 'video',
  '.m4v': 'video',
  '.mp3': 'audio',
  '.wav': 'audio',
  '.ogg': 'audio',
  '.m4a': 'audio',
  '.flac': 'audio',
  '.html': 'html',
  '.htm': 'html',
  '.txt': 'text',
  '.log': 'text',
  '.json': 'text',
};

const MIME: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.flac': 'audio/flac',
  '.csv': 'text/csv; charset=utf-8',
  '.tsv': 'text/tab-separated-values; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.markdown': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.log': 'text/plain; charset=utf-8',
  '.json': 'text/plain; charset=utf-8',
  // HTML is deliberately served as plain text: it must never execute on the app origin.
  '.html': 'text/plain; charset=utf-8',
  '.htm': 'text/plain; charset=utf-8',
};

export const kindOf = (file: string): PreviewKind => KINDS[path.extname(file).toLowerCase()] ?? 'unknown';

export const mimeOf = (file: string): string =>
  MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream';

/** Kinds worth listing in the file tree and the outputs feed (plain text/code belongs to the editor). */
export const isPreviewable = (kind: PreviewKind): boolean => kind !== 'text' && kind !== 'unknown';

/** Kinds that may be shown inline by the browser; everything else is a download. */
export const inlineKinds: ReadonlySet<PreviewKind> = new Set([
  'pdf',
  'image',
  'video',
  'audio',
  'csv',
  'markdown',
  'text',
]);
