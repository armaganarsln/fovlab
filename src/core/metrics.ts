/**
 * Figures derived from one sensor, beyond the shape of its footprint.
 *
 * Everything here is closed form and pure, and everything here is geometry — none of it says what
 * a sensor will *detect*. The distinction matters most in `groundSampleDistance`, which is the
 * one number in this file an engineer is likely to make a decision on.
 */

import { isWideField, vfovBand } from './frustum';
import { pointToSegmentDistance } from './ground';
import { DEG } from './rotation';
import type { FovSpec, Pose, SensorSpec, Vec2, Vec3 } from './types';

/**
 * Millimetres of ground per pixel, across the image, at `distance` metres.
 *
 * The width the sensor sees at that distance is `2 · d · tan(hfov / 2)`, and it is shared out
 * over the pixels across the image. Quoted the way a datasheet quotes it: at the centre of the
 * frame, perpendicular to the optical axis. Away from the centre a real lens gives less, and a
 * target at an angle to the ground less again — this is the best case, not the working one.
 *
 * `null` rather than a number in the two cases where there is no honest answer. Without a pixel
 * count there is nothing to divide by, and a resolution is sensor data: it is not this tool's to
 * assume. At or past 180° the tangent has no meaning and the volume is swept by angle instead, so
 * there is no image plane to lay pixels across.
 */
export function groundSampleDistance(
  spec: FovSpec & Pick<SensorSpec, 'resolution'>,
  distance: number,
): number | null {
  const pixels = spec.resolution?.h;
  if (!pixels || pixels <= 0 || distance <= 0) return null;
  if (isWideField(spec)) return null;

  const width = 2 * distance * Math.tan((spec.hfov / 2) * DEG);
  return (width / pixels) * 1000;
}

/** Unit vector along the optical axis. The same thing the yaw/pitch/roll fields say. */
export { opticalAxis as boresight } from './frustum';

/**
 * The nearest and farthest covered ground, measured from the point under the sensor.
 *
 * Where the coverage starts and where it runs out, which is what a mounting angle is actually
 * tuned against. The extents beside these answer a different question — they are an axis-aligned
 * box, so for a sensor looking anywhere but straight ahead they describe a rectangle around the
 * footprint rather than the footprint's own reach.
 *
 * Measured to the boundary, so a sensor whose coverage runs under its own mounting point reads
 * zero rather than the distance to the far side.
 */
export function groundReach(
  poly: Vec2[],
  pose: Pose,
): { near: number; far: number; nearPoint: Vec2; farPoint: Vec2 } | null {
  if (poly.length < 3) return null;
  const from: Vec2 = [pose.x, pose.y];

  let near = Infinity;
  let nearPoint: Vec2 = poly[0];
  let far = -Infinity;
  let farPoint: Vec2 = poly[0];

  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const d = pointToSegmentDistance(from, poly[j], poly[i]);
    if (d < near) {
      near = d;
      // Good enough to name the edge: the readout gives a distance, and the point beside it is
      // there to say roughly where, not to be surveyed from.
      nearPoint = poly[i];
    }
    const dv = Math.hypot(poly[i][0] - from[0], poly[i][1] - from[1]);
    if (dv > far) {
      far = dv;
      farPoint = poly[i];
    }
  }

  return { near, far, nearPoint, farPoint };
}

/**
 * The volume of the field, in cubic metres.
 *
 * Solid angle times `r³ / 3`, which is exact for both of the shapes this tool draws because both
 * are bounded by a sphere of the range. Written from the two ends of the vertical band rather
 * than from its width, so a field shifted off the optical axis is measured where it actually is.
 * Swept by angle, the band between two elevations over a sweep of azimuth subtends
 * `Δα · (sin up − sin down)`; as a rectangular pyramid it subtends
 * `2·[asin(sin(h/2)·sin up) − asin(sin(h/2)·sin down)]`. Both collapse to the symmetric forms
 * when the band is centred, which is what they were before.
 *
 * Included because it is asked for, not because it decides anything: it is the volume of a body
 * of air, and no mounting choice is made on it. The area on the ground is the one that is.
 */
export function frustumVolume(spec: FovSpec): number {
  const h = spec.hfov * DEG;
  const { down, up } = vfovBand(spec.vfov, spec.vfovOffset);

  const solidAngle = isWideField(spec)
    ? h * (Math.sin(up) - Math.sin(down))
    : 2 *
      (Math.asin(Math.min(1, Math.sin(h / 2) * Math.sin(up))) -
        Math.asin(Math.max(-1, Math.sin(h / 2) * Math.sin(down))));

  return (solidAngle * spec.range ** 3) / 3;
}

/** A vector as `[1.00, 0.00, 0.07]`, which is how a calibration file wants to be told. */
export function formatVec3(v: Vec3, digits = 2): string {
  return `[${v.map((n) => n.toFixed(digits)).join(', ')}]`;
}
