import { describe, expect, it } from 'vitest';
import { atPoint, type Box, belowAnchor, nearAnchor } from './position.ts';

const box = (left: number, top: number, width: number, height: number): Box => ({
  left,
  top,
  width,
  height,
  right: left + width,
  bottom: top + height,
});
const host = box(100, 50, 1000, 700);

describe('belowAnchor', () => {
  it('sits 6px under the anchor, left-aligned, in host coordinates', () => {
    expect(belowAnchor(box(300, 80, 120, 28), host, 240)).toEqual({ left: 200, top: 64 });
  });
  it('right-aligns to the anchor', () => {
    expect(belowAnchor(box(300, 80, 120, 28), host, 240, 'right')).toEqual({ left: 80, top: 64 });
  });
  it('stays 8px inside the host edges', () => {
    expect(belowAnchor(box(105, 80, 20, 28), host, 240, 'right').left).toBe(8);
    expect(belowAnchor(box(1050, 80, 40, 28), host, 240).left).toBe(752);
  });
});

describe('atPoint', () => {
  it('places the box at the point', () => {
    expect(atPoint(400, 200, host, 240, 100)).toEqual({ left: 300, top: 150 });
  });
  it('keeps the box inside the host', () => {
    expect(atPoint(1090, 740, host, 240, 100)).toEqual({ left: 752, top: 600 });
    expect(atPoint(0, 0, host, 240, 100)).toEqual({ left: 8, top: 8 });
  });
});

describe('nearAnchor', () => {
  const tall = box(0, 0, 1000, 600);
  it('opens below with the room left as its max height when it fits', () => {
    expect(nearAnchor(box(100, 100, 80, 28), tall, 240, 200)).toEqual({
      left: 100,
      top: 134,
      maxHeight: 458,
    });
  });
  it('opens above an anchor near the bottom, capped to the room above', () => {
    expect(nearAnchor(box(100, 520, 80, 28), tall, 240, 300)).toEqual({
      left: 100,
      bottom: 86,
      maxHeight: 506,
    });
  });
  it('stays below, scrolling, when below still has more room than above', () => {
    expect(nearAnchor(box(100, 40, 80, 28), tall, 240, 900)).toMatchObject({ top: 74, maxHeight: 518 });
  });
});
