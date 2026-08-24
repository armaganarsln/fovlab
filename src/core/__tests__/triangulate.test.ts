/**
 * Ear clipping, which replaced a triangle fan when the ground section stopped being convex.
 *
 * The property that matters is not which triangles come back but that they tile the polygon: the
 * fan's failure was covering ground the polygon does not enclose, and reporting that as coverage.
 */

import { describe, expect, it } from 'vitest';
import { polygonArea, triangulate } from '../ground';
import type { Vec2 } from '../types';

const area = (poly: Vec2[], tri: number[]) => {
  let sum = 0;
  for (let i = 0; i < tri.length; i += 3) {
    sum += polygonArea([poly[tri[i]], poly[tri[i + 1]], poly[tri[i + 2]]]);
  }
  return sum;
};

/** A ring of `n` points on a circle, swept through `sweepDeg`, closed back through the centre. */
function sector(sweepDeg: number, radius: number, n = 48): Vec2[] {
  const pts: Vec2[] = [[0, 0]];
  for (let i = 0; i <= n; i++) {
    const a = ((-sweepDeg / 2 + (sweepDeg * i) / n) * Math.PI) / 180;
    pts.push([radius * Math.cos(a), radius * Math.sin(a)]);
  }
  return pts;
}

describe('triangulate', () => {
  it('tiles a convex polygon exactly', () => {
    const square: Vec2[] = [[0, 0], [4, 0], [4, 4], [0, 4]];
    const tri = triangulate(square);
    expect(tri).toHaveLength(6);
    expect(area(square, tri)).toBeCloseTo(16, 9);
  });

  /** The shape a field past 180° cuts: a sector with a reflex corner at the apex. */
  it('tiles a reflex sector exactly, where a fan would not', () => {
    for (const sweep of [190, 240, 300, 350]) {
      const poly = sector(sweep, 10);
      const tri = triangulate(poly);
      expect(area(poly, tri), `${sweep}°`).toBeCloseTo(polygonArea(poly), 6);
      // Every triangle used, none invented: n - 2 of them for a simple polygon.
      expect(tri.length / 3, `${sweep}°`).toBe(poly.length - 2);
    }
  });

  it('tiles an L, both windings, to the same total', () => {
    const l: Vec2[] = [[0, 0], [6, 0], [6, 2], [2, 2], [2, 6], [0, 6]];
    expect(area(l, triangulate(l))).toBeCloseTo(20, 9);
    const reversed = [...l].reverse();
    expect(area(reversed, triangulate(reversed))).toBeCloseTo(20, 9);
  });

  it('returns nothing rather than nonsense for a degenerate ring', () => {
    expect(triangulate([])).toEqual([]);
    expect(triangulate([[0, 0], [1, 1]])).toEqual([]);
  });
});
