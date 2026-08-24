/**
 * A vertical field that is not centred on the optical axis.
 *
 * `vfov` says how much; `vfovOffset` says where. Held apart because most fields are symmetric and
 * must keep behaving exactly as they did — the first thing pinned here is that they do, to the
 * last bit, when the offset is absent or zero.
 *
 * What it buys is the shape that could not be drawn before: a dome. A roof lidar that sees from a
 * little below the horizon to straight up is `−4.5° … +90°`, and no symmetric band is that. The
 * nearest symmetric field, 180° wide, also reaches 90° *down* — it draws the sensor seeing
 * through the roof it is bolted to, at twice the true solid angle.
 */

import { describe, expect, it } from 'vitest';
import { specKey } from '../catalog';
import { clampSpec, frustum, maxVfovOffset, vfovBand, VFOV_MAX } from '../frustum';
import { groundPolygon, polygonArea, pointInPolygon } from '../ground';
import { frustumVolume } from '../metrics';
import { DEG } from '../rotation';
import type { FovSpec, Pose, Vec3 } from '../types';

const pose = (p: Partial<Pose> = {}): Pose => ({
  x: 0,
  y: 0,
  z: 1.8,
  yaw: 0,
  pitch: 0,
  roll: 0,
  ...p,
});

/** The elevation of every far-surface vertex, in degrees from the apex. */
function elevations(spec: FovSpec, p = pose()): number[] {
  const f = frustum(p, spec);
  const [ax, ay, az] = f.vertices[0];
  return f.vertices.slice(1).map((v: Vec3) => {
    const d: Vec3 = [v[0] - ax, v[1] - ay, v[2] - az];
    return Math.asin(d[2] / Math.hypot(d[0], d[1], d[2])) / DEG;
  });
}

describe('leaving it alone', () => {
  const SPECS: FovSpec[] = [
    { hfov: 90, vfov: 60, range: 10 },
    { hfov: 120, vfov: 30, range: 25 },
    { hfov: 179, vfov: 170, range: 8 },
    { hfov: 360, vfov: 40, range: 100 },
    { hfov: 190, vfov: 60, range: 12 },
  ];

  it('draws exactly the same vertices with no offset as with a zero one', () => {
    for (const spec of SPECS) {
      const bare = frustum(pose(), spec);
      const zero = frustum(pose(), { ...spec, vfovOffset: 0 });
      expect(zero.vertices, `${spec.hfov}×${spec.vfov}`).toEqual(bare.vertices);
    }
  });

  it('still spans exactly ±vfov/2 when centred', () => {
    for (const spec of SPECS) {
      const el = elevations(spec);
      expect(Math.max(...el)).toBeCloseTo(spec.vfov / 2, 6);
      expect(Math.min(...el)).toBeCloseTo(-spec.vfov / 2, 6);
    }
  });

  it('keeps a symmetric spec free of the field altogether', () => {
    expect(clampSpec({ hfov: 90, vfov: 60, range: 10 })).toEqual({
      hfov: 90,
      vfov: 60,
      range: 10,
    });
    expect(clampSpec({ hfov: 90, vfov: 60, range: 10, vfovOffset: 0 })).not.toHaveProperty(
      'vfovOffset',
    );
  });

  it('measures the same volume as the symmetric formula did', () => {
    for (const spec of SPECS) {
      const omega = spec.hfov >= 180 || spec.vfov >= 180
        ? spec.hfov * DEG * 2 * Math.sin((spec.vfov / 2) * DEG)
        : 4 * Math.asin(Math.sin((spec.hfov / 2) * DEG) * Math.sin((spec.vfov / 2) * DEG));
      expect(frustumVolume(spec)).toBeCloseTo((omega * spec.range ** 3) / 3, 9);
    }
  });
});

/**
 * The geometry is rebuilt when its memo key changes, so a field the key does not notice is a
 * field that changes the numbers and leaves the drawing alone. That is exactly what happened:
 * the keys listed `hfov`, `vfov` and `range` by hand, `vfovOffset` arrived, and setting a dome's
 * centre redrew nothing. The key is now the whole object, and this says so.
 */
