/**
 * The derived figures: resolution on the ground, reach, volume, and who covers what.
 *
 * Each of these is checked against arithmetic done another way rather than against a number
 * copied out of the implementation — a solid angle against the sphere it is a fraction of, a
 * sampled area against the exact one, a redundancy count against a layout built to have it.
 */

import { describe, expect, it } from 'vitest';
import { blindSpotReport, footprintShares, SECTOR_COUNT } from '../coverage';
import { frustum } from '../frustum';
import { groundPolygon, polygonArea } from '../ground';
import { boresight, frustumVolume, groundReach, groundSampleDistance } from '../metrics';
import { DEG } from '../rotation';
import type { Pose, Vec2, Vehicle } from '../types';

const pose = (p: Partial<Pose> = {}): Pose => ({
  x: 0,
  y: 0,
  z: 1.2,
  yaw: 0,
  pitch: 0,
  roll: 0,
  ...p,
});

const VEHICLE: Vehicle = {
  length: 4.8,
  width: 1.9,
  height: 1.5,
  clearance: 0.2,
  wheelbase: 2.8,
  wheelRadius: 0.34,
  shape: 'box',
  model: 'car',
  cornerRadius: 0,
};

describe('ground sample distance', () => {
  /** A 90° lens at 10 m spans 20 m across; over 1000 px that is 20 mm each. */
  it('shares the width it sees out over the pixels across it', () => {
    const spec = { hfov: 90, vfov: 60, range: 30, resolution: { h: 1000, v: 500 } };
    expect(groundSampleDistance(spec, 10)!).toBeCloseTo(20, 6);
    expect(groundSampleDistance(spec, 30)!).toBeCloseTo(60, 6);
  });

  it('is linear in distance and inverse in pixel count', () => {
    const base = { hfov: 60, vfov: 40, range: 50, resolution: { h: 1920, v: 1080 } };
    const at10 = groundSampleDistance(base, 10)!;
    expect(groundSampleDistance(base, 20)!).toBeCloseTo(at10 * 2, 9);
    expect(groundSampleDistance({ ...base, resolution: { h: 3840, v: 2160 } }, 10)!)
      .toBeCloseTo(at10 / 2, 9);
  });

  it('declines to answer where there is no honest answer', () => {
    const spec = { hfov: 90, vfov: 60, range: 30 };
    // No pixel count: a resolution is sensor data, not something to assume.
    expect(groundSampleDistance(spec, 10)).toBeNull();
    // Past 180° there is no image plane to lay pixels across.
    expect(groundSampleDistance({ ...spec, hfov: 200, resolution: { h: 1000, v: 500 } }, 10))
      .toBeNull();
    expect(groundSampleDistance({ ...spec, resolution: { h: 1000, v: 500 } }, 0)).toBeNull();
  });
});

describe('the boresight', () => {
  it('is a unit vector, and points where the angles say', () => {
    const d = boresight(pose({ yaw: 90 }));
    expect(Math.hypot(...d)).toBeCloseTo(1, 12);
    expect(d[0]).toBeCloseTo(0, 12);
    expect(d[1]).toBeCloseTo(1, 12); // +Y is left, and yaw is positive to the left
  });

  it('tips downwards for a negative pitch, which is how a bumper camera is aimed', () => {
    expect(boresight(pose({ pitch: -30 }))[2]).toBeCloseTo(-0.5, 12);
  });
});

describe('the volume of the field', () => {
  const sphere = (r: number) => (4 / 3) * Math.PI * r ** 3;

  it('is the whole sphere when the field is', () => {
    expect(frustumVolume({ hfov: 360, vfov: 180, range: 3 })).toBeCloseTo(sphere(3), 9);
  });

  it('is half of it for a full turn through half the elevation', () => {
    // 360° by 60°: the band between ±30° of elevation, which is sin(30°) = half the sphere.
    expect(frustumVolume({ hfov: 360, vfov: 60, range: 2 })).toBeCloseTo(sphere(2) / 2, 9);
  });

  it('follows the cube of the range', () => {
    const a = frustumVolume({ hfov: 90, vfov: 60, range: 1 });
    expect(frustumVolume({ hfov: 90, vfov: 60, range: 3 })).toBeCloseTo(a * 27, 9);
  });

  it('agrees with the solid angle a rectangular pyramid subtends', () => {
    const h = 90 * DEG;
    const v = 60 * DEG;
    const omega = 4 * Math.asin(Math.sin(h / 2) * Math.sin(v / 2));
    expect(frustumVolume({ hfov: 90, vfov: 60, range: 5 })).toBeCloseTo((omega * 125) / 3, 9);
  });
});

