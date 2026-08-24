/**
 * localStorage autosave and JSON import/export.
 *
 * Import is hostile-input territory: validate the version, clamp values to legal ranges,
 * regenerate every id and drop unknown keys. Nothing from a file is trusted verbatim.
 */

import { parseCatalog } from '../core/catalog';
import { clampFov, clampRange, maxVfovOffset, VFOV_MAX } from '../core/frustum';
import { VEHICLE_MODELS } from '../core/profile';
import { clamp } from '../core/rotation';
import {
  isBuiltinSensorType,
  isSensorTypeId,
  type UserSensorType,
} from '../core/types';
import type {
  FovSpec,
  Layout,
  Pose,
  SensorInstance,
  SensorSpec,
  Vehicle,
  VehicleModel,
  VehicleShape,
} from '../core/types';

const SHAPES: VehicleShape[] = ['box', 'rounded', 'cylinder'];

/** New layouts measure range radially; it is the reading of "range" an engineer expects. */

export const STORAGE_KEY = 'sensor-fov.layout.v1';

export const DEFAULT_VEHICLE: Vehicle = {
  length: 4.8,
  width: 1.9,
  height: 1.5,
  clearance: 0.2,
  wheelbase: 2.8,
  wheelRadius: 0.34,
  shape: 'box',
  model: 'bus',
  cornerRadius: 0.3,
};

/** Legal ranges for every editable number, in metres or degrees. */
export const LIMITS = {
  length: [0.5, 30],
  width: [0.5, 6],
  height: [0.2, 6],
  clearance: [0, 2],
  wheelbase: [0.3, 25],
  wheelRadius: [0.05, 1.5],
  // The upper bound is per-vehicle — half the shorter side — so `cornerRadius()` clamps again.
  cornerRadius: [0, 3],
  x: [-40, 40],
  y: [-20, 20],
  z: [-5, 20],
  angle: [-360, 360],
} as const;

let idCounter = 0;
export function newId(prefix = 's'): string {
  idCounter += 1;
  return `${prefix}${Date.now().toString(36)}${idCounter.toString(36)}${Math.random()
    .toString(36)
    .slice(2, 6)}`;
}

/* ------------------------------------------------------------------------- sanitising */

function num(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function limited(v: unknown, key: keyof typeof LIMITS, fallback: number): number {
  const [lo, hi] = LIMITS[key];
  return clamp(num(v, fallback), lo, hi);
}

/** Wraps an angle into (-180, 180] so imported poses read sensibly. */
export function wrapAngle(deg: number): number {
  const w = ((((deg + 180) % 360) + 360) % 360) - 180;
  return w === -180 ? 180 : w;
}

export function sanitizeVehicle(raw: unknown): Vehicle {
  const v = (raw ?? {}) as Record<string, unknown>;
  return {
    length: limited(v.length, 'length', DEFAULT_VEHICLE.length),
    width: limited(v.width, 'width', DEFAULT_VEHICLE.width),
    height: limited(v.height, 'height', DEFAULT_VEHICLE.height),
    clearance: limited(v.clearance, 'clearance', DEFAULT_VEHICLE.clearance),
    wheelbase: limited(v.wheelbase, 'wheelbase', DEFAULT_VEHICLE.wheelbase),
    wheelRadius: limited(v.wheelRadius, 'wheelRadius', DEFAULT_VEHICLE.wheelRadius),
    // A layout written before shapes existed has neither field, and must stay a box.
    shape: SHAPES.includes(v.shape as VehicleShape)
      ? (v.shape as VehicleShape)
      : DEFAULT_VEHICLE.shape,
    /**
     * Same reasoning for the roofline: a file written before models existed was drawn as one
     * block the whole length, which is what `bus` is. Falling back to anything else would change
     * an old layout's geometry — and its occlusion warnings — the moment it was opened.
     */
    model: VEHICLE_MODELS.includes(v.model as VehicleModel)
      ? (v.model as VehicleModel)
      : DEFAULT_VEHICLE.model,
    cornerRadius: limited(v.cornerRadius, 'cornerRadius', DEFAULT_VEHICLE.cornerRadius),
  };
}

function sanitizePose(raw: unknown): Pose {
  const p = (raw ?? {}) as Record<string, unknown>;
  return {
    x: limited(p.x, 'x', 0),
    y: limited(p.y, 'y', 0),
    z: limited(p.z, 'z', 0),
    yaw: wrapAngle(num(p.yaw, 0)),
    pitch: clamp(num(p.pitch, 0), -90, 90),
    roll: wrapAngle(num(p.roll, 0)),
  };
}

function sanitizeFov(raw: unknown): FovSpec | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const f = raw as Record<string, unknown>;
  if (typeof f.hfov !== 'number' && typeof f.vfov !== 'number' && typeof f.range !== 'number') {
    return undefined;
  }
  const out: FovSpec = {
    hfov: clampFov(num(f.hfov, 90)),
    vfov: clampFov(num(f.vfov, 60), VFOV_MAX),
    range: clampRange(num(f.range, 10)),
  };
  const offset = sanitizeVfovOffset(f.vfovOffset, out.vfov);
  if (offset !== undefined) out.vfovOffset = offset;
  return out;
}

