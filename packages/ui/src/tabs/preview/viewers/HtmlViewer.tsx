import { useFetched } from '../useSignedUrl.ts';
import type { ViewerProps } from './types.ts';

/**
 * Static HTML preview: sandbox="" gives it an opaque origin and no scripts; use the dev server for live pages.
 * Do not set color-scheme on the iframe: a scheme differing from the app's makes Chromium paint an opaque
 * canvas over the page's own body background (blank white iframe in dark theme).
 */
export function HtmlViewer({ url }: ViewerProps) {
  const { data, error } = useFetched<string>(url, 'text');
  if (error) return <div className="empty t2">Could not load: {error}</div>;
  return (
    <div className="fill" style={{ background: '#fff' }}>
      <iframe
        title="HTML preview"
        sandbox=""
        srcDoc={data ?? ''}
        data-testid="pv-html"
        style={{ border: 0, width: '100%', height: '100%' }}
      />
    </div>
  );
}
