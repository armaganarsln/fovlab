/**
 * Named places a sensor is mounted, resolved against whatever vehicle is on screen.
 *
 * Typing six numbers to put a camera on the windscreen is work the vehicle's own dimensions can
 * do, and work that has to be redone every time those dimensions change. A mount is that
 * intention written once: "the roof", "the near-side mirror".
 *
 * None of them is a stored coordinate. Each is a *seed* — a point a couple of centimetres off the
 * face it belongs to — handed to `nearestOnBody`, the same solver the drag snap uses. So the
 * answer comes back on the body's actual skin for any model, any dimensions and any shape,
 * including the inset a rounded or cylindrical plan puts on the corners. Change the vehicle from
 * a car to a bus and the same mount resolves somewhere else, because it was never a place so much
 * as a description of one.
 *
 * The heights are fractions of the body rather than metres. A bumper 0.5 m up is a bumper on a
 * car and a sill on a bus.
 */

import { bodyBlocks, bodyMaxTop } from './profile';
import { nearestOnBody } from './snap';
import type { Pose, Vec3, Vehicle } from './types';

export type MountId =
  | 'windshield'
  | 'roof'
  | 'frontBumper'
  | 'rearBumper'
  | 'leftMirror'
  | 'rightMirror';

export interface Mount {
  id: MountId;
  label: string;
}

/** In the order they are offered: front to back, then the two sides. */
export const MOUNTS: readonly Mount[] = [
  { id: 'windshield', label: 'Windshield' },
  { id: 'roof', label: 'Roof top' },
  { id: 'frontBumper', label: 'Front bumper' },
  { id: 'rearBumper', label: 'Rear bumper' },
  { id: 'leftMirror', label: 'Left mirror' },
  { id: 'rightMirror', label: 'Right mirror' },
];

/**
 * Far enough off the face for it to be the nearest thing to the seed, and no further.
 *
 * A metre would be tidier to write and wrong: a seed a metre in front of a car's windscreen is
 * nearer the bonnet it is standing over than the glass it is aimed at, and would snap to the
 * bonnet. Two centimetres cannot be nearer anything but the face it came off.
 */
const STANDOFF = 0.02;

/** Bumper height and mirror height, as fractions of the body's own height. */
const BUMPER = 0.22;
const MIRROR = 0.62;
/** How far below a cabin's roof the windscreen's head is, likewise. */
const SCREEN_DROP = 0.12;

/** The block the roof and the windscreen belong to: the tallest, which is the cabin. */
function cabin(vehicle: Vehicle) {
  const blocks = bodyBlocks(vehicle);
  return blocks.reduce((best, b) => (b.top > best.top ? b : best), blocks[0]);
}

/** Where the seed goes and which way the sensor then faces. Yaw only; a mount never tilts. */
function seedFor(id: MountId, vehicle: Vehicle): { seed: Vec3; yaw: number } {
  const { length, width, height, clearance } = vehicle;
  const nose = length / 2;
  const half = width / 2;
  const top = cabin(vehicle);

  switch (id) {
    case 'roof':
      return {
        seed: [(top.minX + top.maxX) / 2, 0, bodyMaxTop(vehicle) + STANDOFF],
        yaw: 0,
      };
    case 'windshield':
      return {
        seed: [top.maxX + STANDOFF, 0, top.top - SCREEN_DROP * height],
        yaw: 0,
      };
    case 'frontBumper':
      return { seed: [nose + STANDOFF, 0, clearance + BUMPER * height], yaw: 0 };
    case 'rearBumper':
      return { seed: [-nose - STANDOFF, 0, clearance + BUMPER * height], yaw: 180 };
    case 'leftMirror':
    case 'rightMirror': {
      // Just behind the cabin's leading edge, where a door mirror sits. On a one-block body that
      // leading edge is the nose itself, so the pull-back is what keeps it off the corner.
      const side = id === 'leftMirror' ? 1 : -1;
      return {
        seed: [top.maxX - 0.05 * length, side * (half + STANDOFF), clearance + MIRROR * height],
        yaw: side * 90,
      };
    }
  }
}

/** The pose a mount resolves to on this vehicle. Always on the skin, never inside it. */
export function mountPose(id: MountId, vehicle: Vehicle): Pose {
  const { seed, yaw } = seedFor(id, vehicle);
  const hit = nearestOnBody(seed, vehicle);
  return {
    x: hit.position[0],
    y: hit.position[1],
    z: hit.position[2],
    yaw,
    pitch: 0,
    roll: 0,
  };
}
