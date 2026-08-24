import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { SensorInstance, Vec3, Vehicle } from '../../core/types';
import {
  FIT_MARGIN,
  ORTHO_DEFS,
  fitIso,
  fitOrtho,
  isoCameraPosition,
  isoCameraQuaternion,
  orthoPaneDeltaToWorld,
  panForPoint,
  orthoWorldToPane,
  projectToIsoPane,
  MIN_CONTEXT,
  sceneBounds,
  vehicleCentre,
} from '../views';

const vehicle: Vehicle = {
  length: 4.8,
  width: 1.9,
  height: 1.5,
  clearance: 0.2,
  wheelbase: 2.8,
  wheelRadius: 0.34,
  shape: 'box',
  model: 'bus',
  cornerRadius: 0,
};

describe('orthographic pane bases', () => {
  it('is right-handed for every pane, so nothing renders mirrored', () => {
    for (const [name, def] of Object.entries(ORTHO_DEFS)) {
      const cross = new THREE.Vector3().crossVectors(def.up, def.normal);
      expect(cross.distanceTo(def.right)).toBeLessThan(1e-9);
      expect(def.right.length()).toBeCloseTo(1, 9);
      expect(name).toBeTruthy();
    }
  });

  it('puts the nose up the screen and the vehicle right on the right, in TOP', () => {
    // Screen-right is -Y, so a point on the vehicle's right (-Y) lands right of centre.
    expect(ORTHO_DEFS.TOP.up.toArray()).toEqual([1, 0, 0]);
    expect(ORTHO_DEFS.TOP.right.toArray()).toEqual([0, -1, 0]);
  });

  it('puts the vehicle left on the right, in FRONT', () => {
    expect(ORTHO_DEFS.FRONT.right.toArray()).toEqual([0, 1, 0]);
    expect(ORTHO_DEFS.FRONT.up.toArray()).toEqual([0, 0, 1]);
  });

  it('points the nose screen-left, in LEFT', () => {
    expect(ORTHO_DEFS.LEFT.right.toArray()).toEqual([-1, 0, 0]);
    expect(ORTHO_DEFS.LEFT.up.toArray()).toEqual([0, 0, 1]);
  });

  it('orients the camera so its local axes match the pane basis', () => {
    for (const def of Object.values(ORTHO_DEFS)) {
      const m = new THREE.Matrix4().makeRotationFromQuaternion(def.quaternion);
      const x = new THREE.Vector3().setFromMatrixColumn(m, 0);
      const y = new THREE.Vector3().setFromMatrixColumn(m, 1);
      expect(x.distanceTo(def.right)).toBeLessThan(1e-9);
      expect(y.distanceTo(def.up)).toBeLessThan(1e-9);
    }
  });
});

describe('fitOrtho', () => {
  const box: Vec3[] = [
    [-5, -2, 0],
    [5, 2, 0],
  ];

  it('centres the bounding box in the pane', () => {
    const fit = fitOrtho(ORTHO_DEFS.TOP, box, 600, 400)!;
    expect(fit.pan[0]).toBeCloseTo(0, 9); // along -Y
    expect(fit.pan[1]).toBeCloseTo(0, 9); // along +X
  });

  it('keeps an off-centre box fully inside the pane', () => {
    const shifted: Vec3[] = [
      [10, 4, 0],
      [30, 8, 0],
    ];
    const fit = fitOrtho(ORTHO_DEFS.TOP, shifted, 600, 400)!;
    for (const p of shifted) {
      const u = -p[1] - fit.pan[0];
      const v = p[0] - fit.pan[1];
      expect(Math.abs(u * fit.zoom)).toBeLessThanOrEqual(300);
      expect(Math.abs(v * fit.zoom)).toBeLessThanOrEqual(200);
    }
  });

  it('is limited by whichever axis is tighter', () => {
    // TOP: screen-up is +X (span 20 m over 400 px), screen-right is -Y (span 8 m over 600 px).
    const tall: Vec3[] = [
      [-10, -4, 0],
      [10, 4, 0],
    ];
    const fit = fitOrtho(ORTHO_DEFS.TOP, tall, 600, 400)!;
    expect(fit.zoom).toBeCloseTo(400 / (20 * FIT_MARGIN), 6);
  });

  it('returns null when there is nothing to frame', () => {
    expect(fitOrtho(ORTHO_DEFS.TOP, [], 600, 400)).toBeNull();
    expect(fitOrtho(ORTHO_DEFS.TOP, box, 0, 400)).toBeNull();
  });
});

