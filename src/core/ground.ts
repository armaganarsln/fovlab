/**
 * Exact intersection of the FOV volume with the ground plane z = 0, and the readouts
 * derived from it.
 *
 * The volume is convex, so the section's vertices are precisely the intersections of its edges
 * with the plane. Nothing is sampled, ray-marched or projected.
 */

import { footprintPolygon, isInsideFootprint } from './footprint';
import { isInsideBodySolid } from './profile';
import type { Frustum, GroundCoverage, Pose, Vec2, Vec3, Vehicle } from './types';

/** Two vertices closer than this collapse into one. */
const DEDUPE_EPS = 1e-6;

/* ------------------------------------------------------------------ 2D primitives */

export function pointInRect(p: Vec2, halfL: number, halfW: number): boolean {
  return Math.abs(p[0]) <= halfL && Math.abs(p[1]) <= halfW;
}

/** Ray casting. Points exactly on an edge may return either answer. */
export function pointInPolygon(p: Vec2, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    const crosses = yi > p[1] !== yj > p[1];
    if (crosses && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function pointToSegmentDistance(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function cross2(ox: number, oy: number, ax: number, ay: number, bx: number, by: number): number {
  return (ax - ox) * (by - oy) - (ay - oy) * (bx - ox);
}

export function segmentsIntersect(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const d1 = cross2(c[0], c[1], d[0], d[1], a[0], a[1]);
  const d2 = cross2(c[0], c[1], d[0], d[1], b[0], b[1]);
  const d3 = cross2(a[0], a[1], b[0], b[1], c[0], c[1]);
  const d4 = cross2(a[0], a[1], b[0], b[1], d[0], d[1]);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  // Collinear touches count as intersections; the distance is zero either way.
  const onSeg = (p: Vec2, q: Vec2, r: Vec2) =>
    Math.abs(cross2(p[0], p[1], q[0], q[1], r[0], r[1])) < 1e-12 &&
    Math.min(p[0], q[0]) - 1e-12 <= r[0] &&
    r[0] <= Math.max(p[0], q[0]) + 1e-12 &&
    Math.min(p[1], q[1]) - 1e-12 <= r[1] &&
    r[1] <= Math.max(p[1], q[1]) + 1e-12;
  return onSeg(c, d, a) || onSeg(c, d, b) || onSeg(a, b, c) || onSeg(a, b, d);
}

/** Closed form. Zero when the segments touch or cross. */
export function segmentToSegmentDistance(a: Vec2, b: Vec2, c: Vec2, d: Vec2): number {
  if (segmentsIntersect(a, b, c, d)) return 0;
  return Math.min(
    pointToSegmentDistance(a, c, d),
    pointToSegmentDistance(b, c, d),
    pointToSegmentDistance(c, a, b),
    pointToSegmentDistance(d, a, b),
  );
}

/* ------------------------------------------------------------------ ground section */

/**
 * The polygon where the frustum meets z = 0, wound counter-clockwise, or null when the
 * frustum does not reach the ground.
 */
/** Where one triangle crosses `z = 0`, as a segment, or null when it does not. */
function triangleCut(a: Vec3, b: Vec3, c: Vec3): [Vec2, Vec2] | null {
  const pts: Vec2[] = [];
  for (const [p, q] of [
    [a, b],
    [b, c],
    [c, a],
  ] as Array<[Vec3, Vec3]>) {
    if (p[2] === q[2]) continue;
    if (p[2] > 0 && q[2] > 0) continue;
    if (p[2] < 0 && q[2] < 0) continue;
    const t = p[2] / (p[2] - q[2]);
    const hit: Vec2 = [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])];
    // A vertex sitting exactly on the plane belongs to two edges and lands twice.
    if (!pts.some((e) => Math.hypot(e[0] - hit[0], e[1] - hit[1]) < DEDUPE_EPS)) pts.push(hit);
  }
  return pts.length === 2 ? [pts[0], pts[1]] : null;
}

/** Points this close are the same point, and are keyed as one when chaining. */
const WELD = 1e-7;
const key = (p: Vec2) => `${Math.round(p[0] / WELD)},${Math.round(p[1] / WELD)}`;

/**
 * The polygon where the frustum meets the ground, wound as it was walked, or null when the
 * frustum does not reach the ground.
 *
 * Built by cutting every *face* and chaining the segments end to end, rather than by cutting
 * every edge and sorting the points around their own centroid.
 *
 * Sorting was correct while the volume was a rectangular cone, because a convex solid cuts a
 * convex section and a convex region is star-shaped about any point inside it: one crossing per
 * ray, so one angle per vertex. Neither holds past 180°. A field that wide is not a convex solid,
 * and with the sensor above the ground its section is a *band* between a near curve and the far
 * arc — a ray from the middle crosses that band twice, so two vertices claim the same angle and
 * the sort interleaves them. The result was a comb: alternate wedges of the fan simply missing,
 * and the reported area a third of the truth.
 *
 * Chaining asks a different question. Each face contributes the segment where it crosses the
 * plane, and those segments already join end to end along the surface — the loop is read off,
 * not deduced. It costs one pass over the triangles and knows nothing about convexity.
 */
export function groundPolygon(f: Frustum): Vec2[] | null {
  const v = f.vertices;
  const segments: Array<[Vec2, Vec2]> = [];
  for (const [i, j, k] of f.triangles) {
    const cut = triangleCut(v[i], v[j], v[k]);
    if (cut) segments.push(cut);
  }
  if (segments.length < 3) return null;

  /** Every segment end that lands on a given point, so a walk can find where to go next. */
  const ends = new Map<string, number[]>();
  segments.forEach((seg, index) => {
    for (const end of seg) {
      const k = key(end);
      const at = ends.get(k);
      if (at) at.push(index);
      else ends.set(k, [index]);
    }
  });

  const used = new Array<boolean>(segments.length).fill(false);
  const loops: Vec2[][] = [];

  for (let seed = 0; seed < segments.length; seed++) {
    if (used[seed]) continue;
    used[seed] = true;
    const loop: Vec2[] = [segments[seed][0], segments[seed][1]];

    // Walk forward until the chain closes or runs out of unused neighbours.
    for (;;) {
      const tail = loop[loop.length - 1];
      const next = (ends.get(key(tail)) ?? []).find((i) => !used[i]);
      if (next === undefined) break;
      used[next] = true;
      const [p, q] = segments[next];
      loop.push(key(p) === key(tail) ? q : p);
    }

    // Drop the repeat of the first point if the walk came back to it.
    if (loop.length > 2 && key(loop[0]) === key(loop[loop.length - 1])) loop.pop();
    if (loop.length < 3) continue;

    loops.push(loop);
  }

  if (loops.length === 0) return null;
  loops.sort((a, b) => polygonArea(b) - polygonArea(a));
  return loops.length === 1 ? loops[0] : withHoles(loops[0], loops.slice(1));
}

/** Twice the signed area. Positive is counter-clockwise. */
function signedArea2(poly: Vec2[]): number {
  let sum = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    sum += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
  }
  return sum;
}

