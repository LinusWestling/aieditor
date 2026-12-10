/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import { METHODS } from './methods.ts';

const tables = import.meta.glob<Record<string, object>>(
  ['./methods/*.ts', '!./methods/def.ts', '!./methods/schemas.ts'],
  { eager: true },
);

describe('METHODS', () => {
  const names = Object.values(tables).flatMap((m) => Object.values(m).flatMap((t) => Object.keys(t)));

  it('declares every method in exactly one domain table', () => {
    const duplicates = names.filter((n, i) => names.indexOf(n) !== i);
    expect(duplicates).toEqual([]);
  });

  it('composes all of them', () => {
    expect(Object.keys(METHODS).sort()).toEqual([...names].sort());
    expect(names).toHaveLength(110);
  });
});