describe('fitIso', () => {
  const view = { azimuth: 35, elevation: 24, distance: 14, target: [0, 0, 0] as Vec3 };
  const W = 620;
  const H = 382;

  function corners(min: Vec3, max: Vec3): Vec3[] {
    const out: Vec3[] = [];
    for (const x of [min[0], max[0]])
      for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) out.push([x, y, z]);
    return out;
  }

  const wideFlat = corners([-3, -14, 0], [16, 14, 2.4]);

  it('keeps every point inside the pane', () => {
    const fit = fitIso(view, wideFlat, W, H)!;
    for (const p of wideFlat) {
      const q = projectToIsoPane(p, fit, W, H);
      expect(q).not.toBeNull();
      expect(q!.x).toBeGreaterThanOrEqual(-0.5);
      expect(q!.x).toBeLessThanOrEqual(W + 0.5);
      expect(q!.y).toBeGreaterThanOrEqual(-0.5);
      expect(q!.y).toBeLessThanOrEqual(H + 0.5);
    }
  });

  it('fills the pane rather than framing a bounding sphere', () => {
    /**
     * The sphere fit this replaced left this layout covering 43% of the pane. It cannot reach
     * 100%: the distance is set by whichever point is hardest to hold, and points nearer the
     * camera than that one project shorter, so a little is always given away to perspective.
     */
    const fit = fitIso(view, wideFlat, W, H)!;
    const ps = wideFlat.map((p) => projectToIsoPane(p, fit, W, H)!);
    const spanX = Math.max(...ps.map((q) => q.x)) - Math.min(...ps.map((q) => q.x));
    const spanY = Math.max(...ps.map((q) => q.y)) - Math.min(...ps.map((q) => q.y));
    expect(Math.max(spanX / W, spanY / H)).toBeGreaterThan(0.8);
  });

  it('pins the target when given one, so the vehicle sits dead centre', () => {
    const centre: Vec3 = [0, 0, 0.95];
    const fit = fitIso(view, wideFlat, W, H, FIT_MARGIN, centre)!;
    expect(fit.target).toEqual(centre);
    const p = projectToIsoPane(centre, fit, W, H)!;
    expect(p.x).toBeCloseTo(W / 2, 4);
    expect(p.y).toBeCloseTo(H / 2, 4);
    for (const q of wideFlat) {
      const s = projectToIsoPane(q, fit, W, H)!;
      expect(s.x).toBeGreaterThanOrEqual(-0.5);
      expect(s.x).toBeLessThanOrEqual(W + 0.5);
      expect(s.y).toBeGreaterThanOrEqual(-0.5);
      expect(s.y).toBeLessThanOrEqual(H + 0.5);
    }
  });

  it('centres what it framed', () => {
    // Exact at the target's own depth; a pixel or two out once the rest of the box is projected.
    const fit = fitIso(view, wideFlat, W, H)!;
    const ps = wideFlat.map((p) => projectToIsoPane(p, fit, W, H)!);
    const midX = (Math.max(...ps.map((q) => q.x)) + Math.min(...ps.map((q) => q.x))) / 2;
    const midY = (Math.max(...ps.map((q) => q.y)) + Math.min(...ps.map((q) => q.y))) / 2;
    expect(Math.abs(midX - W / 2)).toBeLessThan(W * 0.01);
    expect(Math.abs(midY - H / 2)).toBeLessThan(H * 0.01);
  });

  it('leaves the orbit angles alone — a fit is a framing, not a camera move', () => {
    const fit = fitIso(view, wideFlat, W, H)!;
    expect(fit.azimuth).toBe(view.azimuth);
    expect(fit.elevation).toBe(view.elevation);
  });

  it('pulls back further for a bigger layout', () => {
    const small = fitIso(view, corners([-2, -2, 0], [2, 2, 1]), W, H)!;
    const large = fitIso(view, corners([-20, -20, 0], [20, 20, 10]), W, H)!;
    expect(large.distance).toBeGreaterThan(small.distance);
  });

  it('returns null when there is nothing to frame', () => {
    expect(fitIso(view, [], W, H)).toBeNull();
    expect(fitIso(view, wideFlat, 0, H)).toBeNull();
  });
});

