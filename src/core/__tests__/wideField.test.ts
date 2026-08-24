/**
 * Fields of 180° and wider.
 *
 * A rectangular cone cannot express one: its half-width is `tan(fov/2)`, and no flat image
 * rectangle subtends a reflex angle. So past 180° the directions are swept by angle instead, and
 * the quoted figure is drawn rather than stood in for. Everything narrower is untouched — the
 * acceptance tests pin the rectilinear model and it is still the one they get.
 */

import { describe, expect, it } from 'vitest';
import { frustum, isWideField, HFOV_MAX, VFOV_MAX, clampSpec } from '../frustum';
import { groundPolygon, pointInPolygon, polygonArea, triangulate } from '../ground';
import type { Frustum, Pose, Vec2, Vec3 } from '../types';

const pose = (p: Partial<Pose> = {}): Pose => ({
  x: 0,
  y: 0,
  z: 0,
  yaw: 0,
  pitch: 0,
  roll: 0,
  ...p,
});

/** Azimuth and elevation of every far-surface vertex, in the sensor frame. */
function sweep(f: Frustum): { azimuth: number; elevation: number } {
  const [ax, ay, az] = f.vertices[0];
  const local = f.vertices.slice(1).map((v): Vec3 => [v[0] - ax, v[1] - ay, v[2] - az]);
  const r = Math.hypot(local[0][0], local[0][1], local[0][2]);
  const deg = 180 / Math.PI;
  const azimuths = local.map((d) => Math.atan2(d[1], d[0]) * deg);
  const elevations = local.map((d) => Math.asin(Math.min(1, Math.max(-1, d[2] / r))) * deg);
  return {
    azimuth: Math.max(...azimuths) - Math.min(...azimuths),
    elevation: Math.max(...elevations) - Math.min(...elevations),
  };
}

describe('wide fields', () => {
  it('splits at 180°, where the rectangular cone stops existing', () => {
    expect(isWideField({ hfov: 179.9, vfov: 60, range: 10 })).toBe(false);
    expect(isWideField({ hfov: 180, vfov: 60, range: 10 })).toBe(true);
    expect(isWideField({ hfov: 90, vfov: 200, range: 10 })).toBe(true);
  });

  it('sweeps exactly the angle stated, not a clamped stand-in', () => {
    for (const [hfov, vfov] of [
      [180, 90],
      [190, 60],
      [220, 40],
      [270, 120],
    ]) {
      const s = sweep(frustum(pose(), { hfov, vfov, range: 1 }));
      expect(s.azimuth).toBeCloseTo(hfov, 6);
      expect(s.elevation).toBeCloseTo(vfov, 6);
    }
  });

  it('keeps every point at the range, as the far surface does at any width', () => {
    const p = pose({ x: 3, y: -2, z: 1.4, yaw: 37, pitch: -18, roll: 12 });
    const f = frustum(p, { hfov: 190, vfov: 70, range: 12 });
    for (const v of f.vertices.slice(1)) {
      expect(Math.hypot(v[0] - p.x, v[1] - p.y, v[2] - p.z)).toBeCloseTo(12, 9);
    }
  });

  it('reaches behind its own apex, which is the whole point of exceeding 180°', () => {
    // 190° horizontal on a bumper: 5° of the field lies behind the mounting point on each side.
    const apexX = 2;
    const f = frustum(pose({ x: apexX, z: 0.6 }), { hfov: 190, vfov: 60, range: 10 });
    const poly = groundPolygon(f)!;
    const backward = apexX - Math.min(...poly.map((q) => q[0]));
    expect(backward).toBeGreaterThan(0);
    // Nothing may pass the range, wrap-around included.
    for (const [x, y] of poly) {
      expect(Math.hypot(x - apexX, y, 0.6)).toBeLessThanOrEqual(10 + 1e-6);
    }
    // A 190° fan reaches nearly the full range straight out to the sides; 179° cannot.
    expect(Math.max(...poly.map((q) => Math.abs(q[1])))).toBeGreaterThan(9);
  });

  it('survives the full sphere without a NaN', () => {
    const f = frustum(pose({ z: 5 }), { hfov: HFOV_MAX, vfov: VFOV_MAX, range: 3 });
    expect(f.vertices.every((v) => v.every(Number.isFinite))).toBe(true);
    for (const v of f.vertices.slice(1)) {
      expect(Math.hypot(v[0], v[1], v[2] - 5)).toBeCloseTo(3, 9);
    }
  });

  it('clamps only where the shape would start repeating itself', () => {
    expect(clampSpec({ hfov: 400, vfov: 200, range: 5 })).toEqual({
      hfov: HFOV_MAX,
      vfov: VFOV_MAX,
      range: 5,
    });
    expect(clampSpec({ hfov: 190, vfov: 60, range: 5 }).hfov).toBe(190);
  });
});

/**
 * The ground section of a wide field, which is where the old builder came apart.
 *
 * It sorted the edge crossings by their angle about their own centroid — sound while the volume
 * was a convex cone, because a convex section is star-shaped and a ray meets it once. Past 180°
 * the volume is not convex, and with the sensor above the ground its section is a *band* between
 * a near curve and the far arc, which a ray meets twice. Two vertices then claim one angle, the
 * sort interleaves them, and the fan comes out as a comb of alternate wedges.
 */
