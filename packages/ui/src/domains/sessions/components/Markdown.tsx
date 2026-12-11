import { marked, type Token, type Tokens } from 'marked';
import { memo, type ReactNode, useContext, useState } from 'react';
import { Icon } from '../../../design/Icon.tsx';
import { useAppOptional } from '../../../state/app.tsx';
import { PREVIEW_SCHEME, PreviewOpener, previewPath, requestPreview } from '../../../state/previewLink.ts';

/**
 * Agent text as GitHub-flavoured Markdown, built from marked's token tree straight into React elements.
 * Nothing goes through innerHTML: raw HTML in the text shows as literal text, links are limited to
 * http(s)/mailto and open outside the app, `preview:<path>` links open a repo file in the Preview tab (or where a
 * `PreviewOpener` says: the phone chat's temporary sheet),
 * and images show as links (no remote loads from agent text).
 */
export const Markdown = memo(function Markdown({
  text,
  rel = (s) => s,
}: {
  text: string;
  /** Rewrites absolute paths for display (repo-relative, ~). */
  rel?: (s: string) => string;
}) {
  // breaks: agents write single newlines on purpose ("one per line"); the CLI shows them, so do we.
  const tokens = marked.lexer(text, { gfm: true, breaks: true });
  return <div className="ag-md">{blocks(tokens, rel)}</div>;
});

type Rel = (s: string) => string;

const SAFE_URL = /^(https?:|mailto:)/i;
export const safeHref = (href: string | undefined | null): string | null => {
  const h = (href ?? '').trim();
  return SAFE_URL.test(h) ? h : null;
};

const ENT: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  '#39': "'",
  apos: "'",
  nbsp: ' ',
};
const decode = (s: string) => s.replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (_, e: string) => ENT[e] ?? _);

function blocks(tokens: Token[], rel: Rel): ReactNode[] {
  return tokens.map((t, i) => block(t, i, rel));
}