describe('fitOrtho centred on the vehicle', () => {
  // Coverage all forward, so the body sits at one end of the content.
  const forward: Vec3[] = [
    [-2.4, -0.95, 0],
    [-2.4, 0.95, 1.7],
    [2.4, -0.95, 0],
    [2.4, 0.95, 1.7],
    [16, -8, 0],
    [16, 8, 0],
  ];
  const centre: Vec3 = [0, 0, 0.95];
  const W = 620;
  const H = 382;

  it('puts the body dead centre in every pane', () => {
    for (const def of Object.values(ORTHO_DEFS)) {
      const fit = fitOrtho(def, forward, W, H, FIT_MARGIN, centre)!;
      const p = orthoWorldToPane(centre, def, fit, W, H);
      expect(p.x).toBeCloseTo(W / 2, 6);
      expect(p.y).toBeCloseTo(H / 2, 6);
    }
  });

  it('still clips nothing', () => {
    for (const def of Object.values(ORTHO_DEFS)) {
      const fit = fitOrtho(def, forward, W, H, FIT_MARGIN, centre)!;
      for (const q of forward) {
        const p = orthoWorldToPane(q, def, fit, W, H);
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.x).toBeLessThanOrEqual(W);
        expect(p.y).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeLessThanOrEqual(H);
      }
    }
  });

  it('shows the same number of metres either side of the body', () => {
    const fit = fitOrtho(ORTHO_DEFS.LEFT, forward, W, H, FIT_MARGIN, centre)!;
    const left = orthoWorldToPane(centre, ORTHO_DEFS.LEFT, fit, W, H).x;
    expect(left).toBeCloseTo(W / 2, 6);
    // Symmetry is the point: a metre forward and a metre back cost the same pixels.
    const ahead = orthoWorldToPane([1, 0, 0.95], ORTHO_DEFS.LEFT, fit, W, H).x;
    const behind = orthoWorldToPane([-1, 0, 0.95], ORTHO_DEFS.LEFT, fit, W, H).x;
    expect(ahead - left).toBeCloseTo(left - behind, 6);
  });

  it('gives up some size for the symmetry when content is lopsided', () => {
    const plain = fitOrtho(ORTHO_DEFS.LEFT, forward, W, H)!;
    const centred = fitOrtho(ORTHO_DEFS.LEFT, forward, W, H, FIT_MARGIN, centre)!;
    expect(centred.zoom).toBeLessThan(plain.zoom);
  });

  it('costs nothing when the content is already symmetric', () => {
    const symmetric: Vec3[] = [
      [-10, -10, 0],
      [10, 10, 2],
    ];
    const plain = fitOrtho(ORTHO_DEFS.TOP, symmetric, W, H)!;
    const centred = fitOrtho(ORTHO_DEFS.TOP, symmetric, W, H, FIT_MARGIN, [0, 0, 1])!;
    expect(centred.zoom).toBeCloseTo(plain.zoom, 6);
  });

  it('a tighter margin fills more of the pane', () => {
    const loose = fitOrtho(ORTHO_DEFS.FRONT, forward, W, H, 1.2, centre)!;
    const tight = fitOrtho(ORTHO_DEFS.FRONT, forward, W, H, 1.0, centre)!;
    expect(tight.zoom).toBeGreaterThan(loose.zoom);
  });

  it('leaves a gap on the longest reach, which is the only side that can touch', () => {
    const fit = fitOrtho(ORTHO_DEFS.LEFT, forward, W, H, FIT_MARGIN, centre)!;
    const ps = forward.map((p) => orthoWorldToPane(p, ORTHO_DEFS.LEFT, fit, W, H));
    expect(Math.min(...ps.map((q) => q.x))).toBeGreaterThan(0);
    expect(Math.max(...ps.map((q) => q.x))).toBeLessThan(W);
  });
});

