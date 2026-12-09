import { describe, expect, it } from 'vitest';
import { parseSkillFile, toolList } from '../src/modules/skills/frontmatter.ts';

const p = (fm: string) => parseSkillFile(`---\n${fm}\n---\nbody\n`);

describe('skill frontmatter parser', () => {
  it('reads plain and quoted scalars', () => {
    const r = p(`name: pdf-tools\ndescription: "Extract: text, tables"\nother: 'it''s fine'`);
    expect(r.hasFrontmatter).toBe(true);
    expect(r.data.name).toBe('pdf-tools');
    expect(r.data.description).toBe('Extract: text, tables');
    expect(r.data.other).toBe("it's fine");
    expect(r.body).toBe('body\n');
  });

  it('handles escapes, comments and CRLF', () => {
    const r = parseSkillFile('---\r\nname: a # trailing\r\ndescription: "line\\nbreak \\"q\\""\r\n---\r\nx');
    expect(r.data.name).toBe('a');
    expect(r.data.description).toBe('line\nbreak "q"');
  });

  it('folds > blocks and keeps | blocks', () => {
    const r = p(
      `description: >\n  first line\n  second line\n\n  new paragraph\nname: x\nnotes: |\n  a\n  b\nlast: z`,
    );
    expect(r.data.description).toBe('first line second line\nnew paragraph');
    expect(r.data.notes).toBe('a\nb');
    expect(r.data.name).toBe('x');
    expect(r.data.last).toBe('z');
  });

  it('supports >- chomping and multi-line plain scalars', () => {
    const r = p(`description: >-\n  one\n  two\nname: multi\n  line plain`);
    expect(r.data.description).toBe('one two');
    expect(r.data.name).toBe('multi line plain');
  });

  it('reads block and inline lists', () => {
    const r = p(`a:\n  - Bash(git *)\n  - Read\nb: [Read, "Grep", 'Bash(ls)']\nc:\n- x\n- y`);
    expect(r.data.a).toEqual(['Bash(git *)', 'Read']);
    expect(r.data.b).toEqual(['Read', 'Grep', 'Bash(ls)']);
    expect(r.data.c).toEqual(['x', 'y']);
  });

  it('skips nested maps without losing later keys', () => {
    const r = p(`metadata:\n  short-description: hi\n  version: 2\ndescription: after`);
    expect(r.data.metadata).toBe('');
    expect(r.data.description).toBe('after');
  });

  it('reports a missing or unterminated block', () => {
    expect(parseSkillFile('# just text').hasFrontmatter).toBe(false);
    expect(parseSkillFile('---\nname: a\nno end').hasFrontmatter).toBe(false);
    expect(parseSkillFile('').data).toEqual({});
  });
});

describe('allowed-tools', () => {
  it('splits strings on top-level commas and spaces, keeping parentheses together', () => {
    expect(toolList('Bash(git *), Read')).toEqual(['Bash(git *)', 'Read']);
    expect(toolList('Read Grep Bash(git status:*)')).toEqual(['Read', 'Grep', 'Bash(git status:*)']);
  });
  it('accepts lists and nothing', () => {
    expect(toolList(['Read', 'Bash(a, b)'])).toEqual(['Read', 'Bash(a, b)']);
    expect(toolList(undefined)).toEqual([]);
    expect(toolList('')).toEqual([]);
  });
});
