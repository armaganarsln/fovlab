import { describe, expect, it } from 'vitest';
import { DEFAULT_FOV, describeFov, effectiveSpec, isInherited, modelsForType, parseCatalog, splitModel } from '../catalog';
import { clampFov, clampRange, clampSpec, FOV_MIN, HFOV_MAX, RANGE_MIN } from '../frustum';
import type { SensorInstance, SensorSpec } from '../types';
import shippedCatalog from '../../data/sensors.json';

const catalog: SensorSpec[] = [
  {
    id: 'generic-corner-radar',
    kind: 'radar',
    manufacturer: 'Generic',
    model: 'Corner radar',
    hfov: 150,
    vfov: 20,
    range: 80,
    verified: true,
  },
];

function instance(patch: Partial<SensorInstance> = {}): SensorInstance {
  return {
    id: 's1',
    name: 'FRONT LEFT CORNER',
    type: 'camera',
    specId: null,
    color: '#6750A4',
    visible: true,
    pose: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 },
    ...patch,
  };
}

describe('spec resolution', () => {
  it('falls back to the default when there is no spec and no custom block', () => {
    expect(effectiveSpec(instance(), catalog)).toEqual(DEFAULT_FOV);
  });

  it('inherits every field from the catalogue spec', () => {
    const inst = instance({ specId: 'generic-corner-radar' });
    expect(effectiveSpec(inst, catalog)).toEqual({ hfov: 150, vfov: 20, range: 80 });
  });

  it('leaves the other fields inherited when one is overridden', () => {
    const inst = instance({ specId: 'generic-corner-radar', override: { range: 40 } });
    expect(effectiveSpec(inst, catalog)).toEqual({ hfov: 150, vfov: 20, range: 40 });
    expect(isInherited(inst, 'range')).toBe(false);
    expect(isInherited(inst, 'hfov')).toBe(true);
    expect(isInherited(inst, 'vfov')).toBe(true);
  });

  it('uses the custom block for a fully custom instance', () => {
    const inst = instance({ custom: { hfov: 33, vfov: 22, range: 11 } });
    expect(effectiveSpec(inst, catalog)).toEqual({ hfov: 33, vfov: 22, range: 11 });
    expect(isInherited(inst, 'hfov')).toBe(false);
  });

  it('falls back to the default when the spec id is missing from the catalogue', () => {
    expect(effectiveSpec(instance({ specId: 'gone' }), catalog)).toEqual(DEFAULT_FOV);
  });

  it('summarises a spec for the list row', () => {
    expect(describeFov({ hfov: 120, vfov: 40, range: 20 })).toBe('120°×40° 20m');
  });
});

describe('clamping', () => {
  it('allows any real field, since the angular sweep has no tangent to keep finite', () => {
    expect(clampFov(180)).toBe(180);
    expect(clampFov(190)).toBe(190);
    expect(clampFov(400)).toBe(HFOV_MAX);
    expect(clampFov(0)).toBe(FOV_MIN);
    expect(clampFov(-10)).toBe(FOV_MIN);
    expect(clampFov(Number.NaN)).toBe(FOV_MIN);
  });

  it('keeps range positive', () => {
    expect(clampRange(0)).toBe(RANGE_MIN);
    expect(clampRange(-5)).toBe(RANGE_MIN);
    expect(clampRange(12)).toBe(12);
  });
});

describe('parseCatalog', () => {
  it('drops malformed and duplicate entries', () => {
    const parsed = parseCatalog({
      version: 1,
      specs: [
        catalog[0],
        { ...catalog[0] }, // duplicate id
        { id: 'no-kind', manufacturer: 'x', model: 'y', hfov: 1, vfov: 1, range: 1 },
        { id: 'bad-fov', kind: 'camera', manufacturer: 'x', model: 'y', hfov: '90' },
        null,
      ],
    });
    expect(parsed.map((s) => s.id)).toEqual(['generic-corner-radar']);
  });

  it('treats a missing verified flag as unverified', () => {
    const parsed = parseCatalog({
      specs: [{ id: 'a', kind: 'camera', manufacturer: 'm', model: 'n', hfov: 90, vfov: 60, range: 10 }],
    });
    expect(parsed[0].verified).toBe(false);
  });

  it('returns an empty catalogue for junk input', () => {
    expect(parseCatalog(null)).toEqual([]);
    expect(parseCatalog({ specs: 'nope' })).toEqual([]);
  });
});