describe('iso camera', () => {
  it('sits at the requested distance from the target', () => {
    const view = { azimuth: 35, elevation: 24, distance: 14, target: [1, 2, 3] as Vec3 };
    const p = isoCameraPosition(view);
    expect(p.distanceTo(new THREE.Vector3(1, 2, 3))).toBeCloseTo(14, 9);
    expect(p.z).toBeGreaterThan(3); // positive elevation looks down at the target
  });

  it('keeps world +Z on the upper half of the screen', () => {
    const view = { azimuth: 35, elevation: 24, distance: 14, target: [0, 0, 0] as Vec3 };
    const q = isoCameraQuaternion(isoCameraPosition(view), view.target);
    const camUp = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    expect(camUp.z).toBeGreaterThan(0);
  });
});

describe('projection', () => {
  const view = { zoom: 40, pan: [0, 0] as [number, number] };

  it('puts a point at the pan centre in the middle of the pane', () => {
    const p = orthoWorldToPane([0, 0, 0], ORTHO_DEFS.TOP, view, 600, 400);
    expect(p).toEqual({ x: 300, y: 200 });
  });

  it('puts the nose above centre and the vehicle right to the right, in TOP', () => {
    const nose = orthoWorldToPane([2.4, 0, 0], ORTHO_DEFS.TOP, view, 600, 400);
    expect(nose.y).toBeLessThan(200);
    expect(nose.x).toBe(300);

    const right = orthoWorldToPane([0, -1, 0], ORTHO_DEFS.TOP, view, 600, 400);
    expect(right.x).toBeGreaterThan(300);
  });

  it('follows the pan', () => {
    const panned = { zoom: 40, pan: [3, -2] as [number, number] };
    const p = orthoWorldToPane([-2, -3, 0], ORTHO_DEFS.TOP, panned, 600, 400);
    // world (-2,-3) is u = -y = 3, v = x = -2 — exactly the pan centre.
    expect(p).toEqual({ x: 300, y: 200 });
  });

  it('inverts exactly through orthoPaneDeltaToWorld', () => {
    for (const def of Object.values(ORTHO_DEFS)) {
      const before = orthoWorldToPane([1, 2, 3], def, view, 600, 400);
      const delta = orthoPaneDeltaToWorld(37, -21, def, view.zoom);
      const after = orthoWorldToPane(
        [1 + delta[0], 2 + delta[1], 3 + delta[2]],
        def,
        view,
        600,
        400,
      );
      expect(after.x - before.x).toBeCloseTo(37, 9);
      expect(after.y - before.y).toBeCloseTo(-21, 9);
    }
  });

  it('projects the orbit target to the centre of the ISO pane', () => {
    const iso = { azimuth: 35, elevation: 24, distance: 14, target: [1, 2, 0.5] as Vec3 };
    const p = projectToIsoPane(iso.target, iso, 600, 400)!;
    expect(p.x).toBeCloseTo(300, 6);
    expect(p.y).toBeCloseTo(200, 6);
  });

  it('rejects a point behind the ISO camera', () => {
    const iso = { azimuth: 0, elevation: 0, distance: 10, target: [0, 0, 0] as Vec3 };
    // The camera sits at x = +10 looking back at the origin, so x = 20 is behind it.
    expect(projectToIsoPane([20, 0, 0], iso, 600, 400)).toBeNull();
  });

  it('puts a point above the target higher up the ISO pane', () => {
    const iso = { azimuth: 0, elevation: 0, distance: 10, target: [0, 0, 0] as Vec3 };
    const p = projectToIsoPane([0, 0, 1], iso, 600, 400)!;
    expect(p.y).toBeLessThan(200);
    expect(p.x).toBeCloseTo(300, 6);
  });
});

