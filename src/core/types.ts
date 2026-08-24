/**
 * Domain types. Pure data — no behaviour, no imports.
 *
 * Coordinate frame is ISO 8855, right-handed: +X forward, +Y vehicle-left, +Z up.
 * Origin sits on the ground plane at the centre of the vehicle footprint.
 * Lengths are metres, angles are degrees at the API boundary.
 */

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];

/** Row-major 3x3. `m[row][col]`. */
export type Mat3 = [
  [number, number, number],
  [number, number, number],
  [number, number, number],
];

/**
 * The body style. `bus` is one block the whole length — what the tool drew before there was a
 * choice — so it stays the value a layout without one falls back to.
 */
export type VehicleModel = 'car' | 'van' | 'bus';

/**
 * Plan-view outline of the body. All three are one family — a rectangle shrunk by a corner
 * radius and inflated back by it — so every distance the tool measures stays closed form.
 * `cylinder` is that radius taken to its maximum: a circle when length equals width, and a
 * stadium when they differ, since a plan view with two different dimensions has no other
 * honest reading of "cylinder".
 */
export type VehicleShape = 'box' | 'rounded' | 'cylinder';

export interface Vehicle {
  length: number; // along +X, m
  width: number; // along +Y, m
  height: number; // along +Z, m
  clearance: number; // ground to underside of the box, m
  wheelbase: number; // m
  wheelRadius: number; // m
  shape: VehicleShape;
  /** Which roofline the body has. The plan outline is the same for all of them. */
  model: VehicleModel;
  /** Plan-view corner radius in metres. Only read when `shape` is `rounded`. */
  cornerRadius: number;
}

/**
 * What a catalogue entry is. Free text rather than a closed set: camera, lidar and radar cover
 * most layouts, but thermal and event cameras are real sensors too, and nothing geometric reads
 * this — it only ever labels. `SUGGESTED_KINDS` in `catalog.ts` offers the common three.
 */
export type SensorKind = string;

/**
 * What a *mounted* sensor is: an id into the type register.
 *
 * Not the same question as `SensorKind`. A catalogue entry describes hardware and may say
 * anything a datasheet says; a mounted sensor answers with one of a known set, because the answer
 * is drawn — it colours the sensor's row and filters the models on offer — and both of those need
 * something to look up. Where an entry's free text happens to name a known type, a sensor made
 * from it starts there.
 *
 * Four ship with the app and cannot be removed. The set is open past them: an engineer with a
 * thermal camera or a wheel odometer adds one and it behaves like the rest.
 */
export type SensorType = string;

export const BUILTIN_SENSOR_TYPES = ['camera', 'lidar', 'radar', 'ultrasonic'] as const;
export type BuiltinSensorType = (typeof BUILTIN_SENSOR_TYPES)[number];

export function isBuiltinSensorType(value: unknown): value is BuiltinSensorType {
  return typeof value === 'string' && (BUILTIN_SENSOR_TYPES as readonly string[]).includes(value);
}

/** A type an engineer added. Built-ins are not stored: they are the same on every machine. */
export interface UserSensorType {
  /** Slug, and what a sensor stores. Lower case so `Thermal` and `thermal` are one type. */
  id: string;
  label: string;
  color: string;
}

/** What a type id may look like, whoever made it. */
export function isSensorTypeId(value: unknown): value is SensorType {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9 -]{0,23}$/.test(value);
}

/** `Thermal camera` becomes `thermal camera`, which is both the id and what gets compared. */
export function toSensorTypeId(label: string): string {
  return label.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 24);
}

/** What a sensor IS. Independent of where it is mounted. */
export interface SensorSpec {
  id: string; // 'ouster-os1-64'
  kind: SensorKind;
  manufacturer: string;
  model: string;
  hfov: number; // degrees
  vfov: number; // degrees
  /**
   * Where the vertical field is centred, in degrees above the optical axis. Absent means centred
   * on it, which is what every symmetric sensor is and what this tool assumed for all of them.
   *
   * Some fields are not symmetric. A roof lidar's fan is often quoted as `+15° … −25°`, and a
   * hyper-hemispherical dome sees from a little below the horizon to straight up — neither is
   * `±vfov/2` about anything. Held apart from `vfov` rather than replacing it with two ends, so
   * `vfov` keeps meaning the one thing it always meant: how much, not where.
   */
  vfovOffset?: number; // degrees, + is up
  range: number; // metres
  resolution?: { h: number; v: number }; // pixels or beams
  datasheetUrl?: string;
  verified: boolean; // false until checked against the datasheet
}

/** The three numbers that define the FOV volume, after spec resolution. */
export type FovSpec = Pick<SensorSpec, 'hfov' | 'vfov' | 'vfovOffset' | 'range'>;

export interface Pose {
  x: number;
  y: number;
  z: number; // metres, ISO 8855
  yaw: number;
  pitch: number;
  roll: number; // degrees
}

/** A sensor MOUNTED on the vehicle. */
export interface SensorInstance {
  id: string;
  name: string; // user-editable label, e.g. 'FRONT LEFT CORNER'
  /** What it is. Colours its row; never read by any geometry. */
  type: SensorType;
  specId: string | null; // null = fully custom
  custom?: FovSpec; // used when specId is null
  override?: Partial<FovSpec>; // tweaks on a catalogue spec
  color: string; // hex
  visible: boolean;
  pose: Pose;
}

export interface Layout {
  version: 1;
  vehicle: Vehicle;
  sensors: SensorInstance[];
  /**
   * User-created models the sensors above refer to.
   *
   * Built-in catalogue entries ship with the app and are not repeated here. Models a person made
   * themselves exist only in their browser, so without them in the file an exported layout would
   * open elsewhere with every such sensor silently falling back to 90°×60° 10 m.
   */
  models?: SensorSpec[];
}

/**
 * The FOV volume as a convex polyhedron. The far surface is tessellated, which is why the vertex
 * count is not fixed.
 */
export interface Frustum {
  /** Index 0 is the apex. */
  vertices: Vec3[];
  /** Full topology. What the ground section walks, so the arc gets resolved. */
  edges: ReadonlyArray<readonly [number, number]>;
  /**
   * What the wireframe draws: the silhouette only. Drawing every tessellation edge turns a fan
   * into a fishing net.
   */
  outline: ReadonlyArray<readonly [number, number]>;
  triangles: ReadonlyArray<readonly [number, number, number]>;
}

/** Everything derived from one sensor's ground intersection. */
export interface GroundCoverage {
  polygon: Vec2[] | null;
  area: number; // m^2, 0 when there is no polygon
  extentX: [number, number] | null;
  extentY: [number, number] | null;
  blindGap: number | null; // m from the vehicle footprint to the polygon
}

/** One contiguous run of uncovered azimuth, degrees in [-180, 180). */
export interface BlindSector {
  startDeg: number;
  endDeg: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