/**
 * A vertical field shifted off the optical axis, held inside what the geometry can express.
 *
 * `maxVfovOffset` is the whole check: past it the band would run beyond a pole and start covering
 * itself. Absent or zero comes back `undefined`, so a symmetric block stays the shape it was.
 */
function sanitizeVfovOffset(raw: unknown, vfov: number): number | undefined {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw === 0) return undefined;
  const limit = maxVfovOffset(vfov);
  const v = clamp(raw, -limit, limit);
  return v === 0 ? undefined : v;
}

function sanitizeOverride(raw: unknown): Partial<FovSpec> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const f = raw as Record<string, unknown>;
  const out: Partial<FovSpec> = {};
  if (typeof f.hfov === 'number') out.hfov = clampFov(f.hfov);
  if (typeof f.vfov === 'number') out.vfov = clampFov(f.vfov, VFOV_MAX);
  if (typeof f.range === 'number') out.range = clampRange(f.range);
  const offset = sanitizeVfovOffset(f.vfovOffset, out.vfov ?? 60);
  if (offset !== undefined) out.vfovOffset = offset;
  return Object.keys(out).length ? out : undefined;
}

const HEX = /^#[0-9a-fA-F]{6}$/;

function sanitizeSensor(raw: unknown, index: number): SensorInstance | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Record<string, unknown>;

  const specId = typeof s.specId === 'string' && s.specId !== '' ? s.specId : null;
  const custom = sanitizeFov(s.custom);

  const inst: SensorInstance = {
    id: newId(),
    name: typeof s.name === 'string' && s.name.trim() ? s.name.slice(0, 64) : `Sensor ${index + 1}`,
    // A file written before types existed says nothing, and there is nothing here to ask: the
    // register is the store's, not this module's. Camera, and the store re-seeds it on import
    // from the entry's own `kind` where that names a type. A type this machine has never heard of
    // is kept rather than dropped — the layout may have travelled from someone who defined it.
    type: isSensorTypeId(s.type) ? s.type : 'camera',
    specId,
    // Duplicated rather than imported from the store, which imports this module.
    color: typeof s.color === 'string' && HEX.test(s.color) ? s.color : '#E8827C',
    visible: s.visible !== false,
    pose: sanitizePose(s.pose),
  };

  // A custom block only means anything when there is no catalogue spec behind it.
  if (!specId) inst.custom = custom ?? { hfov: 90, vfov: 60, range: 10 };
  const override = sanitizeOverride(s.override);
  if (specId && override) inst.override = override;

  return inst;
}

