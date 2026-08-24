/**
 * Blind spot report: azimuth sectors around the vehicle with no ground coverage close in.
 *
 * This is a report, not a physics simulation. Each sector is probed along its centre ray at
 * a handful of radii, starting where the ray leaves the vehicle footprint.
 */

import { footprintExitRadius } from './footprint';
import { pointInPolygon, polygonArea } from './ground';
import { DEG } from './rotation';
import type { BlindSector, Vec2, Vehicle } from './types';

export const SECTOR_COUNT = 72;
export const SECTOR_DEG = 360 / SECTOR_COUNT; // 5
/** How far past the footprint a sector must be covered to count as covered. */
export const BLIND_RADIUS = 5;
const PROBE_STEP = 0.25;

export interface SectorCoverage {
  index: number;
  /** Azimuth of the sector centre, degrees in [-180, 180). 0 is forward, + is left. */
  centerDeg: number;
  covered: boolean;
  /**
   * How many sensors reach into this sector, not just whether one does.
   *
   * The difference is the whole of a redundancy argument. A layout where every bearing is covered
   * exactly once is fully covered and has no second opinion anywhere: lose one sensor and a
   * sector goes dark. Two is a different proposition from one, and the report could not say so.
   */
  sensorCount: number;
  /** Distance from the origin at which coverage was first found, or null. */
  firstCoveredRadius: number | null;
}

/** How the sectors divide up by how many sensors reach them. The three add up to `SECTOR_COUNT`. */
export interface Redundancy {
  blind: number;
  single: number;
  /** Two or more, which is the only column a safety case can lean on. */
  multiple: number;
}

export interface BlindSpotReport {
  sectors: SectorCoverage[];
  /** Contiguous runs of uncovered azimuth, merged across the +/-180 seam. */
  blind: BlindSector[];
  blindFraction: number;
  redundancy: Redundancy;
}

/** Radius at which a ray from the origin leaves the footprint. Re-exported for the suite. */
export { footprintExitRadius };

export function blindSpotReport(
  polygons: Vec2[][],
  vehicle: Vehicle,
  radius = BLIND_RADIUS,
): BlindSpotReport {
  const sectors: SectorCoverage[] = [];

  for (let i = 0; i < SECTOR_COUNT; i++) {
    const centerDeg = -180 + (i + 0.5) * SECTOR_DEG;
    const cos = Math.cos(centerDeg * DEG);
    const sin = Math.sin(centerDeg * DEG);
    const r0 = footprintExitRadius(cos, sin, vehicle);

    /**
     * Every polygon is followed the whole way out, where the old test stopped at the first hit.
     *
     * A sensor counts for this sector if it reaches the sector anywhere in the band, which is the
     * same rule `covered` always used — only asked of each sensor rather than of all of them at
     * once. `firstCoveredRadius` still means what it meant: the nearest coverage from any of them.
     */
    let firstCoveredRadius: number | null = null;
    let sensorCount = 0;

    for (const poly of polygons) {
      for (let r = r0; r <= r0 + radius + 1e-9; r += PROBE_STEP) {
        const p: Vec2 = [cos * r, sin * r];
        if (!pointInPolygon(p, poly)) continue;
        sensorCount++;
        if (firstCoveredRadius === null || r < firstCoveredRadius) firstCoveredRadius = r;
        break;
      }
    }

    sectors.push({
      index: i,
      centerDeg,
      covered: sensorCount > 0,
      sensorCount,
      firstCoveredRadius,
    });
  }

  return {
    sectors,
    blind: mergeBlindRuns(sectors),
    blindFraction: sectors.filter((s) => !s.covered).length / SECTOR_COUNT,
    redundancy: {
      blind: sectors.filter((s) => s.sensorCount === 0).length,
      single: sectors.filter((s) => s.sensorCount === 1).length,
      multiple: sectors.filter((s) => s.sensorCount > 1).length,
    },
  };
}

function mergeBlindRuns(sectors: SectorCoverage[]): BlindSector[] {
  const runs: BlindSector[] = [];
  let start: number | null = null;

  for (let i = 0; i < sectors.length; i++) {
    if (!sectors[i].covered) {
      if (start === null) start = i;
    } else if (start !== null) {
      runs.push(runFromIndices(start, i - 1));
      start = null;
    }
  }
  if (start !== null) runs.push(runFromIndices(start, sectors.length - 1));

  // A run that touches both ends of the range is one run across the seam.
  if (runs.length > 1) {
    const first = runs[0];
    const last = runs[runs.length - 1];
    if (first.startDeg === -180 && last.endDeg === 180) {
      runs.pop();
      runs.shift();
      runs.push({ startDeg: last.startDeg, endDeg: first.endDeg + 360 });
    }
  }
  return runs;
}