describe('the ground under a wide field', () => {
  const area = (hfov: number, vfov: number, z: number, range: number) =>
    polygonArea(
      groundPolygon(frustum({ x: 0, y: 0, z, yaw: 0, pitch: 0, roll: 0 }, { hfov, vfov, range }))!,
    );

  /**
   * Level, so the section is exactly an annular sector and its area is arithmetic rather than a
   * second opinion: the near edge is where the lowest ray lands, the far one where the range runs
   * out, and the sweep is the field itself.
   */
  const annulus = (hfov: number, vfov: number, z: number, range: number) => {
    const inner = z / Math.tan((vfov / 2) * (Math.PI / 180));
    const outer = Math.sqrt(range * range - z * z);
    return ((hfov / 360) * Math.PI * (outer * outer - inner * inner));
  };

  /**
   * Three parts in a thousand, which is the tessellation and not the algorithm.
   *
   * Both curves are drawn as 3° chords, so each is measured slightly inside the circle it stands
   * for. The comb this replaced was out by seventy percent, so the bound has room to be honest
   * about the facets and still catch the fault.
   */
  const FACET_TOLERANCE = 0.003;

  it('covers the annular sector it should', () => {
    for (const [hfov, vfov, z, range] of [
      [190, 60, 1.5, 12],
      [220, 60, 1.5, 12],
      [270, 60, 1.5, 12],
      [300, 90, 1.2, 20],
      [360, 40, 2.0, 30],
    ]) {
      const measured = area(hfov, vfov, z, range);
      const expected = annulus(hfov, vfov, z, range);
      expect(Math.abs(measured / expected - 1), `${hfov}°×${vfov}° at ${z} m`)
        .toBeLessThan(FACET_TOLERANCE);
    }
  });

  it('grows with the sweep, which the comb did not', () => {
    const at = (hfov: number) => area(hfov, 60, 1.5, 12);
    expect(at(220)).toBeGreaterThan(at(190));
    expect(at(270)).toBeGreaterThan(at(220));
    expect(at(330)).toBeGreaterThan(at(270));
  });
});

/**
 * A field wide enough to close on itself leaves a disc under the sensor that it cannot see: the
 * lowest ray only reaches the ground some way out. That disc is a hole in the footprint, and
 * counting it as covered would overstate the one number this tool exists not to overstate.
 */
describe('the blind disc under a full-turn sensor', () => {
  const lidar = { hfov: 360, vfov: 40, range: 30 };
  const roof = { x: 0, y: 0, z: 2, yaw: 0, pitch: 0, roll: 0 };
  const poly = () => groundPolygon(frustum(roof, lidar))!;

  it('is subtracted from the footprint, not counted into it', () => {
    const inner = roof.z / Math.tan((lidar.vfov / 2) * (Math.PI / 180));
    const outer = Math.sqrt(lidar.range ** 2 - roof.z ** 2);
    expect(polygonArea(poly()) / (Math.PI * (outer ** 2 - inner ** 2))).toBeCloseTo(1, 2);
    // And the whole disc, were it counted, would be a third again as much.
    expect(polygonArea(poly())).toBeLessThan(Math.PI * outer ** 2 * 0.98);
  });

  it('reads as ground the sensor does not cover', () => {
    const p = poly();
    expect(pointInPolygon([0, 0], p), 'directly below the sensor').toBe(false);
    expect(pointInPolygon([15, 0], p), 'out in the annulus').toBe(true);
    expect(pointInPolygon([40, 0], p), 'past the range').toBe(false);
  });
});

/**
 * What gets drawn on the ground, as opposed to what gets measured.
 *
 * The section is one thing and the triangles that fill it are another, and they parted company at
 * exactly the angle this file is about: the fill was a fan from vertex zero, which spans the notch
 * behind a wide field's apex and paints ground the section does not enclose.
 */
describe('the ground fill agrees with the ground section', () => {
  const filled = (poly: Vec2[]) => {
    const tri = triangulate(poly);
    let sum = 0;
    for (let i = 0; i < tri.length; i += 3) {
      sum += polygonArea([poly[tri[i]], poly[tri[i + 1]], poly[tri[i + 2]]]);
    }
    return sum;
  };

  it('paints exactly the section, at every width and either side of 180°', () => {
    for (const [hfov, vfov, z, pitch] of [
      [90, 60, 1.5, 0],
      [179, 60, 1.5, 0],
      [190, 60, 1.5, 0],
      [270, 60, 1.5, 0],
      [270, 60, 1.5, -25],
      [360, 40, 2.0, 0],
    ]) {
      const poly = groundPolygon(
        frustum({ x: 0, y: 0, z, yaw: 0, pitch, roll: 0 }, { hfov, vfov, range: 14 }),
      )!;
      expect(filled(poly) / polygonArea(poly), `${hfov}°×${vfov}° pitch ${pitch}`)
        .toBeCloseTo(1, 6);
    }
  });
});
