import { useFetched } from '../useSignedUrl.ts';
import type { ViewerProps } from './types.ts';

/** Static HTML preview: sandbox="" gives it an opaque origin and no scripts; use the dev server for live pages. */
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
        style={{ border: 0, width: '100%', height: '100%', colorScheme: 'light' }}
      />
    </div>
  );
}