function runFromIndices(from: number, to: number): BlindSector {
  return { startDeg: -180 + from * SECTOR_DEG, endDeg: -180 + (to + 1) * SECTOR_DEG };
}

/* ----------------------------------------------------------------- footprint shares */

/**
 * How much ground the sensors cover between them, and how much each one covers alone.
 *
 * Two numbers, and only the second is interesting. `union` is the ground covered by at least one
 * sensor — which is *not* the sum of the footprints, because footprints overlap and adding them
 * counts the overlap twice. `unique[i]` is the ground covered by sensor `i` and by nothing else:
 * what would go dark if that sensor were removed.
 *
 * Quoting each sensor's own area as a percentage of a total is the version to avoid. With one
 * sensor it says 100% and means nothing; with several the shares do not add to 100 and the reader
 * is left to guess whether the tool double-counted. This pair says what it knows.
 *
 * Sampled on a grid rather than solved, because an exact answer needs polygon booleans and these
 * are figures read to a decimal, not surveyed. One polygon is the exception and is exact: its
 * union is itself.
 */
export interface FootprintShares {
  union: number;
  unique: number[];
  /** The grid the estimate was made on, in metres. Zero when the answer is exact. */
  cellSize: number;
}

/** Roughly how many samples to spend, whatever the layout's size. */
const SHARE_SAMPLES = 160_000;

export function footprintShares(polygons: Vec2[][]): FootprintShares {
  if (polygons.length === 0) return { union: 0, unique: [], cellSize: 0 };
  if (polygons.length === 1) {
    const area = Math.abs(polygonArea(polygons[0]));
    return { union: area, unique: [area], cellSize: 0 };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const poly of polygons) {
    for (const [x, y] of poly) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }

  const width = maxX - minX;
  const height = maxY - minY;
  if (width <= 0 || height <= 0) return { union: 0, unique: polygons.map(() => 0), cellSize: 0 };

  // Square cells, so the estimate does not depend on which way the layout happens to be long.
  const cell = Math.sqrt((width * height) / SHARE_SAMPLES);
  const nx = Math.max(1, Math.ceil(width / cell));
  const ny = Math.max(1, Math.ceil(height / cell));

  const count = new Uint8Array(nx * ny);
  const owner = new Int32Array(nx * ny).fill(-1);
  const crossings: number[] = [];

  /**
   * Filled a row at a time, not tested a cell at a time.
   *
   * Asking `pointInPolygon` per cell walks every edge for every cell, and these polygons carry a
   * hundred and forty of them: twenty sensors over a hundred and sixty thousand cells came to
   * four hundred million edge tests and took three and a half seconds. A scanline crosses the
   * edges once per *row* and fills the spans between the crossings, which is the same answer for
   * a thousandth of the work.
   *
   * The even-odd rule the spans use is the rule `pointInPolygon` already applies, which matters:
   * a footprint with a blind disc under the sensor is one loop spliced through itself, and only
   * that rule leaves the hole empty.
   */
  for (let i = 0; i < polygons.length; i++) {
    const poly = polygons[i];

    let pMinY = Infinity;
    let pMaxY = -Infinity;
    for (const [, y] of poly) {
      if (y < pMinY) pMinY = y;
      if (y > pMaxY) pMaxY = y;
    }

    const fromY = Math.max(0, Math.floor((pMinY - minY) / cell));
    const toY = Math.min(ny - 1, Math.ceil((pMaxY - minY) / cell));

    for (let gy = fromY; gy <= toY; gy++) {
      const y = minY + (gy + 0.5) * cell;

      crossings.length = 0;
      for (let a = 0, b = poly.length - 1; a < poly.length; b = a++) {
        const [ax, ay] = poly[a];
        const [bx, by] = poly[b];
        if (ay > y === by > y) continue;
        crossings.push(ax + ((y - ay) / (by - ay)) * (bx - ax));
      }
      if (crossings.length < 2) continue;
      crossings.sort((p, q) => p - q);

      const row = gy * nx;
      for (let k = 0; k + 1 < crossings.length; k += 2) {
        // The cells whose centres fall inside the span.
        const from = Math.max(0, Math.ceil((crossings[k] - minX) / cell - 0.5));
        const to = Math.min(nx - 1, Math.floor((crossings[k + 1] - minX) / cell - 0.5));
        for (let gx = from; gx <= to; gx++) {
          const c = row + gx;
          // Saturating, because past two the only question is "more than one".
          if (count[c] < 255) count[c]++;
          owner[c] = count[c] === 1 ? i : -1;
        }
      }
    }
  }

  const cellArea = cell * cell;
  const unique = polygons.map(() => 0);
  let covered = 0;
  for (let k = 0; k < count.length; k++) {
    if (count[k] === 0) continue;
    covered++;
    if (owner[k] >= 0) unique[owner[k]] += cellArea;
  }

  return { union: covered * cellArea, unique, cellSize: cell };
}
