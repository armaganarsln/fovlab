/**
 * Spec lookup and resolution.
 *
 * A spec is what a sensor IS; an instance is a spec MOUNTED somewhere. They stay separate so
 * that correcting a catalogue number updates every instance using it. Never copy FOV values
 * into an instance at add time.
 */

import { clampRange } from './frustum';
import type { FovSpec, SensorInstance, SensorKind, SensorSpec } from './types';

/** Used when an instance has no spec and no custom block. */
export const DEFAULT_FOV: FovSpec = { hfov: 90, vfov: 60, range: 10 };

/**
 * How far a camera is taken to see, from how wide it sees.
 *
 * The two trade against each other in any real lens: the same sensor spread over a wider field
 * puts fewer pixels on a target, so the distance at which that target is still resolvable falls.
 * These are the figures this tool starts a camera at — a working default, not a measurement, and
 * the first thing to correct once a datasheet is to hand.
 *
 * Given as bands rather than as points, and that is deliberate. A lens is bought as a 60° or a
 * 120°, not as a 58.4°, so anything within a few degrees of a nominal width is that lens and gets
 * that lens's range: each pair below repeats its figure at both ends of its band, which makes the
 * interpolation between them flat across it. Between bands the range ramps, and outside the ends
 * it stops — narrower than the 60° band nothing more than 20 m is promised, and past 200° the
 * geometry has stopped being a camera's in any useful sense.
 */
export const CAMERA_RANGE_BY_HFOV: ReadonlyArray<readonly [number, number]> = [
  [55, 15],
  [65, 15],
  [115, 10],
  [125, 10],
  [185, 5],
  [200, 5],
];
export const CAMERA_RANGE_NARROW = 20;
export const CAMERA_RANGE_WIDE = 5;

export function defaultCameraRange(hfov: number): number {
  const points = CAMERA_RANGE_BY_HFOV;
  if (hfov < points[0][0]) return CAMERA_RANGE_NARROW;
  if (hfov > points[points.length - 1][0]) return CAMERA_RANGE_WIDE;

  for (let i = 0; i < points.length - 1; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[i + 1];
    if (hfov <= x1) {
      const t = (hfov - x0) / (x1 - x0);
      // One decimal: the curve is a judgement, and a range quoted to the millimetre is not.
      return Math.round((y0 + (y1 - y0) * t) * 10) / 10;
    }
  }
  return points[points.length - 1][1];
}

/**
 * A resolved FOV as one string, for the memo keys that rebuild geometry.
 *
 * The callers used to list the fields — `spec.hfov, spec.vfov, spec.range` — which is a list that
 * has to be kept in step with the type by hand, and was not: `vfovOffset` arrived and every one
 * of those lists went on ignoring it, so moving a field's centre changed the numbers and left the
 * drawing exactly as it was. Serialising the whole object cannot miss a field, and the key order
 * is the order `effectiveSpec` writes them in, which is fixed.
 */
export function specKey(spec: FovSpec): string {
  return JSON.stringify(spec);
}

/**
 * The models grouped under the maker whose name is on them, in the order the catalogue lists them.
 *
 * A flat list of part numbers asks the reader to know that `AC-IMX490-H120` is a Neousys and
 * `OT128` a Hesai. The heading says it once, and the rows under it lose the prefix they would
 * otherwise all have to carry.
 *
 * Order is the catalogue's own — first appearance wins — so the built-ins stay above anything
 * added since, which is the order `mergeCatalog` went to the trouble of establishing.
 */
export function byManufacturer(specs: SensorSpec[]): Array<[string, SensorSpec[]]> {
  const groups = new Map<string, SensorSpec[]>();
  for (const spec of specs) {
    const maker = spec.manufacturer.trim() || 'Other';
    const list = groups.get(maker);
    if (list) list.push(spec);
    else groups.set(maker, [spec]);
  }
  return [...groups];
}

/**
 * A part number split at its last hyphen: the family every variant shares, and the variant.
 *
 * `AC-IMX490-H30` is nine tenths the same as the eight rows around it, and the tenth that is not
 * sits at the end of a fourteen-character string in a proportional face. Split, the two halves
 * can be weighted differently and the eye goes to the one that differs.
 *
 * A name with no hyphen — every generic entry, and anything hand-typed — comes back whole, which
 * is right: there is no shared stem to take out of it.
 */
export function splitModel(model: string): { stem: string; variant: string | null } {
  const cut = model.lastIndexOf('-');
  if (cut <= 0 || cut === model.length - 1) return { stem: model, variant: null };
  return { stem: model.slice(0, cut), variant: model.slice(cut + 1) };
}

export type FovField = keyof FovSpec;
export const FOV_FIELDS: FovField[] = ['hfov', 'vfov', 'range'];

export function findSpec(specId: string | null, catalog: SensorSpec[]): SensorSpec | undefined {
  return specId ? catalog.find((s) => s.id === specId) : undefined;
}

