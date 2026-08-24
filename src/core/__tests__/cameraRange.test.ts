/**
 * The range a camera starts at, as a function of how wide it sees.
 *
 * A default rather than a measurement, so what is pinned here is the shape: each nominal width
 * holds its figure across its whole band, the ramps between them fall, and outside the quoted
 * band the curve stops rather than carrying on to nonsense.
 */

import { describe, expect, it } from 'vitest';
import {
  CAMERA_RANGE_NARROW,
  CAMERA_RANGE_WIDE,
  defaultCameraRange,
  DEFAULT_FOV,
} from '../catalog';
import { clampRange, FOV_INPUT_MAX, FOV_MIN } from '../frustum';

describe('the default camera range', () => {
  it('hits the quoted figures at the nominal widths', () => {
    expect(defaultCameraRange(60)).toBe(15);
    expect(defaultCameraRange(120)).toBe(10);
    expect(defaultCameraRange(190)).toBe(5);
  });

  /** A lens is bought as a 60°, not as a 57.2°, so the whole band is that lens. */
  it('holds each figure right across its band', () => {
    for (const hfov of [55, 57.2, 60, 63, 65]) expect(defaultCameraRange(hfov)).toBe(15);
    for (const hfov of [115, 118, 120, 124, 125]) expect(defaultCameraRange(hfov)).toBe(10);
    for (const hfov of [185, 190, 195, 200]) expect(defaultCameraRange(hfov)).toBe(5);
  });

  it('is flat outside the quoted bands', () => {
    expect(defaultCameraRange(54)).toBe(CAMERA_RANGE_NARROW);
    expect(defaultCameraRange(FOV_MIN)).toBe(CAMERA_RANGE_NARROW);
    expect(defaultCameraRange(201)).toBe(CAMERA_RANGE_WIDE);
    expect(defaultCameraRange(FOV_INPUT_MAX)).toBe(CAMERA_RANGE_WIDE);
  });

  it('ramps between the bands', () => {
    expect(defaultCameraRange(90)).toBe(12.5);
    expect(defaultCameraRange(155)).toBe(7.5);
  });

  it('never grows as the field widens, at any width the tool allows', () => {
    let previous = Infinity;
    for (let hfov = 55; hfov <= FOV_INPUT_MAX; hfov += 0.5) {
      const r = defaultCameraRange(hfov);
      expect(r, `${hfov}°`).toBeLessThanOrEqual(previous);
      previous = r;
    }
  });

  it('only ever returns a range the tool will accept', () => {
    for (let hfov = FOV_MIN; hfov <= FOV_INPUT_MAX; hfov += 0.7) {
      const r = defaultCameraRange(hfov);
      expect(r).toBe(clampRange(r));
    }
  });

  it('gives the fresh sensor default a range from its own width', () => {
    expect(defaultCameraRange(DEFAULT_FOV.hfov)).toBe(12.5);
  });
});
