import type { ReactNode } from 'react';

const KEYWORDS =
  'export|function|const|let|var|return|if|else|for|while|import|from|type|interface|class|new|await|async|null|true|false|undefined|def|self|None|fn|pub|use|struct|impl|enum|switch|case|break|throw|try|catch|extends|static';
const TOKEN = new RegExp(
  `(\\/\\/.*$)|("(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*'|\`(?:[^\`\\\\]|\\\\.)*\`)|\\b(${KEYWORDS})\\b|(\\b\\d+(?:\\.\\d+)?\\b)`,
  'g',
);

/** Tiny syntax colouring for diff lines (the wireframe's `hl()`): comments, strings, keywords, numbers. */
export function highlight(line: string): ReactNode {
  if (line === '') return ' ';
  if (line.length > 600) return line;
  const out: ReactNode[] = [];
  let last = 0;
  TOKEN.lastIndex = 0;
  for (let m = TOKEN.exec(line); m; m = TOKEN.exec(line)) {
    if (m.index > last) out.push(line.slice(last, m.index));
    const cls = m[1] ? 'com' : m[2] ? 'str' : m[3] ? 'kw' : 'num';
    out.push(
      <span key={m.index} className={cls}>
        {m[0]}
      </span>,
    );
    last = m.index + m[0].length;
    if (m[0].length === 0) TOKEN.lastIndex++;
  }
  if (last < line.length) out.push(line.slice(last));
  return out;
}
