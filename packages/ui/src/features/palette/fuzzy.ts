/** Small fuzzy scorer for the palette: every query char in order, with bonuses for word starts and runs. 0 = no match. */
export function fuzzy(query: string, text: string): number {
  const q = query.toLowerCase().replace(/\s+/g, '');
  const t = text.toLowerCase();
  if (!q) return 1;
  let ti = 0;
  let score = 0;
  let run = 0;
  for (const ch of q) {
    const at = t.indexOf(ch, ti);
    if (at < 0) return 0;
    const wordStart = at === 0 || /[\s:/._-]/.test(t[at - 1] ?? '');
    run = at === ti ? run + 1 : 0;
    score += 1 + (wordStart ? 3 : 0) + run * 2;
    ti = at + 1;
  }
  // Prefer shorter texts when the query matches equally.
  return score + 10 / (t.length + 1);
}