describe('how far the covered ground reaches', () => {
  it('measures from under the sensor to the near and far edges', () => {
    const p = pose({ x: 2, z: 1.5, pitch: -20 });
    const poly = groundPolygon(frustum(p, { hfov: 60, vfov: 30, range: 25 }))!;
    const reach = groundReach(poly, p)!;

    expect(reach.near).toBeLessThan(reach.far);
    // Nothing on the ground is further than the range, and the near edge is where the lowest ray
    // lands: 1.5 m up at 35° below the axis is 1.5 / tan(35°) away.
    expect(reach.far).toBeLessThanOrEqual(25 + 1e-6);
    expect(reach.near).toBeCloseTo(1.5 / Math.tan(35 * DEG), 1);
  });

  it('reads zero when the coverage runs under the sensor itself', () => {
    const p = pose({ z: 2 });
    const poly = groundPolygon(frustum(p, { hfov: 360, vfov: 180, range: 20 }))!;
    expect(groundReach(poly, p)!.near).toBeCloseTo(0, 6);
  });
});

describe('sectors counted by how many sensors reach them', () => {
  const polyFor = (p: Pose, hfov: number) =>
    groundPolygon(frustum(p, { hfov, vfov: 40, range: 15 }))!;

  it('adds up to every sector, however the layout falls', () => {
    const polys = [
      polyFor(pose({ x: 2.4, z: 0.8, pitch: -12 }), 120),
      polyFor(pose({ x: -2.4, yaw: 180, z: 0.8, pitch: -12 }), 120),
    ];
    const { redundancy } = blindSpotReport(polys, VEHICLE);
    expect(redundancy.blind + redundancy.single + redundancy.multiple).toBe(SECTOR_COUNT);
  });

  it('tells one sensor from two pointing the same way', () => {
    const one = polyFor(pose({ x: 2.4, z: 0.8, pitch: -12 }), 120);
    const alone = blindSpotReport([one], VEHICLE);
    const doubled = blindSpotReport([one, one], VEHICLE);

    // The same ground either way, so the same sectors are dark and the same are lit.
    expect(doubled.blindFraction).toBe(alone.blindFraction);
    expect(doubled.redundancy.blind).toBe(alone.redundancy.blind);
    // But now every lit one has a second opinion, which the old report could not say.
    expect(alone.redundancy.multiple).toBe(0);
    expect(doubled.redundancy.single).toBe(0);
    expect(doubled.redundancy.multiple).toBe(alone.redundancy.single);
  });

  it('leaves `covered` meaning exactly what it meant', () => {
    const polys = [polyFor(pose({ x: 2.4, z: 0.8, pitch: -12 }), 190)];
    const report = blindSpotReport(polys, VEHICLE);
    for (const s of report.sectors) expect(s.covered).toBe(s.sensorCount > 0);
  });
});

describe('footprint shares', () => {
  const square = (cx: number, cy: number, half: number): Vec2[] => [
    [cx - half, cy - half],
    [cx + half, cy - half],
    [cx + half, cy + half],
    [cx - half, cy + half],
  ];

  it('is exact for a single footprint, which is its own union', () => {
    const poly = square(0, 0, 3);
    const shares = footprintShares([poly]);
    expect(shares.union).toBeCloseTo(polygonArea(poly), 9);
    expect(shares.cellSize).toBe(0);
  });

  it('counts overlapping ground once, not twice', () => {
    // Two 10x10 squares sharing a 10x5 strip: 150 m² between them, not 200.
    const shares = footprintShares([square(0, 0, 5), square(5, 0, 5)]);
    expect(shares.union / 150).toBeCloseTo(1, 2);
    // What each covers alone is the half nobody else does: 50 m² each.
    expect(shares.unique[0] / 50).toBeCloseTo(1, 1);
    expect(shares.unique[1] / 50).toBeCloseTo(1, 1);
  });

  it('gives a sensor nothing of its own when another covers all of it', () => {
    const shares = footprintShares([square(0, 0, 5), square(0, 0, 2)]);
    expect(shares.union / 100).toBeCloseTo(1, 2);
    expect(shares.unique[1]).toBeCloseTo(0, 6);
    expect(shares.unique[0] / (100 - 16)).toBeCloseTo(1, 1);
  });

  it('never claims more between them than the footprints add up to', () => {
    const polys = [square(0, 0, 4), square(3, 1, 4), square(-2, -3, 4)];
    const shares = footprintShares(polys);
    const sum = polys.reduce((t, p) => t + polygonArea(p), 0);
    expect(shares.union).toBeLessThanOrEqual(sum + 1e-6);
    for (let i = 0; i < polys.length; i++) {
      expect(shares.unique[i]).toBeLessThanOrEqual(polygonArea(polys[i]) + 1e-6);
    }
  });
});