/**
 * Splices holes into the outer loop, so one polygon describes a region with a hole in it.
 *
 * A field wide enough to close on itself leaves an annulus on the ground: the outer edge where
 * the range runs out, and an inner one where the lowest ray finally reaches the floor — the disc
 * under the sensor that it cannot see. Two loops, and the caller is written for one.
 *
 * Returning the outer alone would count that blind disc as covered, which for a roof-mounted
 * 360° lidar is the one number this tool exists not to overstate. So each hole is walked the
 * opposite way round and joined to the outer loop by a cut between their nearest vertices,
 * traced out and back. The shoelace then subtracts it, a point inside the hole tests as outside
 * the polygon, and the fill renders with the hole open.
 */
function withHoles(outer: Vec2[], holes: Vec2[][]): Vec2[] {
  const outward = signedArea2(outer) > 0;
  let result = outer;

  for (const hole of holes) {
    // Opposite winding to the outer, or the shoelace adds the hole instead of taking it away.
    const ring = signedArea2(hole) > 0 === outward ? [...hole].reverse() : hole;

    let bestI = 0;
    let bestJ = 0;
    let bestGap = Infinity;
    for (let i = 0; i < result.length; i++) {
      for (let j = 0; j < ring.length; j++) {
        const gap = Math.hypot(result[i][0] - ring[j][0], result[i][1] - ring[j][1]);
        if (gap < bestGap) {
          bestGap = gap;
          bestI = i;
          bestJ = j;
        }
      }
    }

    // Out along the cut, all the way round the hole, and back down the same cut.
    result = [
      ...result.slice(0, bestI + 1),
      ...ring.slice(bestJ),
      ...ring.slice(0, bestJ + 1),
      ...result.slice(bestI),
    ];
  }

  return result;
}

/**
 * Triangulates a simple polygon by clipping ears, and unlike a fan it does not assume convexity.
 *
 * A fan from vertex zero is correct only while every vertex can see it. The ground section stopped
 * being convex the moment a field could exceed 180°: the notch behind the apex, and the bridge cut
 * into a hole, both leave vertices that vertex zero cannot reach, so the fan spanned them and drew
 * a shape the polygon does not enclose.
 *
 * The containment test runs over reflex vertices alone. These sections are convex but for a handful
 * of them, so what is quadratic in principle costs almost nothing in practice — and this runs on
 * every frame of a drag.
 */
const EAR_EPS = 1e-12;