describe('the shipped catalogue file', () => {
  const specs = parseCatalog(shippedCatalog);

  it('parses every entry', () => {
    expect(specs).toHaveLength(
      (shippedCatalog as { specs: unknown[] }).specs.length,
    );
  });

  it('has a unique id per entry', () => {
    expect(new Set(specs.map((s) => s.id)).size).toBe(specs.length);
  });

  /**
   * The rule the file's own note states, as a test rather than as a hope. A product entry is a
   * claim about somebody's hardware: it is either checked against their datasheet and says where
   * that datasheet is, or it is flagged and says nothing.
   */
  it('backs every product entry with a datasheet, and flags any that is not', () => {
    for (const s of specs.filter((x) => !x.id.startsWith('generic-'))) {
      if (s.verified) expect(s.datasheetUrl, s.id).toMatch(/^https?:\/\//);
      else expect(s.datasheetUrl, s.id).toBeUndefined();
    }
  });

  it('draws a wide lens at its datasheet figure, not at a clamped stand-in', () => {
    const widest = specs.reduce((a, b) => (b.hfov > a.hfov ? b : a));
    expect(widest.hfov).toBeGreaterThan(180); // what the engineer looked up
    expect(clampSpec(widest).hfov).toBe(widest.hfov); // and what gets swept
  });

  /**
   * A camera's vertical field is worked out from its sensor, so the sensor has to be there. See
   * the file's note for the two formulas and why neither is an invention.
   */
  it('gives every camera the resolution its vertical field was derived from', () => {
    for (const s of specs.filter((x) => x.kind === 'camera' && !x.id.startsWith('generic-'))) {
      expect(s.resolution, s.id).toBeDefined();
      expect(s.vfov, s.id).toBeGreaterThan(0);
      expect(s.vfov, s.id).toBeLessThan(s.hfov);
    }
  });

  it('ships every generic entry verified, since they are definitional', () => {
    for (const s of specs.filter((x) => x.id.startsWith('generic-'))) {
      expect(s.verified).toBe(true);
    }
  });
});

describe('splitting a part number', () => {
  it('takes the family off the front and leaves the variant', () => {
    expect(splitModel('AC-IMX490-H30')).toEqual({ stem: 'AC-IMX490', variant: 'H30' });
    expect(splitModel('AC-ISX031-H190')).toEqual({ stem: 'AC-ISX031', variant: 'H190' });
  });

  it('leaves a name with nothing to split alone', () => {
    for (const name of ['Surround camera 120°', 'OT128', '', '-lead', 'trail-']) {
      expect(splitModel(name), name).toEqual({ stem: name, variant: null });
    }
  });

  it('finds a shared stem where the shipped catalogue has one', () => {
    const specs = parseCatalog(shippedCatalog);
    const stems = new Set(specs.map((s) => splitModel(s.model).stem));
    // Several families of lens variants, so the stem is worth splitting off.
    expect(stems.size).toBeLessThan(specs.length);
    // And a name with no family in it keeps all of itself.
    expect(splitModel('Robin W').variant).toBeNull();
  });
});

describe('models offered for a sensor type', () => {
  const shipped = parseCatalog(shippedCatalog);

  it('offers a type only what that type is', () => {
    const cameras = modelsForType(shipped, 'camera');
    expect(cameras.length).toBeGreaterThan(0);
    expect(cameras.every((c) => c.kind === 'camera')).toBe(true);

    /*
      By the kind on the entry, not by a list of ids written down here. The catalogue grows; a
      test that names its contents fails on every entry added and says nothing about the filter.
    */
    for (const type of ['radar', 'lidar', 'ultrasonic'] as const) {
      const offered = modelsForType(shipped, type);
      expect(offered.every((o) => o.kind === type), type).toBe(true);
      expect(offered.length, type).toBe(shipped.filter((s) => s.kind === type).length);
    }
    expect(modelsForType(shipped, 'lidar').length).toBeGreaterThan(1);
  });

  it('offers nothing to a type nothing is', () => {
    expect(modelsForType(shipped, 'thermal camera')).toEqual([]);
  });

  /**
   * Otherwise the picker shows a model its own list denies exists, and the next keystroke in the
   * box clears the sensor's spec.
   */
  it('keeps whatever is already chosen, whatever kind it is', () => {
    const lidars = modelsForType(shipped, 'lidar');
    const offered = modelsForType(shipped, 'lidar', 'generic-corner-radar');
    // Every lidar, and the radar that was already on the sensor.
    expect(offered).toHaveLength(lidars.length + 1);
    expect(offered.map((o) => o.id)).toContain('generic-corner-radar');
  });

  it('matches on the id, so casing and stray space in a kind do not hide an entry', () => {
    const odd = parseCatalog({
      specs: [
        { id: 'a', kind: '  Radar ', manufacturer: 'm', model: 'n', hfov: 90, vfov: 10, range: 50 },
      ],
    });
    expect(modelsForType(odd, 'radar').map((o) => o.id)).toEqual(['a']);
  });
});