describe('sceneBounds', () => {
  it('frames the vehicle plus some ground when there are no sensors', () => {
    const points = sceneBounds(vehicle, [], []);
    // The body's own eight corners, and a context box around them.
    expect(points).toHaveLength(16);
    expect(Math.max(...points.map((p) => p[2]))).toBeCloseTo(1.7 * MIN_CONTEXT, 9);
    // Wide enough that an empty layout does not fill the pane with bodywork.
    expect(Math.max(...points.map((p) => p[0]))).toBeCloseTo((vehicle.length / 2) * MIN_CONTEXT, 9);
  });

  it('lets real coverage swamp the context box rather than being held back by it', () => {
    const far: SensorInstance = {
      id: 'a',
      name: 'A',
      type: 'camera',
    specId: null,
      custom: { hfov: 60, vfov: 40, range: 60 },
      color: '#6750A4',
      visible: true,
      pose: { x: 2.4, y: 0, z: 0.6, yaw: 0, pitch: -3, roll: 0 },
    };
    const points = sceneBounds(vehicle, [far], []);
    expect(Math.max(...points.map((p) => p[0]))).toBeGreaterThan(
      (vehicle.length / 2) * MIN_CONTEXT * 3,
    );
  });

  it('includes the ground footprint, which can reach past the frustum corners', () => {
    const sensor: SensorInstance = {
      id: 'a',
      name: 'A',
      type: 'camera',
    specId: null,
      custom: { hfov: 60, vfov: 40, range: 20 },
      color: '#6750A4',
      visible: true,
      pose: { x: 2.4, y: 0, z: 0.6, yaw: 0, pitch: -3, roll: 0 },
    };
    const withSensor = sceneBounds(vehicle, [sensor], []);
    const frustumOnly = 8 + 5;
    expect(withSensor.length).toBeGreaterThan(frustumOnly);
  });

  it('skips hidden sensors', () => {
    const hidden: SensorInstance = {
      id: 'a',
      name: 'A',
      type: 'camera',
    specId: null,
      custom: { hfov: 60, vfov: 40, range: 20 },
      color: '#6750A4',
      visible: false,
      pose: { x: 0, y: 0, z: 1, yaw: 0, pitch: 0, roll: 0 },
    };
    expect(sceneBounds(vehicle, [hidden], [])).toEqual(sceneBounds(vehicle, [], []));
  });
})

describe('centring a maximised pane', () => {
  it('puts the vehicle centre at half its height, on the centreline', () => {
    expect(vehicleCentre(vehicle)).toEqual([0, 0, vehicle.clearance + vehicle.height / 2]);
  });

  it('lands the vehicle centre exactly in the middle of every orthographic pane', () => {
    const centre = vehicleCentre(vehicle);
    for (const def of Object.values(ORTHO_DEFS)) {
      const view = { zoom: 40, pan: panForPoint(def, centre) };
      const p = orthoWorldToPane(centre, def, view, 600, 400);
      expect(p.x).toBeCloseTo(300, 9);
      expect(p.y).toBeCloseTo(200, 9);
    }
  });

  it('centres on the body in TOP, whatever the sensors reach', () => {
    // TOP pans along -Y and +X, so a vehicle on the origin centres at the origin.
    expect(panForPoint(ORTHO_DEFS.TOP, vehicleCentre(vehicle))).toEqual([0, 0]);
  });

  it('centres on the body height in FRONT and LEFT', () => {
    const z = vehicle.clearance + vehicle.height / 2;
    expect(panForPoint(ORTHO_DEFS.FRONT, vehicleCentre(vehicle))).toEqual([0, z]);
    expect(panForPoint(ORTHO_DEFS.LEFT, vehicleCentre(vehicle))).toEqual([0, z]);
  });
});
