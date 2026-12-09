/**
 * Tiny SKILL.md frontmatter reader (no YAML dependency). It understands exactly what skills use:
 * top-level `key: value` pairs with plain, single- or double-quoted scalars, `>`/`|` block scalars,
 * plain multi-line continuation, block lists (`- item`) and inline lists (`[a, b]`).
 * Nested maps (`metadata:`) are skipped.
 */

export type FrontmatterValue = string | string[];

export interface ParsedSkillFile {
  /** False when there is no `---` block at the top. */
  hasFrontmatter: boolean;
  data: Record<string, FrontmatterValue>;
  body: string;
}

export function parseSkillFile(text: string): ParsedSkillFile {
  const src = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const lines = src.split('\n');
  if (lines[0]?.trimEnd() !== '---') return { hasFrontmatter: false, data: {}, body: src };
  let end = -1;
  for (let i = 1; i < lines.length; i++) {
    const l = (lines[i] ?? '').trimEnd();
    if (l === '---' || l === '...') {
      end = i;
      break;
    }
  }
  if (end < 0) return { hasFrontmatter: false, data: {}, body: src };
  return {
    hasFrontmatter: true,
    data: parseBlock(lines.slice(1, end)),
    body: lines.slice(end + 1).join('\n'),
  };
}

const KEY = /^([A-Za-z_][\w.-]*)\s*:(?:\s+(.*)|\s*)$/;

function parseBlock(lines: string[]): Record<string, FrontmatterValue> {
  const out: Record<string, FrontmatterValue> = {};
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? '';
    const m = /^\S/.test(line) ? KEY.exec(line) : null;
    i++;
    if (!m) continue;
    const key = m[1] as string;
    const rest = (m[2] ?? '').trim();
    // Collect the indented (or list) lines that belong to this key.
    const cont: string[] = [];
    while (i < lines.length) {
      const next = lines[i] ?? '';
      const isChild = /^\s+\S/.test(next) || next.trim() === '' || /^-(\s|$)/.test(next);
      if (!isChild) break;
      cont.push(next);
      i++;
    }
    while (cont.length > 0 && (cont[cont.length - 1] ?? '').trim() === '') cont.pop();

    if (rest === '' || rest.startsWith('#')) {
      const items = cont.filter((l) => l.trim() !== '');
      if (items.length > 0 && items.every((l) => /^\s*-(\s|$)/.test(l))) {
        out[key] = items.map((l) => scalar(l.replace(/^\s*-\s*/, '')));
      } else {
        out[key] = ''; // nested map or empty value: not interesting for skills
      }
    } else if (/^[>|][+-]?\d*\s*(#.*)?$/.test(rest)) {
      out[key] = blockScalar(rest[0] as string, rest, cont);
    } else if (rest.startsWith('[')) {
      out[key] = inlineList([rest, ...cont.map((l) => l.trim())].join(' '));
    } else {
      // Plain or quoted scalar, possibly continued on indented lines.
      const quote = rest[0];
      if ((quote === '"' || quote === "'") && !closesQuote(rest, quote)) {
        out[key] = scalar([rest, ...cont.map((l) => l.trim())].join(' '));
      } else {
        const parts = [rest, ...cont.filter((l) => l.trim() !== '').map((l) => l.trim())];
        out[key] = quote === '"' || quote === "'" ? scalar(rest) : scalar(parts.join(' '));
      }
    }
  }
  return out;
}

function closesQuote(s: string, quote: string): boolean {
  for (let i = 1; i < s.length; i++) {
    const c = s[i];
    if (quote === '"' && c === '\\') {
      i++;
      continue;
    }
    if (c === quote) {
      if (quote === "'" && s[i + 1] === "'") {
        i++;
        continue;
      }
      return true;
    }
  }
  return false;
}

function blockScalar(style: string, header: string, cont: string[]): string {
  const chomp = /[+-]/.exec(header)?.[0];
  const body = cont;
  const indent = Math.min(
    ...body.filter((l) => l.trim() !== '').map((l) => (/^\s*/.exec(l) as RegExpExecArray)[0].length),
  );
  const rows = body.map((l) => (l.trim() === '' ? '' : l.slice(Number.isFinite(indent) ? indent : 0)));
  let text: string;
  if (style === '|') {
    text = rows.join('\n');
  } else {
    // Folded: single newlines become spaces, blank lines stay paragraph breaks.
    text = rows
      .join('\n')
      .split(/\n{2,}/)
      .map((p) => p.split('\n').join(' '))
      .join('\n');
  }
  return chomp === '-' ? text.trimEnd() : text.trim();
}

/** Decode one scalar token: strips quotes and unescapes, or trims a trailing ` # comment` of plain text. */
function scalar(raw: string): string {
  const s = raw.trim();
  if (s.startsWith('"')) {
    const end = endOfQuoted(s, '"');
    return unescapeDouble(s.slice(1, end < 0 ? s.length : end));
  }
  if (s.startsWith("'")) {
    const end = endOfQuoted(s, "'");
    return s.slice(1, end < 0 ? s.length : end).replace(/''/g, "'");
  }
  return s.replace(/\s+#.*$/, '').trim();
}

function endOfQuoted(s: string, quote: string): number {
  for (let i = 1; i < s.length; i++) {
    if (quote === '"' && s[i] === '\\') {
      i++;
      continue;
    }
    if (s[i] === quote) {
      if (quote === "'" && s[i + 1] === "'") {
        i++;
        continue;
      }
      return i;
    }
  }
  return -1;
}

function unescapeDouble(s: string): string {
  return s.replace(/\\(["\\/nrt0]|x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4})/g, (_m, e: string) => {
    switch (e[0]) {
      case 'n':
        return '\n';
      case 'r':
        return '\r';
      case 't':
        return '\t';
      case '0':
        return '\0';
      case 'x':
      case 'u':
        return String.fromCharCode(Number.parseInt(e.slice(1), 16));
      default:
        return e;
    }
  });
}

function inlineList(raw: string): string[] {
  const inner = raw.trim().replace(/^\[/, '').replace(/\].*$/s, '');
  return splitTop(inner, /,/)
    .map((x) => scalar(x))
    .filter((x) => x !== '');
}

/** Split on `sep` outside quotes and brackets/parentheses. */
function splitTop(s: string, sep: RegExp): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote = '';
  let cur = '';
  for (const c of s) {
    if (quote) {
      cur += c;
      if (c === quote) quote = '';
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      cur += c;
    } else if (c === '(' || c === '[' || c === '{') {
      depth++;
      cur += c;
    } else if (c === ')' || c === ']' || c === '}') {
      depth = Math.max(0, depth - 1);
      cur += c;
    } else if (depth === 0 && sep.test(c)) {
      parts.push(cur);
      cur = '';
    } else {
      cur += c;
    }
  }
  parts.push(cur);
  return parts;
}

/**
 * `allowed-tools` in any of its spellings: "Bash(git *), Read", "Read Grep Bash(git status:*)",
 * a block list or an inline list. Each list item may itself hold several tools.
 */
export function toolList(v: FrontmatterValue | undefined): string[] {
  if (v === undefined) return [];
  const items = Array.isArray(v) ? v : [v];
  const out: string[] = [];
  for (const item of items) {
    for (const t of splitTop(item, /[\s,]/)) {
      const tool = t.trim();
      if (tool) out.push(tool);
    }
  }
  return out;
}