describe('the memo key', () => {
  it('notices every field of a spec, offset included', () => {
    const base: FovSpec = { hfov: 360, vfov: 94.5, range: 14 };
    expect(specKey({ ...base, vfovOffset: 42.75 })).not.toBe(specKey(base));
    expect(specKey({ ...base, vfovOffset: 10 })).not.toBe(specKey({ ...base, vfovOffset: 20 }));
    expect(specKey(base)).toBe(specKey({ ...base }));
  });
});

describe('shifting the band', () => {
  it('puts the field where the offset says, at either width model', () => {
    for (const spec of [
      { hfov: 90, vfov: 40, range: 10, vfovOffset: 15 },
      { hfov: 360, vfov: 40, range: 10, vfovOffset: -12 },
      { hfov: 200, vfov: 60, range: 10, vfovOffset: 20 },
    ]) {
      const el = elevations(spec);
      expect(Math.max(...el), `${spec.hfov}×${spec.vfov}`).toBeCloseTo(
        spec.vfovOffset + spec.vfov / 2,
        4,
      );
      expect(Math.min(...el)).toBeCloseTo(spec.vfovOffset - spec.vfov / 2, 4);
    }
  });

  it('refuses to shift a band past a pole', () => {
    expect(maxVfovOffset(40)).toBe(70);
    // A field already reaching both poles cannot be moved off them.
    expect(maxVfovOffset(VFOV_MAX)).toBe(0);
    expect(clampSpec({ hfov: 360, vfov: 40, range: 10, vfovOffset: 200 })).toMatchObject({
      vfovOffset: 70,
    });
    expect(clampSpec({ hfov: 360, vfov: 180, range: 10, vfovOffset: 30 })).not.toHaveProperty(
      'vfovOffset',
    );
  });

  it('states the band it is asked about', () => {
    const { down, up } = vfovBand(94.5, 42.75);
    expect(down / DEG).toBeCloseTo(-4.5, 9);
    expect(up / DEG).toBeCloseTo(90, 9);
  });
});

/**
 * The shape this was added for: a full turn of azimuth, from just under the horizon to straight
 * up. Its ground footprint is an annulus — the skirt below the horizon is the only part that ever
 * reaches the ground — and the disc inside it is ground the sensor cannot see.
 */
describe('a hyper-hemispherical roof lidar', () => {
  const Z = 1.8;
  const RANGE = 40;
  const SKIRT = 4.5;
  const dome: FovSpec = {
    hfov: 360,
    vfov: 90 + SKIRT,
    vfovOffset: (90 - SKIRT) / 2,
    range: RANGE,
  };

  const inner = Z / Math.tan(SKIRT * DEG);
  const outer = Math.sqrt(RANGE ** 2 - Z ** 2);

  it('sees from just below the horizon to straight up', () => {
    const el = elevations(dome, pose({ z: Z }));
    expect(Math.min(...el)).toBeCloseTo(-SKIRT, 4);
    expect(Math.max(...el)).toBeCloseTo(90, 4);
  });

  it('lands on the ground as a ring, with the middle left out', () => {
    const poly = groundPolygon(frustum(pose({ z: Z }), dome))!;
    expect(pointInPolygon([0, 0], poly), 'directly under the sensor').toBe(false);
    expect(pointInPolygon([(inner + outer) / 2, 0], poly), 'out in the ring').toBe(true);
    expect(pointInPolygon([outer + 5, 0], poly), 'past the range').toBe(false);

    const expected = Math.PI * (outer ** 2 - inner ** 2);
    expect(polygonArea(poly) / expected).toBeCloseTo(1, 2);
  });

  it('is half the solid angle of the symmetric field that used to stand in for it', () => {
    const symmetric: FovSpec = { hfov: 360, vfov: 180, range: RANGE };
    // A hemisphere plus the skirt, against the whole sphere.
    expect(frustumVolume(dome)).toBeCloseTo(
      ((2 * Math.PI * (1 + Math.sin(SKIRT * DEG))) * RANGE ** 3) / 3,
      6,
    );
    expect(frustumVolume(dome) / frustumVolume(symmetric)).toBeCloseTo(0.539, 2);
  });
});
