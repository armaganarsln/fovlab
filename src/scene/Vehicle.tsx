import { useEffect, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { roundedRectPolygon } from '../core/footprint';
import { blockInnerExtents, bodyBlocks } from '../core/profile';
import { nearestOnBody } from '../core/snap';
import { LAYER } from './layers';
import { vehicleEnvironment } from './vehicleEnv';
import type { Vehicle } from '../core/types';

const TYRE_WIDTH = 0.22;
/** How far clear of the tyre's end cap the rim disc sits, and how thick it is. */
const RIM_STANDOFF = 0.006;
const RIM_THICKNESS = 0.014;

/**
 * How far the tyre's outer face stands proud of the bodywork.
 *
 * Not styling. The wheels used to sit at `width / 2 - TYRE_WIDTH / 2`, which puts that face
 * exactly *on* the body's side panel, and the two then fought for every pixel of the tread — the
 * streaks that raked each wheel. It never showed while the wheels were painted over the body
 * without a depth test; giving the body a surface is what surfaced it. Standing them out is also
 * simply what wheels do.
 */
const WHEEL_PROUD = 0.02;

/**
 * What the parts are called, which matters outside the screen.
 *
 * These names are read straight out of the scene graph by the SVG export and become the layer
 * names in the file — so `Vehicle / Body / Cabin` is what an engineer clicks on in Figma. On
 * screen they cost nothing and are never shown.
 *
 * `bodyBlocks` always yields the full-length base first and the sections that stand on it after,
 * so the first name is the one that is always right and the rest fall back to a number.
 */
const BLOCK_NAMES = ['Lower body', 'Cabin', 'Upper section'];

/** ISO 8855: +X is forward and +Y is left, so the sign of each says which corner this is. */
function wheelName(x: number, y: number): string {
  return `Wheel ${x > 0 ? 'front' : 'rear'} ${y > 0 ? 'left' : 'right'}`;
}

/**
 * One palette per theme, side by side, because the pair is the point: every mark that lands on
 * the body has to be picked against that body. Read the rows across, not down — a tone that
 * reads on pale slate disappears on navy, which is how a dark body loses its running gear.
 *
 * `roughness` and `metalness` are the sheen. Roughness is how far the reflected environment is
 * smeared — near zero is a mirror, near one is chalk — and metalness is how much of the panel's
 * colour the reflection replaces rather than tints. A dark body can carry a wetter finish than a
 * pale one: the same sweep that reads as gloss on navy blows the roof out on near-white.
 */
interface Finish {
  body: string;
  cabin: string;
  /** Tyre, and the rim disc set into its outboard face. */
  tyre: string;
  rim: string;
  edge: string;
  lamp: string;
  roughness: number;
  metalness: number;
}

const LIGHT: Finish = {
  // Aimed at the pale blue-slate the flat schematic was, once shading has taken its cut: the
  // base sits above it so the lit faces land on it rather than under it.
  body: '#EAF7FE',
  cabin: '#DAEDF9',
  tyre: '#5A7196',
  rim: '#F2F8FC',
  edge: '#41567A',
  // A dark lens on a pale body, which is what a headlight looks like on a white car. Saturated,
  // or it reads as a smudge rather than a fitting.
  lamp: '#1668B8',
  roughness: 0.62,
  /**
   * Nought, and this is the whole of why a pale body went grey.
   *
   * Metalness is how much of the panel's own colour the reflection *replaces* rather than tints.
   * On navy that trade buys gloss; on pale blue-slate it swaps the blue for whatever grey the
   * room happens to be, and the body stops matching anything else on screen. Here the room is
   * ambient fill, and the paint keeps its colour.
   */
  metalness: 0,
};

const DARK: Finish = {
  body: '#243352',
  cabin: '#2F4670',
  // Lighter than the body it sits in, not darker. Tyres are black on a real vehicle and were
  // black here too, at which point they vanished into the navy from every angle.
  tyre: '#8FA6C4',
  rim: '#EAF4FA',
  edge: '#7E93B4',
  lamp: '#4FC3E8',
  roughness: 0.3,
  // Metalness takes the diffuse away as it goes up, and a dark colour has little to spare: past
  // a third, the unlit flanks stopped being navy and started being black.
  metalness: 0.22,
};

/**
 * The vehicle body, its edges, four wheels and a nose marker on the ground, in one of two
 * treatments: a pale flat schematic, or a solid lit body. Only the materials differ — both are
 * the same blocks, from the same `bodyBlocks` the snap and the occlusion warning read.
 *
 * The body is drawn as the blocks its model is made of — one for a bus, three for a car — and
 * they come from the same `bodySegments` the snap and the occlusion warning read, so the drawing
 * cannot end up describing a different vehicle from the numbers.
 *
 * Each block is the plan outline trimmed to its share of the length and extruded upwards.
 * Extruding a `Shape` rounds only the vertical edges, which is what a corner radius means on a
 * vehicle; `RoundedBoxGeometry` would round the roof and the sills too.
 *
 * A three.js cylinder already runs along its local Y, which is vehicle-left here, so a wheel
 * needs no rotation at all.
 */
export default function VehicleBody({
  vehicle,
  wheels,
  dark,
}: {
  vehicle: Vehicle;
  wheels: boolean;
  dark: boolean;
}) {
  const { width, clearance, wheelbase, wheelRadius } = vehicle;

  const blocks = useMemo(() => {
    const built: THREE.BufferGeometry[] = [];

    for (const block of bodyBlocks(vehicle)) {
      const height = block.top - block.bottom;
      if (height <= 0) continue;
      const { minX, maxX, halfWidth, r } = blockInnerExtents(block, vehicle);
      const plan = roundedRectPolygon(minX, maxX, halfWidth, r);
      if (plan.length < 3) continue;

      const shape = new THREE.Shape(plan.map(([x, y]: [number, number]) => new THREE.Vector2(x, y)));
      const g = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
      // Extrusion runs along +Z from z = 0, so each block starts at its own floor.
      g.translate(0, 0, block.bottom);
      built.push(g);
    }

    return built;
  }, [vehicle, clearance]);

  /** 20°, so a rounded corner reads as an outline rather than as every facet of its arc. */
  const edges = useMemo(() => blocks.map((g) => new THREE.EdgesGeometry(g, 20)), [blocks]);

  const nose = useMemo(() => {
    const x0 = vehicle.length / 2 + 0.12;
    const g = new THREE.BufferGeometry();
    g.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [x0, 0.28, 0.002, x0 + 0.5, 0, 0.002, x0, -0.28, 0.002],
        3,
      ),
    );
    return g;
  }, [vehicle.length]);

  useEffect(() => () => blocks.forEach((g) => g.dispose()), [blocks]);
  useEffect(() => () => edges.forEach((g) => g.dispose()), [edges]);
  useEffect(() => () => nose.dispose(), [nose]);

  const wheelPositions = useMemo(() => {
    const x = wheelbase / 2;
    const y = width / 2 - TYRE_WIDTH / 2 + WHEEL_PROUD;
    return [
      [x, y],
      [x, -y],
      [-x, y],
      [-x, -y],
    ] as Array<[number, number]>;
  }, [wheelbase, width]);

  // Built from the live renderer, once for the app. See `vehicleEnv`.
  const renderer = useThree((state) => state.gl);
  const env = useMemo(
    () => vehicleEnvironment(renderer, dark ? 'dark' : 'light'),
    [renderer, dark],
  );

  const f = dark ? DARK : LIGHT;
  /**
   * The lamps, seated on the body rather than on the plane its nose would be if it were square.
   *
   * They used to sit at `x = length / 2`, which is the front face only while the plan has one. A
   * cylinder's plan is a capsule, so at the corner of the bonnet the body has already curved away
   * and the lamps hung in the air in front of it. `nearestOnBody` — the solver the drag snap and
   * the mounting shortcuts both use — puts them where the body actually is, and its normal turns
   * them to face out of it, so on a curved nose they lie flat instead of skewed.
   */
  const lamps = useMemo(() => {
    const z = clearance + Math.min(0.42, vehicle.height * 0.3);
    // Inboard of the corner, and never past the centreline: `width` goes down to half a metre.
    const y = Math.max(width * 0.18, width / 2 - 0.32);
    return [1, -1].map((side) => {
      const hit = nearestOnBody([vehicle.length / 2 + 0.05, side * y, z], vehicle);
      return { position: hit.position, yaw: Math.atan2(hit.normal[1], hit.normal[0]) };
    });
  }, [vehicle, width, clearance]);

  return (
    // Named all the way down, because these names become the layers in an exported SVG.
    <group name="Vehicle">
      {/*
        Lit, both themes. Lights reach only lit materials, so the FOVs, the grid, the footprints
        and every mark are the same flat objects they were — the vehicle is the one thing in the
        scene that has a surface, which is the point of giving it one.

        The lights give the form — the step between roof, flank and nose. The environment gives
        the finish: a reflection that sweeps the panel as the camera orbits, which is the part a
        lamp cannot do, since a lamp's highlight sits where the lamp is rather than where you are.
      */}
      <hemisphereLight args={['#ffffff', dark ? '#9fb0c4' : '#DCE8F3', dark ? 0.95 : 1.75]} />
      <directionalLight position={[6, 9, 12]} intensity={dark ? 0.9 : 0.42} />
      <directionalLight position={[-8, -5, 4]} intensity={dark ? 0.45 : 0.3} />
      {/*
        A third lamp from the far quarter. Not for modelling — for a floor. With two, orbiting
        round the back left brought the whole body to near black, and a vehicle that disappears
        at some bearings is worse than one that never gleams.
      */}
      <directionalLight position={[-4, 7, 6]} intensity={dark ? 0.4 : 0.28} />

      {/*
        The blocks are drawn one by one rather than merged, so the cabin can take its own tone,
        and they want a depth buffer the body can trust — which it cannot share with the FOV,
        because the body has to beat every volume regardless of distance. Clearing depth
        immediately before it gives both: the FOVs are painted already and cannot come back, and
        the body then sorts against nothing but itself.
      */}
      <group renderOrder={LAYER.VEHICLE_BODY} name="Body" onBeforeRender={(gl) => gl.clearDepth()}>
        {blocks.map((geometry, i) => (
          <mesh key={i} geometry={geometry} renderOrder={LAYER.VEHICLE_BODY} name={BLOCK_NAMES[i] ?? `Block ${i + 1}`}>
            <meshStandardMaterial
              color={i === 0 ? f.body : f.cabin}
              envMap={env}
              roughness={f.roughness}
              metalness={f.metalness}
            />
          </mesh>
        ))}

        {/* Two lamps on the nose. Placed from the vehicle's own dimensions, not modelled. */}
        {lamps.map((lamp, i) => (
          <mesh
            key={i}
            position={lamp.position}
            rotation={[0, 0, lamp.yaw]}
            renderOrder={LAYER.VEHICLE_BODY}
            name={`Headlight ${i + 1}`}
          >
            <boxGeometry args={[0.05, 0.26, 0.11]} />
            <meshBasicMaterial color={f.lamp} />
          </mesh>
        ))}

        {wheels &&
          wheelPositions.map(([x, y]) => (
            <group key={`${x},${y}`} position={[x, y, wheelRadius]} name={wheelName(x, y)}>
              <mesh renderOrder={LAYER.VEHICLE_BODY} name="Tyre">
                <cylinderGeometry args={[wheelRadius, wheelRadius, TYRE_WIDTH, 28]} />
                <meshStandardMaterial color={f.tyre} envMap={env} roughness={0.75} metalness={0.05} />
              </mesh>
              {/*
                The rim disc, clear of the tyre rather than flush with it.
                `RIM_STANDOFF` is the whole of the fix for a wheel that came out raked with
                streaks: at flush the disc's inner face and the tyre's end cap were the same
                plane, and the two fought for every pixel between them. A hairline is not enough
                to settle that — depth resolution here spans a 4 km frustum — so the disc stands
                a clear few millimetres out, which is where a real rim sits anyway.
              */}
              <mesh
                position={[0, Math.sign(y) * (TYRE_WIDTH / 2 + RIM_STANDOFF + RIM_THICKNESS / 2), 0]}
                renderOrder={LAYER.VEHICLE_BODY}
                name="Rim"
              >
                <cylinderGeometry args={[wheelRadius * 0.58, wheelRadius * 0.58, RIM_THICKNESS, 24]} />
                <meshBasicMaterial color={f.rim} />
              </mesh>
            </group>
          ))}
      </group>

      {/*
        The edges are `transparent` only to join the sorted render list, and `depthTest: false`
        so the far ones read through the solid body — the drawing this tool has always made. The
        cost is that they also sit over a fan passing in front of the car, which at a hairline is
        not worth a second depth pass.
      */}
      {edges.map((geometry, i) => (
        <lineSegments key={i} geometry={geometry} renderOrder={LAYER.VEHICLE_EDGES} name={`Edges ${i + 1}`}>
          <lineBasicMaterial
            color={f.edge}
            transparent
            opacity={dark ? 0.5 : 0.85}
            depthWrite={false}
            depthTest={false}
          />
        </lineSegments>
      ))}

      <mesh geometry={nose} renderOrder={LAYER.VEHICLE_EDGES} name="Heading arrow">
        <meshBasicMaterial
          color="#1E79D3"
          side={THREE.DoubleSide}
          transparent
          depthWrite={false}
          depthTest={false}
        />
      </mesh>
    </group>
  );
}
