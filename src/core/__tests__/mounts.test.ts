/**
 * A mount is a description of a place, not a place. These pin that it resolves to the right one
 * on every body the tool can draw.
 */

import { describe, expect, it } from 'vitest';
import { MOUNTS, mountPose, type MountId } from '../mounts';
import { bodyMaxTop, isInsideBodySolid } from '../profile';
import type { Vehicle, VehicleModel, VehicleShape } from '../types';

const MODELS: VehicleModel[] = ['car', 'van', 'bus'];
const SHAPES: VehicleShape[] = ['box', 'rounded', 'cylinder'];

/** A hatchback, a long-wheelbase van and a coach, so nothing depends on one set of numbers. */
const SIZES: ReadonlyArray<Pick<Vehicle, 'length' | 'width' | 'height' | 'clearance'>> = [
  { length: 3.6, width: 1.6, height: 1.45, clearance: 0.14 },
  { length: 5.4, width: 2.0, height: 2.2, clearance: 0.22 },
  { length: 12, width: 2.55, height: 3.2, clearance: 0.35 },
];

function* everyVehicle(): Generator<Vehicle> {
  for (const model of MODELS) {
    for (const shape of SHAPES) {
      for (const size of SIZES) {
        yield {
          ...size,
          wheelbase: size.length * 0.6,
          wheelRadius: size.height * 0.22,
          shape,
          model,
          cornerRadius: shape === 'box' ? 0 : Math.min(size.width, size.length) * 0.2,
        };
      }
    }
  }
}

const describeVehicle = (v: Vehicle) => `${v.model}/${v.shape} ${v.length}x${v.width}x${v.height}`;

describe('mounting points', () => {
  it('offers each one exactly once', () => {
    const ids = MOUNTS.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(6);
  });

  /**
   * The one that matters. A mount that lands inside the body is a sensor the body occludes, and
   * the tool would be putting it there itself — the exact placement its own warning exists to
   * catch.
   */
  it('never lands inside the body, on any model, shape or size', () => {
    for (const v of everyVehicle()) {
      for (const { id } of MOUNTS) {
        const p = mountPose(id, v);
        expect(isInsideBodySolid([p.x, p.y, p.z], v), `${id} on ${describeVehicle(v)}`).toBe(false);
      }
    }
  });

  it('stays within the vehicle it is mounted on', () => {
    for (const v of everyVehicle()) {
      for (const { id } of MOUNTS) {
        const p = mountPose(id, v);
        const where = `${id} on ${describeVehicle(v)}`;
        expect(Math.abs(p.x), where).toBeLessThanOrEqual(v.length / 2 + 1e-9);
        expect(Math.abs(p.y), where).toBeLessThanOrEqual(v.width / 2 + 1e-9);
        expect(p.z, where).toBeGreaterThanOrEqual(v.clearance - 1e-9);
        expect(p.z, where).toBeLessThanOrEqual(bodyMaxTop(v) + 1e-9);
      }
    }
  });

  it('puts each one on the face it is named after', () => {
    for (const v of everyVehicle()) {
      const at = (id: MountId) => mountPose(id, v);
      const where = describeVehicle(v);

      // The roof is the roof, whatever the body is shaped like under it.
      expect(at('roof').z, `roof on ${where}`).toBeCloseTo(bodyMaxTop(v), 9);

      // Bumpers at each end, and below halfway up.
      expect(at('frontBumper').x, where).toBeGreaterThan(0);
      expect(at('rearBumper').x, where).toBeLessThan(0);
      for (const id of ['frontBumper', 'rearBumper'] as const) {
        expect(at(id).z, `${id} on ${where}`).toBeLessThan(v.clearance + v.height / 2);
      }

      // Mirrors on their own side, and on the flank rather than an end.
      expect(at('leftMirror').y, where).toBeGreaterThan(0);
      expect(at('rightMirror').y, where).toBeLessThan(0);

      // The windscreen is above the bumper below it and below the roof above it.
      expect(at('windshield').z, where).toBeGreaterThan(at('frontBumper').z);
      expect(at('windshield').z, where).toBeLessThan(bodyMaxTop(v));
    }
  });

  it('faces the way the mount implies', () => {
    for (const v of everyVehicle()) {
      expect(mountPose('frontBumper', v).yaw).toBe(0);
      expect(mountPose('windshield', v).yaw).toBe(0);
      expect(mountPose('roof', v).yaw).toBe(0);
      expect(mountPose('rearBumper', v).yaw).toBe(180);
      expect(mountPose('leftMirror', v).yaw).toBe(90);
      expect(mountPose('rightMirror', v).yaw).toBe(-90);
      for (const { id } of MOUNTS) {
        expect(mountPose(id, v).pitch).toBe(0);
        expect(mountPose(id, v).roll).toBe(0);
      }
    }
  });

  it('follows the vehicle rather than remembering a coordinate', () => {
    const small: Vehicle = {
      length: 4,
      width: 1.8,
      height: 1.5,
      clearance: 0.2,
      wheelbase: 2.4,
      wheelRadius: 0.32,
      shape: 'box',
      model: 'car',
      cornerRadius: 0,
    };
    const long: Vehicle = { ...small, length: 8 };
    const tall: Vehicle = { ...small, height: 3 };

    expect(mountPose('frontBumper', long).x).toBeGreaterThan(mountPose('frontBumper', small).x);
    expect(mountPose('roof', tall).z).toBeGreaterThan(mountPose('roof', small).z);
    // And a change of model moves it, since the cabin it sits on is somewhere else.
    const asBus: Vehicle = { ...small, model: 'bus' };
    expect(mountPose('roof', asBus).x).not.toBeCloseTo(mountPose('roof', small).x, 6);
  });
});
