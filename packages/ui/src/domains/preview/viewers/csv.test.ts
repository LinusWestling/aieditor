import { describe, expect, it } from 'vitest';
import { compareCells, parseCsv } from './csv.ts';

describe('csv', () => {
  it('parses quotes, doubled quotes, commas and CRLF', () => {
    expect(parseCsv('a,b\r\n"x, y","say ""hi"""\r\n')).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"'],
    ]);
  });
  it('supports tabs and a missing final newline', () => {
    expect(parseCsv('a\tb\n1\t2', '\t')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });
  it('sorts numbers numerically and text naturally', () => {
    expect(['10', '9', '2'].sort(compareCells)).toEqual(['2', '9', '10']);
    expect(['b2', 'b10', 'a'].sort(compareCells)).toEqual(['a', 'b2', 'b10']);
  });
});
