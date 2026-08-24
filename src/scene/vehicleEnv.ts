import * as THREE from 'three';

/**
 * The environment the vehicle's paint reflects.
 *
 * A specular highlight was tried first and is not this. A point highlight is one small hot spot
 * whose position depends on where a light happens to be; on a flat roof panel it reads as a
 * blemish that slides about as the camera moves. What a painted panel actually does is mirror
 * the room — bright above, dim below, a hard step at the horizon — so the sheen sweeps the panel
 * as your eye moves and the shape of the sweep tells you the shape of the panel. That is the
 * "light play", and it needs a picture to reflect rather than a lamp to catch.
 *
 * Built here rather than loaded: an HDRI would mean a network request, a licence and a megabyte,
 * for something that is three bands of grey-blue. Drawn on a canvas, then run through
 * `PMREMGenerator`, which pre-blurs it into the mip chain that lets `roughness` mean anything.
 *
 * One room per theme, built on first use and kept. A dark body wants a contrastier room than a
 * pale one: the same dim ground that gives navy its gloss drags a near-white panel down to grey,
 * because what the panel reflects *is* its colour wherever the paint is not diffuse.
 */
export type EnvTheme = 'light' | 'dark';

const cached = new Map<EnvTheme, THREE.Texture>();

/** Zenith, the fall to the horizon, the step below it, and the floor. */
const ROOMS: Record<EnvTheme, [string, string, string, string, string]> = {
  // Brighter throughout and a much lighter floor, so the reflection lifts a pale body instead of
  // greying it. Its job here is ambient fill, not gloss.
  light: ['#FFFFFF', '#F8FBFD', '#EDF3F9', '#D2DFEC', '#B6C8DA'],
  dark: ['#FFFFFF', '#E8F0F8', '#C6D6E6', '#6E7F94', '#3C4756'],
};

/** Equirectangular, so `u` is compass and `v` is up. Only `v` matters: the bands are horizontal. */
function gradientSource(theme: EnvTheme): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 8;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no 2d context for the vehicle environment');

  const [zenith, upper, horizon, below, floor] = ROOMS[theme];
  const g = ctx.createLinearGradient(0, 0, 0, canvas.height);
  // A soft fall to the horizon, then a step down to the ground. The step is what gives a panel
  // its edge: without it the sweep has no beginning and reads as a smudge.
  g.addColorStop(0.0, zenith);
  g.addColorStop(0.35, upper);
  g.addColorStop(0.49, horizon);
  g.addColorStop(0.51, below);
  g.addColorStop(1.0, floor);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const texture = new THREE.CanvasTexture(canvas);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function vehicleEnvironment(
  renderer: THREE.WebGLRenderer,
  theme: EnvTheme,
): THREE.Texture {
  const hit = cached.get(theme);
  if (hit) return hit;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const source = gradientSource(theme);
  const texture = pmrem.fromEquirectangular(source).texture;
  // Both are spent: the render target's texture is what survives, and it is now independent.
  source.dispose();
  pmrem.dispose();
  cached.set(theme, texture);
  return texture;
}