/** Returns null when the payload is not a v1 layout at all. */
export function sanitizeLayout(raw: unknown): Layout | null {
  if (!raw || typeof raw !== 'object') return null;
  const l = raw as Record<string, unknown>;
  if (l.version !== 1) return null;
  if (!Array.isArray(l.sensors)) return null;

  const layout: Layout = {
    version: 1,
    vehicle: sanitizeVehicle(l.vehicle),
    sensors: l.sensors
      .slice(0, 200)
      .map((s, i) => sanitizeSensor(s, i))
      .filter((s): s is SensorInstance => s !== null),
  };


  // Absent in files written before models existed, and in files that only use built-in entries.
  if (Array.isArray(l.models)) {
    const models = parseCatalog({ specs: l.models.slice(0, 200) });
    if (models.length > 0) layout.models = models;
  }
  return layout;
}

/* --------------------------------------------------------------------------- storage */

export function loadLayout(): Layout | null {
  try {
    const text = localStorage.getItem(STORAGE_KEY);
    if (!text) return null;
    return sanitizeLayout(JSON.parse(text));
  } catch {
    return null;
  }
}

export function saveLayout(layout: Layout): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
  } catch {
    // Quota or a private-mode block. Losing autosave is not worth breaking the app over.
  }
}

export function clearLayout(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

/* ----------------------------------------------------------------------------- prefs */

/**
 * Preferences live under their own key rather than in the layout: they belong to the person, not
 * to the drawing, and exporting a layout must not carry one engineer's "don't ask again" to
 * everyone who opens the file.
 */
/**
 * Models a person made themselves, kept apart from the layout: they are a library that outlives
 * any one drawing. Referenced ones are also written into an exported layout, so a file opened on
 * another machine draws the same geometry rather than falling back to the default FOV.
 */
const MODELS_KEY = 'sensor-fov.models.v1';

export function loadModels(): SensorSpec[] {
  try {
    const text = localStorage.getItem(MODELS_KEY);
    if (!text) return [];
    return parseCatalog({ specs: JSON.parse(text) });
  } catch {
    return [];
  }
}

export function saveModels(models: SensorSpec[]): void {
  try {
    localStorage.setItem(MODELS_KEY, JSON.stringify(models));
  } catch {
    // Quota or a private-mode block. The models last the session rather than breaking the app.
  }
}

const TYPES_KEY = 'sensor-fov.types.v1';

/**
 * Sensor types an engineer added, kept alongside their models rather than in a layout.
 *
 * Same reasoning as `loadModels`: a type is a fact about this person's fleet, not about one
 * arrangement of sensors, and it outlives any single layout they open.
 */
export function loadUserTypes(): UserSensorType[] {
  try {
    const text = localStorage.getItem(TYPES_KEY);
    if (!text) return [];
    return sanitizeUserTypes(JSON.parse(text));
  } catch {
    return [];
  }
}

export function saveUserTypes(types: UserSensorType[]): void {
  try {
    localStorage.setItem(TYPES_KEY, JSON.stringify(types));
  } catch {
    // Quota or a private-mode block. The types last the session rather than breaking the app.
  }
}

/**
 * Drops anything malformed, anything shadowing a built-in, and any id seen twice.
 *
 * Strict rather than forgiving on the id: a stored `Thermal` is dropped, not lowered to
 * `thermal`. Repairing it here would mint a type the sensors referring to it cannot match — they
 * go through `isSensorTypeId` too, which admits lower case only, so a sensor saying `Thermal`
 * has already fallen back to camera by the time this runs.
 */
export function sanitizeUserTypes(raw: unknown): UserSensorType[] {
  if (!Array.isArray(raw)) return [];
  const out: UserSensorType[] = [];
  const seen = new Set<string>();
  for (const entry of raw.slice(0, 40)) {
    if (!entry || typeof entry !== 'object') continue;
    const t = entry as Record<string, unknown>;
    const id = t.id;
    if (!isSensorTypeId(id) || isBuiltinSensorType(id) || seen.has(id)) continue;
    const label = typeof t.label === 'string' && t.label.trim() ? t.label.trim().slice(0, 24) : id;
    if (typeof t.color !== 'string' || !HEX.test(t.color)) continue;
    seen.add(id);
    out.push({ id, label, color: t.color });
  }
  return out;
}

const PREFS_KEY = 'sensor-fov.prefs.v1';

/**
 * How the vehicle is drawn. `light` is the schematic this tool has always made; `dark` is a
 * solid, lit body.
 *
 * A preference rather than part of the layout: it says nothing about the vehicle, so it should
 * not travel inside an exported file and reach a colleague as a change to their drawing.
 */
export type VehicleTheme = 'light' | 'dark';

export interface Prefs {
  /** False once the engineer has ticked "don't ask again" on the delete prompt. */
  askBeforeDelete: boolean;
  vehicleTheme: VehicleTheme;
  /** Sidebar width in pixels, and whether it is showing at all. */
  sidebarWidth: number;
  sidebarOpen: boolean;
  /**
   * The whole Display panel and `Link zoom`.
   *
   * Preferences, not part of the layout: they say how the drawing is shown rather than what is in
   * it, so they belong on this machine and must not travel inside an exported file. Kept because
   * every one of them is a decision the engineer made about their own screen, and a reload that
   * puts the FOV opacity back to thirty percent asks for it again.
   *
   * The drag mode is deliberately not among them. It is the one control here that changes what a
   * pointer *does* — left on `Move`, the first drag after a reload moves a sensor instead of the
   * view — and unlike the rest it cannot be seen to be wrong until it has already acted. It opens
   * `off` every time.
   *
   * Typed loosely here — the shapes belong to the store, which imports this module rather than the
   * other way round — and given their real types on the way in and out.
   */
  display: Record<string, boolean | number>;
  linkZoom: boolean;
}

/**
 * How narrow the sidebar may get.
 *
 * Measured rather than guessed: a sweep counting elements whose content is wider than their box
 * finds real clipping at every width below 340 and nothing but MUI's own fieldset internals at or
 * above it. The last thing to go is the Vehicle / Wheels / Dimensions row; just under it, the
 * Shape group loses the end of "Cylinder". Narrower than this the panels do not break so much as
 * go quietly wrong, which is worse.
 */
export const SIDEBAR_WIDTH_LIMITS: readonly [number, number] = [340, 560];
export const SIDEBAR_WIDTH_DEFAULT = 360;

/**
 * What a stored `display` may say, and within what bounds.
 *
 * Read from a file the browser hands back, so every field is checked rather than trusted: a
 * number that arrived as a string, an opacity of 40, a grid of nothing — each falls back to what
 * the store starts with. The keys are listed here rather than taken from the incoming object, so
 * a stale or hand-edited entry cannot introduce a display option that does not exist.
 */
const DISPLAY_NUMBERS: Record<string, readonly [number, number]> = {
  opacity: [0.05, 0.7],
  gridSize: [0.01, 10],
};
const DISPLAY_FLAGS = [
  'volume',
  'edges',
  'axis',
  'belowGround',
  'grid',
  'vehicle',
  'wheels',
  'dimensions',
  'blindSectors',
  'mergeFovs',
];

export const DEFAULT_PREFS: Prefs = {
  askBeforeDelete: true,
  vehicleTheme: 'dark',
  sidebarWidth: SIDEBAR_WIDTH_DEFAULT,
  sidebarOpen: true,
  display: {},
  linkZoom: true,
};

/**
 * The stored display options, each one checked, with anything missing or unreadable left out.
 *
 * Left out rather than defaulted, so the caller can spread this over the store's own defaults and
 * a preferences file written before an option existed simply does not mention it.
 */
function sanitizeDisplay(raw: unknown): Record<string, boolean | number> {
  if (!raw || typeof raw !== 'object') return {};
  const d = raw as Record<string, unknown>;
  const out: Record<string, boolean | number> = {};
  for (const key of DISPLAY_FLAGS) {
    if (typeof d[key] === 'boolean') out[key] = d[key];
  }
  for (const [key, [lo, hi]] of Object.entries(DISPLAY_NUMBERS)) {
    const v = d[key];
    if (typeof v === 'number' && Number.isFinite(v)) out[key] = clamp(v, lo, hi);
  }
  return out;
}

export function loadPrefs(): Prefs {
  try {
    const text = localStorage.getItem(PREFS_KEY);
    if (!text) return DEFAULT_PREFS;
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== 'object' || parsed === null) return DEFAULT_PREFS;
    const { askBeforeDelete, sidebarWidth, sidebarOpen, vehicleTheme, display, linkZoom } =
      parsed as Partial<Prefs>;
    return {
      display: sanitizeDisplay(display),
      linkZoom: linkZoom !== false,
      // Anything unreadable lands on the default, which is the dark body.
      vehicleTheme: vehicleTheme === 'light' ? 'light' : 'dark',
      // Only an explicit false turns the prompt off; anything unreadable keeps asking.
      askBeforeDelete: askBeforeDelete !== false,
      sidebarWidth:
        typeof sidebarWidth === 'number' && Number.isFinite(sidebarWidth)
          ? clamp(sidebarWidth, ...SIDEBAR_WIDTH_LIMITS)
          : SIDEBAR_WIDTH_DEFAULT,
      sidebarOpen: sidebarOpen !== false,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePrefs(prefs: Prefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Quota or a private-mode block. The prompt simply keeps asking.
  }
}

/* ------------------------------------------------------------------- file in and out */

export function layoutToJson(layout: Layout): string {
  return JSON.stringify(layout, null, 2);
}

/**
 * Hands a blob to the browser as a download.
 *
 * Two things here are browser workarounds rather than taste. The anchor is put in the document
 * before it is clicked, because a detached one is ignored by Firefox. And the object URL is
 * revoked on a timer rather than on the next line: Safari has not necessarily started reading it
 * by the time `click` returns, and revoking early cancels the download with no error anywhere.
 */
export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * The vehicle on its own, for carrying a body between layouts.
 *
 * `kind` is what tells the two files apart on the way back in. A full layout is accepted by the
 * vehicle importer as well — taking the body out of a saved layout is a reasonable thing to want,
 * and refusing the file for having sensors in it would be pedantry.
 */
export function downloadVehicle(vehicle: Vehicle, filename = 'vehicle.json'): void {
  const body = JSON.stringify({ version: 1, kind: 'vehicle', vehicle }, null, 2);
  triggerDownload(new Blob([body], { type: 'application/json' }), filename);
}

/** Rejects with a message fit to show the engineer. */
export async function readVehicleFile(file: File): Promise<Vehicle> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    throw new Error('That file is not valid JSON.');
  }
  const record = parsed as { version?: unknown; vehicle?: unknown } | null;
  if (!record || typeof record !== 'object' || record.version !== 1) {
    throw new Error('That file is not a version 1 vehicle or layout.');
  }
  if (!record.vehicle || typeof record.vehicle !== 'object') {
    throw new Error('That file has no vehicle in it.');
  }
  return sanitizeVehicle(record.vehicle);
}

export function downloadLayout(layout: Layout, filename = 'sensor-layout.json'): void {
  triggerDownload(new Blob([layoutToJson(layout)], { type: 'application/json' }), filename);
}

/** Rejects with a message fit to show the user. */
export async function readLayoutFile(file: File): Promise<Layout> {
  const text = await file.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('That file is not valid JSON.');
  }
  const layout = sanitizeLayout(parsed);
  if (!layout) throw new Error('That file is not a version 1 sensor layout.');
  return layout;
}
