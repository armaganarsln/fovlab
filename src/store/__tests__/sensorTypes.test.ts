/**
 * The sensor type register: four that ship, plus whatever this person adds.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { toSensorTypeId } from '../../core/types';
import { sanitizeUserTypes } from '../persist';
import { BUILTIN_TYPES, sensorTypeColor, sensorTypeList, useStore } from '../useStore';

const memoryStorage = () => {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
  } as unknown as Storage;
};

describe('sensor types', () => {
  beforeEach(() => {
    globalThis.localStorage = memoryStorage();
    useStore.setState({ userTypes: [] });
  });

  it('ships four, and they come first', () => {
    expect(BUILTIN_TYPES.map((t) => t.id)).toEqual(['camera', 'lidar', 'radar', 'ultrasonic']);
    expect(sensorTypeList([]).map((t) => t.id)).toEqual(BUILTIN_TYPES.map((t) => t.id));
  });

  it('adds one, and gives it a colour no other type is using', () => {
    const id = useStore.getState().addUserType('Thermal camera');
    expect(id).toBe('thermal camera');

    const added = useStore.getState().userTypes;
    expect(added).toHaveLength(1);
    expect(added[0].label).toBe('Thermal camera');
    expect(BUILTIN_TYPES.map((t) => t.color)).not.toContain(added[0].color);
  });

  it('gives each new type a colour of its own', () => {
    for (const name of ['Thermal', 'Odometer', 'GNSS', 'Infrared']) {
      useStore.getState().addUserType(name);
    }
    const colors = useStore.getState().userTypes.map((t) => t.color);
    expect(new Set(colors).size).toBe(colors.length);
  });

  /** Two types called "thermal" would be one type wearing two colours. */
  it('names an existing type rather than making a second of it', () => {
    const first = useStore.getState().addUserType('Thermal');
    const again = useStore.getState().addUserType('  THERMAL  ');
    expect(again).toBe(first);
    expect(useStore.getState().userTypes).toHaveLength(1);
  });

  it('will not shadow a built-in', () => {
    useStore.getState().addUserType('Camera');
    expect(useStore.getState().userTypes).toHaveLength(0);
  });

  it('survives a reload', () => {
    useStore.getState().addUserType('Thermal camera');
    const stored = localStorage.getItem('sensor-fov.types.v1');
    expect(stored).toBeTruthy();
    expect(sanitizeUserTypes(JSON.parse(stored!))).toEqual(useStore.getState().userTypes);
  });

  it('drops stored junk rather than trusting it', () => {
    expect(
      sanitizeUserTypes([
        { id: 'ok', label: 'Ok', color: '#123456' },
        { id: 'camera', label: 'Shadow', color: '#123456' }, // shadows a built-in
        { id: 'ok', label: 'Twice', color: '#654321' }, // duplicate id
        { id: 'nocolour', label: 'No colour' },
        { id: 'BAD CASE', label: 'x', color: '#123456' },
        null,
        'nonsense',
      ]).map((t) => t.id),
    ).toEqual(['ok']);
  });

  it('colours an unknown type neutrally rather than wrongly', () => {
    expect(sensorTypeColor('camera', [])).toBe(BUILTIN_TYPES[0].color);
    const unknown = sensorTypeColor('thermal camera', []);
    expect(BUILTIN_TYPES.map((t) => t.color)).not.toContain(unknown);
  });

  it('slugs a name the same way everywhere', () => {
    expect(toSensorTypeId('  Thermal   Camera ')).toBe('thermal camera');
    expect(toSensorTypeId('RADAR')).toBe('radar');
  });
});