/** override wins over custom, custom over the catalogue spec, spec over the default. */
export function effectiveSpec(inst: SensorInstance, catalog: SensorSpec[]): FovSpec {
  const base = findSpec(inst.specId, catalog);
  const src = base ?? DEFAULT_FOV;
  const spec: FovSpec = {
    hfov: inst.override?.hfov ?? inst.custom?.hfov ?? src.hfov,
    vfov: inst.override?.vfov ?? inst.custom?.vfov ?? src.vfov,
    range: inst.override?.range ?? inst.custom?.range ?? src.range,
  };
  // Only when something says so, so a symmetric field resolves to the object it always did.
  const offset = inst.override?.vfovOffset ?? inst.custom?.vfovOffset ?? src.vfovOffset;
  if (offset !== undefined && offset !== 0) spec.vfovOffset = offset;
  return spec;
}

/** True when the field's value still comes from the catalogue spec, not from the instance. */
export function isInherited(inst: SensorInstance, field: FovField): boolean {
  if (!inst.specId) return false;
  return inst.override?.[field] === undefined;
}

/** Compact list-row summary, e.g. `120°×40° 20m`. */
export function describeFov(spec: FovSpec): string {
  const n = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));
  return `${n(spec.hfov)}°×${n(spec.vfov)}° ${n(spec.range)}m`;
}

/** Offered in the kind picker. Not a limit — the field takes any word. */
export const SUGGESTED_KINDS: SensorKind[] = ['camera', 'lidar', 'radar'];

/** Longest kind, manufacturer or model string kept. Enough for any real name. */
const NAME_MAX = 64;

/** A field of view a datasheet could plausibly state. Wider than FOV_MAX is allowed here. */
function isSaneAngle(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 360;
}

function name(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const trimmed = v.trim();
  return trimmed === '' ? null : trimmed.slice(0, NAME_MAX);
}

/**
 * One entry, validated. Returns null rather than a half-built spec, so a malformed row is
 * dropped instead of quietly becoming a sensor with the wrong numbers.
 */
export function parseSpec(entry: unknown): SensorSpec | null {
  if (!entry || typeof entry !== 'object') return null;
  const e = entry as Record<string, unknown>;

  const id = name(e.id);
  const kind = name(e.kind);
  const manufacturer = name(e.manufacturer);
  const model = name(e.model);
  if (!id || !kind || manufacturer === null || !model) return null;
  if (typeof e.range !== 'number' || !Number.isFinite(e.range)) return null;

  // The catalogue records what the datasheet says, not what the renderer can draw. A lens
  // wider than FOV_MAX is kept at its real figure and clamped at render time by clampSpec,
  // so the editor can show the engineer the number they looked up.
  if (!isSaneAngle(e.hfov) || !isSaneAngle(e.vfov)) return null;

  const spec: SensorSpec = {
    id,
    kind,
    manufacturer,
    model,
    hfov: e.hfov,
    vfov: e.vfov,
    range: clampRange(e.range),
    verified: e.verified === true,
  };
  /**
   * Kept only when it says something. A field centred on the optical axis is the ordinary case,
   * and an entry that spells out a zero would differ from every other entry for no reason.
   */
  if (typeof e.vfovOffset === 'number' && Number.isFinite(e.vfovOffset) && e.vfovOffset !== 0) {
    spec.vfovOffset = e.vfovOffset;
  }
  const res = e.resolution as { h?: unknown; v?: unknown } | undefined;
  if (res && typeof res.h === 'number' && typeof res.v === 'number') {
    spec.resolution = { h: res.h, v: res.v };
  }
  if (typeof e.datasheetUrl === 'string' && e.datasheetUrl !== '') {
    spec.datasheetUrl = e.datasheetUrl;
  }
  return spec;
}

/** Drops malformed entries rather than trusting the JSON file. */
export function parseCatalog(raw: unknown): SensorSpec[] {
  const specs = (raw as { specs?: unknown } | null)?.specs;
  if (!Array.isArray(specs)) return [];

  const out: SensorSpec[] = [];
  const seen = new Set<string>();

  for (const entry of specs) {
    const spec = parseSpec(entry);
    if (!spec || seen.has(spec.id)) continue;
    seen.add(spec.id);
    out.push(spec);
  }

  return out;
}

/**
 * The catalogue entries on offer for a sensor of this type.
 *
 * An entry's `kind` is free text and a sensor's `type` is a register id, so the match is on the
 * id: an entry saying "radar" is offered to a radar. Entries whose kind names nothing stay out of
 * every list rather than clutter all of them — the way to reach one is to give it a kind that
 * means something.
 *
 * `keepId` is the entry already chosen, and it is always kept whatever its kind. Filtering it out
 * would leave the picker displaying a model its own list denies exists.
 */
export function modelsForType(
  catalog: SensorSpec[],
  type: string,
  keepId?: string | null,
): SensorSpec[] {
  return catalog.filter((c) => c.kind.trim().toLowerCase() === type || c.id === keepId);
}