export function triangulate(poly: Vec2[]): number[] {
  const n = poly.length;
  if (n < 3) return [];

  // Counter-clockwise, so a positive cross product means a convex corner throughout.
  const order = [...poly.keys()];
  if (signedArea2(poly) < 0) order.reverse();

  const cross = (o: Vec2, a: Vec2, b: Vec2) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

  /**
   * Strictly inside, not on the edge.
   *
   * The bridge that joins a hole to its outer ring walks the same cut twice, so a vertex sits
   * exactly on the edges of the ears around it. Counting those as inside blocked every candidate
   * and the clipping gave up with a quarter of the annulus untriangulated.
   */
  const inside = (a: Vec2, b: Vec2, c: Vec2, p: Vec2) =>
    cross(a, b, p) > EAR_EPS && cross(b, c, p) > EAR_EPS && cross(c, a, p) > EAR_EPS;

  const out: number[] = [];
  const live = order;

  // Each pass must remove at least one ear; without that the loop is done, degenerate or not.
  for (let guard = live.length * 2; live.length > 3 && guard > 0; guard--) {
    const reflex = live.filter((_, i) => {
      const a = poly[live[(i + live.length - 1) % live.length]];
      const b = poly[live[i]];
      const c = poly[live[(i + 1) % live.length]];
      return cross(a, b, c) < 0;
    });

    const clip = (i: number) => {
      const ai = live[(i + live.length - 1) % live.length];
      const bi = live[i];
      const ci = live[(i + 1) % live.length];
      out.push(ai, bi, ci);
      live.splice(i, 1);
    };

    let clipped = false;
    for (let i = 0; i < live.length && !clipped; i++) {
      const a = poly[live[(i + live.length - 1) % live.length]];
      const b = poly[live[i]];
      const c = poly[live[(i + 1) % live.length]];
      if (cross(a, b, c) <= 0) continue; // reflex or straight: not an ear
      const [ai, bi, ci] = [
        live[(i + live.length - 1) % live.length],
        live[i],
        live[(i + 1) % live.length],
      ];
      if (reflex.some((r) => r !== ai && r !== bi && r !== ci && inside(a, b, c, poly[r]))) continue;
      clip(i);
      clipped = true;
    }

    /**
     * Nothing convex left to take. Drop a flat corner instead, if there is one.
     *
     * The bridge that joins a hole to its outer ring walks one cut twice, which leaves the ring
     * touching itself: three points in a line, and a triangle of no area. Ear clipping stalls
     * there — it looks for corners that turn, and these do not. Removing one costs nothing, since
     * the triangle it yields has no area, and it unsticks the walk. Without this the annulus under
     * a full-turn sensor came back three quarters filled.
     */
    if (!clipped) {
      for (let i = 0; i < live.length && !clipped; i++) {
        const a = poly[live[(i + live.length - 1) % live.length]];
        const b = poly[live[i]];
        const c = poly[live[(i + 1) % live.length]];
        if (Math.abs(cross(a, b, c)) > EAR_EPS) continue;
        clip(i);
        clipped = true;
      }
    }

    // Still nothing: the ring is degenerate beyond repair, and what is drawn beats nothing drawn.
    if (!clipped) break;
  }

  if (live.length === 3) out.push(live[0], live[1], live[2]);
  return out;
}

/** Shoelace. Always non-negative. */
export function polygonArea(poly: Vec2[]): number {
  let sum = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    sum += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
  }
  return Math.abs(sum) / 2;
}

export function polygonExtents(poly: Vec2[]): { x: [number, number]; y: [number, number] } {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of poly) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { x: [minX, maxX], y: [minY, maxY] };
}

/** The vehicle footprint, counter-clockwise. Four points for a box, an arc per rounded corner. */
export function footprintRect(vehicle: Vehicle): Vec2[] {
  return footprintPolygon(vehicle);
}

/**
 * Shortest distance from the vehicle footprint to the coverage polygon, in closed form.
 * Zero when they overlap at all.
 */
export function blindGap(poly: Vec2[], vehicle: Vehicle): number {
  const rect = footprintPolygon(vehicle);

  for (const p of poly) if (isInsideFootprint(p, vehicle)) return 0;
  for (const r of rect) if (pointInPolygon(r, poly)) return 0;

  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    for (let k = 0, l = rect.length - 1; k < rect.length; l = k++) {
      const d = segmentToSegmentDistance(poly[j], poly[i], rect[l], rect[k]);
      if (d < best) best = d;
      if (best === 0) return 0;
    }
  }
  return best;
}

/** True when the sensor sits inside the vehicle body, which would occlude it. */
export function isInsideBody(pose: Pose, vehicle: Vehicle): boolean {
  // The body's own blocks, not the overall box: a camera above a car's bonnet is in clear air,
  // and one beside a rounded cabin's corner is outside it.
  return isInsideBodySolid([pose.x, pose.y, pose.z], vehicle);
}

/** Everything the sensor editor's readout needs, from one frustum. */
export function groundCoverage(f: Frustum, vehicle: Vehicle): GroundCoverage {
  const polygon = groundPolygon(f);
  if (!polygon) {
    return { polygon: null, area: 0, extentX: null, extentY: null, blindGap: null };
  }
  const extents = polygonExtents(polygon);
  return {
    polygon,
    area: polygonArea(polygon),
    extentX: extents.x,
    extentY: extents.y,
    blindGap: blindGap(polygon, vehicle),
  };
}