function block(t: Token, key: number, rel: Rel): ReactNode {
  switch (t.type) {
    case 'space':
    case 'def':
      return null;
    case 'heading': {
      const h = t as Tokens.Heading;
      const Tag = `h${Math.min(6, Math.max(1, h.depth))}` as 'h1';
      return <Tag key={key}>{inline(h.tokens, rel)}</Tag>;
    }
    case 'paragraph':
      return <p key={key}>{inline((t as Tokens.Paragraph).tokens, rel)}</p>;
    case 'text': {
      const x = t as Tokens.Text;
      return <p key={key}>{x.tokens ? inline(x.tokens, rel) : rel(decode(x.text))}</p>;
    }
    case 'code': {
      const c = t as Tokens.Code;
      return <CodeBlock key={key} code={c.text} lang={c.lang} />;
    }
    case 'blockquote':
      return <blockquote key={key}>{blocks((t as Tokens.Blockquote).tokens, rel)}</blockquote>;
    case 'hr':
      return <hr key={key} />;
    case 'list': {
      const l = t as Tokens.List;
      const items = l.items.map((it, j) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: list items have no ids
        <li key={j} className={it.task ? 'task' : undefined}>
          {it.task && <span className={`ag-md-chk${it.checked ? ' on' : ''}`} aria-hidden />}
          {listItem(it, rel)}
        </li>
      ));
      return l.ordered ? (
        <ol key={key} start={typeof l.start === 'number' && l.start !== 1 ? l.start : undefined}>
          {items}
        </ol>
      ) : (
        <ul key={key}>{items}</ul>
      );
    }
    case 'table': {
      const tb = t as Tokens.Table;
      const align = (a: string | null) => (a ? { textAlign: a as 'left' } : undefined);
      return (
        <div key={key} className="ag-md-table">
          <table>
            <thead>
              <tr>
                {tb.header.map((c, j) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: table cells have no ids
                  <th key={j} style={align(c.align)}>
                    {inline(c.tokens, rel)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tb.rows.map((r, j) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: table rows have no ids
                <tr key={j}>
                  {r.map((c, k) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: table cells have no ids
                    <td key={k} style={align(c.align)}>
                      {inline(c.tokens, rel)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
    case 'html':
      // Raw HTML is never interpreted: show it as the text the agent wrote.
      return (
        <p key={key} className="ag-md-raw">
          {(t as Tokens.HTML).text}
        </p>
      );
    default:
      return 'tokens' in t && Array.isArray(t.tokens) ? (
        <p key={key}>{inline(t.tokens as Token[], rel)}</p>
      ) : (
        <p key={key}>{rel(decode(String((t as { text?: string }).text ?? t.raw)))}</p>
      );
  }
}

function listItem(it: Tokens.ListItem, rel: Rel): ReactNode {
  const toks = it.tokens.filter((x) => x.type !== 'checkbox');
  // Tight items hold a bare text token: render it inline, not as a paragraph.
  if (!it.loose && toks.every((x) => x.type === 'text')) {
    return toks.map((x, j) => {
      const tx = x as Tokens.Text;
      // biome-ignore lint/suspicious/noArrayIndexKey: inline runs have no ids
      return <span key={j}>{tx.tokens ? inline(tx.tokens, rel) : rel(decode(tx.text))}</span>;
    });
  }
  return blocks(toks, rel);
}

function inline(tokens: Token[] | undefined, rel: Rel): ReactNode[] {
  return (tokens ?? []).map((t, i) => inl(t, i, rel));
}

function inl(t: Token, key: number, rel: Rel): ReactNode {
  switch (t.type) {
    case 'text': {
      const x = t as Tokens.Text;
      return x.tokens ? <span key={key}>{inline(x.tokens, rel)}</span> : rel(decode(x.text));
    }
    case 'escape':
      return (t as Tokens.Escape).text;
    case 'strong':
      return <strong key={key}>{inline((t as Tokens.Strong).tokens, rel)}</strong>;
    case 'em':
      return <em key={key}>{inline((t as Tokens.Em).tokens, rel)}</em>;
    case 'del':
      return <del key={key}>{inline((t as Tokens.Del).tokens, rel)}</del>;
    case 'codespan':
      return <code key={key}>{rel(decode((t as Tokens.Codespan).text))}</code>;
    case 'br':
      return <br key={key} />;
    case 'link': {
      const l = t as Tokens.Link;
      const body = inline(l.tokens, rel);
      if (PREVIEW_SCHEME.test(l.href.trim()))
        return (
          <PreviewLink key={key} href={l.href.trim()}>
            {body}
          </PreviewLink>
        );
      const href = safeHref(l.href);
      return href ? (
        <a key={key} href={href} target="_blank" rel="noopener noreferrer" title={l.title ?? href}>
          {body}
        </a>
      ) : (
        <span key={key}>{body}</span>
      );
    }
    case 'image': {
      const im = t as Tokens.Image;
      const href = safeHref(im.href);
      return href ? (
        <a key={key} href={href} target="_blank" rel="noopener noreferrer">
          [image: {im.text || href}]
        </a>
      ) : (
        <span key={key}>[image: {im.text}]</span>
      );
    }
    case 'html':
      return <span key={key}>{(t as Tokens.HTML).text}</span>;
    default:
      return 'tokens' in t && Array.isArray(t.tokens) ? (
        <span key={key}>{inline(t.tokens as Token[], rel)}</span>
      ) : (
        String((t as { text?: string }).text ?? t.raw)
      );
  }
}

/** A `preview:<path>` link: opens it through the `PreviewOpener` if one is set, else in the Preview tab. */
function PreviewLink({ href, children }: { href: string; children: ReactNode }) {
  const app = useAppOptional();
  const open = useContext(PreviewOpener);
  return (
    <a
      href={href}
      title={`Open ${href.replace(PREVIEW_SCHEME, '')} in Preview`}
      onClick={(e) => {
        e.preventDefault();
        if (open) return open(previewPath(href));
        requestPreview(href);
        app?.setTab('preview');
      }}
    >
      <Icon name="eye" size="s" /> {children}
    </a>
  );
}

/** A fenced code block with its language and a Copy button. */
export function CodeBlock({ code, lang }: { code: string; lang?: string | undefined }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="ag-md-code">
      <div className="ag-md-code-h">
        <span className="mono xs t3">{lang?.split(/\s/)[0] || 'text'}</span>
        <span className="sp" />
        <button
          type="button"
          className="btn sm ghost"
          aria-label="Copy code"
          onClick={() => {
            navigator.clipboard?.writeText(code).then(
              () => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1400);
              },
              () => {},
            );
          }}
        >
          <Icon name={copied ? 'check' : 'copy'} size="s" />
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre>
        <code>{code}</code>
      </pre>
    </div>
  );
}
