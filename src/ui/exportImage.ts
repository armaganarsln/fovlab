/**
 * Exports the viewport as an image or document.
 *
 * The naive route — screenshotting the DOM — can only ever capture the WebGL canvas at its
 * on-screen pixel size and then upscale, so every "high resolution" export came out soft. Instead
 * we raise the renderer's pixel ratio for the capture, read the panes straight off the WebGL
 * canvas at that true resolution, and composite the annotations (dimension lines, labels, pane
 * separators) on top ourselves. That keeps the 3D crisp at any multiplier and lets the fonts
 * render from the page rather than a detached SVG.
 *
 * SVG is a genuine vector file, geometry included: the scene is re-rendered through `SVGRenderer`
 * one object at a time, so the drawing arrives as named, separable layers rather than one mass of
 * triangles. See `paneVector`.
 */

import { jsPDF } from 'jspdf';
import * as THREE from 'three';
import { triggerDownload } from '../store/persist';
import { SVGRenderer } from 'three-stdlib';
import { viewportRects, VIEW_NAMES, type ViewName } from '../core/viewport';
import type { Rect } from '../core/types';
import { useStore } from '../store/useStore';
import { getPaneScene, getSceneHandle } from '../scene/exportBridge';
import { AXIS_HINTS } from '../scene/views';
import { BACKGROUND, STAGE_DOM_ID } from '../scene/Stage';
import { MONO, PALETTE } from '../theme';

export type ExportFormat = 'png' | 'jpeg' | 'svg' | 'pdf';

/**
 * What every raster export is written at, rather than a number to be chosen.
 *
 * The renderer's pixel ratio is raised for the capture, so this is true resolution and not an
 * upscale: four is as sharp as the geometry gets and small enough to hold in memory at any window
 * size. A chooser here only ever offered three worse answers and a decision nobody wanted.
 */
export const EXPORT_SCALE = 4;
/** A single pane, or the whole four-up viewport. */
export type ExportTarget = ViewName | 'ALL';

export const EXPORT_FORMATS: Array<{ value: ExportFormat; label: string }> = [
  { value: 'png', label: 'PNG' },
  { value: 'jpeg', label: 'JPEG' },
  { value: 'svg', label: 'SVG' },
  { value: 'pdf', label: 'PDF' },
];

const LINE = PALETTE.slate;
const LABEL = PALETTE.slate;
const AXIS = 'rgba(0, 0, 0, 0.38)';
const SANS = 'Roboto, sans-serif';
const LABEL_PAD_X = 8;
const LABEL_PAD_Y = 6;
const LABEL_GAP = 8;

function stageHost(): HTMLElement {
  const host = document.getElementById(STAGE_DOM_ID);
  if (!host) throw new Error('The viewport is not on screen to export.');
  return host;
}

/**
 * The four-up tiling, always — never the maximised one.
 *
 * Safe because `stagedForExport` puts the layout back to four-up before anything is measured or
 * read. It was not safe before: with a pane filled, this returned the four quadrants while the
 * canvas held one pane, so asking for all four sliced that single pane into quarters and called
 * them TOP, FRONT, LEFT and ISO.
 */
function rectsOf(host: HTMLElement): Record<ViewName, Rect> {
  return viewportRects(host.clientWidth, host.clientHeight);
}

function targetRect(target: ExportTarget, host: HTMLElement): Rect {
  if (target === 'ALL') return { x: 0, y: 0, width: host.clientWidth, height: host.clientHeight };
  return rectsOf(host)[target];
}

/** The ortho panes whose dimension lines fall inside this target. ISO has none. */
function dimensionPanes(target: ExportTarget): ViewName[] {
  const all: ViewName[] = ['TOP', 'FRONT', 'LEFT'];
  if (target === 'ALL') return all;
  return all.includes(target) ? [target] : [];
}

function labelPanes(target: ExportTarget): ViewName[] {
  return target === 'ALL' ? VIEW_NAMES : [target];
}

/**
 * Waits until every pane has actually been drawn into the buffer `passes` more times.
 *
 * Counting animation frames is not the same claim and was the weaker one. A frame can pass with
 * no render in it — the tab throttled, the commit not yet made, the layout not yet measured — and
 * an export that has counted three of those reads a buffer that still holds whatever was there
 * before. Which, coming out of a maximised pane, is one pane's picture: crop the quadrant another
 * pane will occupy and the file is empty. `info.render.frame` counts real render calls, and a
 * `<View>` is one call each, so a full pass over the tiled layout is four of them.
 *
 * Bounded, because a browser that has stopped drawing altogether — a backgrounded tab — would
 * otherwise leave the export waiting for ever with the layout unmaximised and never put back.
 */
async function rendered(passes: number): Promise<void> {
  const { gl } = getSceneHandle();
  const wanted = gl.info.render.frame + passes * VIEW_NAMES.length;
  const deadline = performance.now() + 1500;
  while (gl.info.render.frame < wanted && performance.now() < deadline) await frames(1);
}

/** Raise the renderer to `scale`× CSS resolution, let it settle, then hand back a restore fn. */
async function renderAtScale(scale: number): Promise<{ gl: HTMLCanvasElement; restore: () => void }> {
  const handle = getSceneHandle();
  const host = stageHost();
  const previous = handle.getDpr();
  handle.setDpr(scale);

  // setDpr resizes the drawing buffer through a React effect, and the resize discards whatever the
  // buffer held. Wait for it to reach the new size, then for every pane to have drawn into it.
  const wanted = host.clientWidth * scale;
  const deadline = performance.now() + 1500;
  while (handle.gl.domElement.width < wanted - 1 && performance.now() < deadline) await frames(1);
  await rendered(1);

  return {
    gl: handle.gl.domElement,
    restore: () => handle.setDpr(previous),
  };
}

/** A 2D canvas holding just the background and the 3D, cropped to `rect`, at `scale`× resolution. */
function draw3D(rect: Rect, scale: number, gl: HTMLCanvasElement, host: HTMLElement): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = Math.round(rect.width * scale);
  out.height = Math.round(rect.height * scale);
  const ctx = out.getContext('2d');
  if (!ctx) throw new Error('The browser could not open a drawing surface.');

  ctx.fillStyle = BACKGROUND;
  ctx.fillRect(0, 0, out.width, out.height);

  // The WebGL buffer is the whole viewport at its own pixel ratio; map CSS coords into it.
  const bx = gl.width / host.clientWidth;
  const by = gl.height / host.clientHeight;
  ctx.drawImage(
    gl,
    rect.x * bx,
    rect.y * by,
    rect.width * bx,
    rect.height * by,
    0,
    0,
    out.width,
    out.height,
  );
  return out;
}

function rotationAngle(transform: string | null): number {
  const match = transform?.match(/rotate\(\s*([-\d.]+)/);
  return match ? parseFloat(match[1]) : 0;
}

function attrNum(el: Element, name: string, fallback = 0): number {
  const raw = el.getAttribute(name);
  const n = raw == null ? NaN : parseFloat(raw);
  return Number.isFinite(n) ? n : fallback;
}

/** Paint one pane's dimension lines and numbers into the composite. */
async function drawDimensions(
  ctx: CanvasRenderingContext2D,
  target: ExportTarget,
  rect: Rect,
  scale: number,
  host: HTMLElement,
): Promise<void> {
  const rects = rectsOf(host);
  for (const name of dimensionPanes(target)) {
    const svg = document.querySelector<SVGSVGElement>(`svg[data-pane="${name}"]`);
    if (!svg) continue;
    const paneR = rects[name];
    const ax = paneR.x - rect.x;
    const ay = paneR.y - rect.y;

    // Lines and ticks: draw the pane's SVG (text stripped) as a crisp vector image.
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.querySelectorAll('text').forEach((t) => t.remove());
    clone.setAttribute('width', String(paneR.width * scale));
    clone.setAttribute('height', String(paneR.height * scale));
    clone.setAttribute('viewBox', `0 0 ${paneR.width} ${paneR.height}`);
    const url =
      'data:image/svg+xml;charset=utf-8,' +
      encodeURIComponent(new XMLSerializer().serializeToString(clone));
    await new Promise<void>((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, ax * scale, ay * scale, paneR.width * scale, paneR.height * scale);
        resolve();
      };
      img.onerror = () => reject(new Error('A dimension layer failed to render.'));
      img.src = url;
    });

    // Numbers: redraw from the live SVG so they use the page's Roboto Mono, not a fallback.
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `${11.5 * scale}px ${MONO}`;
    ctx.lineJoin = 'round';
    svg.querySelectorAll('text').forEach((t) => {
      const x = attrNum(t, 'x');
      const y = attrNum(t, 'y');
      const dy = attrNum(t, 'dy');
      ctx.save();
      ctx.translate((ax + x) * scale, (ay + y) * scale);
      ctx.rotate((rotationAngle(t.getAttribute('transform')) * Math.PI) / 180);
      ctx.strokeStyle = BACKGROUND;
      ctx.lineWidth = 3 * scale;
      ctx.strokeText(t.textContent ?? '', 0, dy * scale);
      ctx.fillStyle = LINE;
      ctx.fillText(t.textContent ?? '', 0, dy * scale);
      ctx.restore();
    });
  }
}

interface Segment {
  text: string;
  mono: boolean;
  bold: boolean;
  fill: string;
}

/** The three runs of a pane label: its name, its scale readout, and the axis hint. */
function labelSegments(name: ViewName, paneWidth: number): Segment[] {
  const s = useStore.getState();
  const view = s.views[name];
  const scaleText =
    name === 'ISO'
      ? `d = ${s.views.ISO.distance.toFixed(1)} m`
      : `${(paneWidth / (view as { zoom: number }).zoom).toFixed(1)} m across`;
  return [
    { text: name, mono: false, bold: true, fill: LABEL },
    { text: scaleText, mono: true, bold: false, fill: LABEL },
    { text: AXIS_HINTS[name], mono: true, bold: false, fill: AXIS },
  ];
}

function segmentFont(seg: Segment, sizePx: number): string {
  return seg.mono ? `${sizePx}px ${MONO}` : `${seg.bold ? '700 ' : ''}${sizePx}px ${SANS}`;
}

function drawLabels(
  ctx: CanvasRenderingContext2D,
  target: ExportTarget,
  rect: Rect,
  scale: number,
  host: HTMLElement,
): void {
  const rects = rectsOf(host);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  for (const name of labelPanes(target)) {
    const paneR = rects[name];
    let x = (paneR.x - rect.x + LABEL_PAD_X) * scale;
    const y = (paneR.y - rect.y + LABEL_PAD_Y) * scale;
    for (const seg of labelSegments(name, paneR.width)) {
      ctx.font = segmentFont(seg, 11 * scale);
      try {
        ctx.letterSpacing = seg.bold ? `${scale}px` : '0px';
      } catch {
        // Older engines ignore letter spacing; the label still reads fine without it.
      }
      ctx.fillStyle = seg.fill;
      ctx.fillText(seg.text, x, y);
      x += ctx.measureText(seg.text).width + LABEL_GAP * scale;
    }
  }
  try {
    ctx.letterSpacing = '0px';
  } catch {
    /* no-op */
  }
}

function drawSeparators(
  ctx: CanvasRenderingContext2D,
  scale: number,
  host: HTMLElement,
  outW: number,
  outH: number,
): void {
  const rects = rectsOf(host);
  ctx.strokeStyle = PALETTE.grey;
  ctx.lineWidth = Math.max(1, Math.round(scale));
  const vx = rects.FRONT.x * scale;
  ctx.beginPath();
  ctx.moveTo(vx, 0);
  ctx.lineTo(vx, outH);
  ctx.stroke();
  const hy = rects.LEFT.y * scale;
  ctx.beginPath();
  ctx.moveTo(0, hy);
  ctx.lineTo(outW, hy);
  ctx.stroke();
}

/** The full raster composite: 3D, then every annotation on top. */
async function composeRaster(
  target: ExportTarget,
  scale: number,
  gl: HTMLCanvasElement,
  host: HTMLElement,
): Promise<HTMLCanvasElement> {
  const rect = targetRect(target, host);
  const out = draw3D(rect, scale, gl, host);
  const ctx = out.getContext('2d')!;
  if (target === 'ALL') drawSeparators(ctx, scale, host, out.width, out.height);
  await drawDimensions(ctx, target, rect, scale, host);
  drawLabels(ctx, target, rect, scale, host);
  return out;
}

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** A drawable leaf of the scene, with the name it will carry into the file. */
interface VectorPart {
  object: THREE.Object3D;
  label: string;
  /** False for a stencil mask: hidden with the rest, but never given a layer of its own. */
  paint: boolean;
}

/**
 * Every drawable in the pane, named by its path through the scene and ordered as it is painted.
 *
 * The names come from the `name` props on the scene components. The order comes from
 * `renderOrder`, which is the real stacking order on screen: every surface here has
 * `depthWrite: false`, so `layers.ts` alone decides what covers what, and reproducing that list
 * in document order reproduces the picture. `sort` is stable, so parts sharing a layer keep the
 * order the scene graph put them in.
 */
function vectorParts(scene: THREE.Object3D): VectorPart[] {
  const parts: VectorPart[] = [];

  const walk = (object: THREE.Object3D, path: string[]): void => {
    if (!object.visible) return;
    const trail = object.name ? [...path, object.name] : path;
    const material = (object as THREE.Mesh).material as THREE.Material | undefined;
    const drawable =
      (object as THREE.Mesh).isMesh ||
      (object as THREE.Line).isLine ||
      (object as THREE.Points).isPoints;
    if (drawable && material) {
      parts.push({
        object,
        label: trail.join(' / ') || object.type,
        /**
         * A mesh that writes no colour is a stencil mask, not a picture.
         *
         * `SVGRenderer` knows nothing about the stencil buffer, so it would paint the merged
         * coverage's mask as a solid shape over the layout — the mask being, by construction,
         * exactly the silhouette of everything it was meant to reveal. Listed all the same, and
         * only not painted: a part left off this list is never hidden either, and would then sit
         * in every other part's render instead of just its own.
         */
        paint: (material as { colorWrite?: boolean }).colorWrite !== false,
      });
    }
    for (const child of object.children) walk(child, trail);
  };

  walk(scene, []);
  return parts.sort((a, b) => a.object.renderOrder - b.object.renderOrder);
}

/**
 * Runs of triangles that share a style, welded into one shape.
 *
 * `SVGRenderer` emits a `<path>` per triangle. Left that way a fan of five hundred facets is five
 * hundred objects in Figma with nothing joining them, and every shared edge shows as a hairline
 * where two translucent fills meet. Consecutive paths with identical styling are the same
 * surface, so their subpaths are concatenated into a single `<path>`: one shape to select, one
 * fill to change, and no seams.
 *
 * Only *consecutive* ones, because the renderer has already sorted them back to front and
 * reordering across a style change would put the wrong facet on top. Anything that is not a
 * plainly styled path passes through as it came.
 */
/**
 * Rewrites every triangle in `d` to wind the same way round.
 *
 * Welding is what makes this necessary. A double-sided volume is drawn from both its near and its
 * far surface, and those project onto one another with opposite winding — so in a single path,
 * where SVG's default `nonzero` rule adds the windings up, they cancel to zero and the shape
 * comes out hollow. A fan exported as an unfilled wireframe of its own facets is what that looks
 * like. Wound the same way, an overlap counts two rather than nothing, and the run fills as the
 * one flat silhouette it is meant to be.
 */
function sameWinding(d: string): string {
  return d.replace(/M([-0-9.,L]+)z/g, (whole, body: string) => {
    const points = body.split('L').map((p) => p.split(',').map(Number));
    if (points.length < 3 || points.some((p) => p.length !== 2 || p.some((n) => !isFinite(n)))) {
      return whole;
    }
    let twiceArea = 0;
    for (let i = 0; i < points.length; i++) {
      const [x1, y1] = points[i];
      const [x2, y2] = points[(i + 1) % points.length];
      twiceArea += x1 * y2 - x2 * y1;
    }
    if (twiceArea >= 0) return whole;
    // Reversed about the first point, so the subpath still starts where it started.
    const flipped = [points[0], ...points.slice(1).reverse()];
    return `M${flipped.map((p) => p.join(',')).join('L')}z`;
  });
}

function weldPaths(nodes: string[]): string {
  const out: string[] = [];
  let d = '';
  let style = '';

  const flush = () => {
    if (d) out.push(`<path d="${d}" style="${style}"/>`);
    d = '';
  };

  for (const node of nodes) {
    /**
     * Read attribute by attribute rather than matching the tag whole.
     *
     * `XMLSerializer` writes an `xmlns` onto every element it is given — redundant inside the
     * `<svg>` these end up in, and enough to defeat a pattern that expected `d` and `style` and
     * nothing else. Dropped here, along with any other attribute the renderer did not use, since
     * a path that carries something we did not read is one we must not rewrite.
     */
    const rest = node
      .replace(/^<path\b/, '')
      .replace(/\/>$/, '')
      .replace(/\s*(?:xmlns|d|style)="[^"]*"/g, '')
      .trim();
    const dAttr = /\sd="([^"]*)"/.exec(node);
    const styleAttr = /\sstyle="([^"]*)"/.exec(node);

    if (rest !== '' || !dAttr || !styleAttr) {
      flush();
      out.push(node);
      continue;
    }
    if (styleAttr[1] !== style) flush();
    style = styleAttr[1];
    d += sameWinding(dAttr[1]);
  }
  flush();
  return out.join('');
}

/**
 * Re-render one pane's scene as vector shapes, in coordinates centred on the pane.
 *
 * One pass per object rather than one for the whole scene. A single pass hands back an
 * undifferentiated heap of triangles — depth-sorted, so even the heap is in the wrong order for
 * a scene that stacks by `renderOrder` — and there is no way to tell afterwards which facet
 * belonged to which thing. Rendering each object alone keeps `SVGRenderer`'s depth sorting
 * *within* an object, where it is wanted, and lets us name the result and stack the parts
 * ourselves, which is where it was wrong.
 */
function paneVector(name: ViewName, width: number, height: number): string {
  const entry = getPaneScene(name);
  if (!entry) return '';

  const renderer = new SVGRenderer();
  renderer.setSize(width, height);
  // Keep straight edges straight once coordinates are rounded to the SVG.
  (renderer as unknown as { setPrecision?: (n: number) => void }).setPrecision?.(3);
  entry.camera.updateMatrixWorld();

  const parts = vectorParts(entry.scene);
  const hidden = parts.map((p) => p.object);
  const out: string[] = [];
  /**
   * Serialised as XML, never as `innerHTML`.
   *
   * An SVG element's `innerHTML` is serialised by the *HTML* rules, which leave `<path>` open.
   * Inside a page the parser forgives it; a `.svg` file is XML, and every reader that respects
   * that — Chrome, Illustrator, librsvg — refuses to open the file at the first one.
   */
  const xml = new XMLSerializer();

  try {
    for (const part of parts) {
      if (!part.paint) continue;
      for (const o of hidden) o.visible = o === part.object;
      renderer.render(entry.scene, entry.camera);
      const body = weldPaths(
        Array.from(renderer.domElement.childNodes).map((n) => xml.serializeToString(n)),
      );
      /**
       * The name twice, because editors do not agree on where to read it.
       *
       * An XML `id` may hold no spaces and no slash, so the readable form goes in `data-name` —
       * which is the attribute Figma writes names into and reads them back from — and `id` gets a
       * legal token that still says the same thing.
       */
      if (body.trim()) {
        const id = part.label.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
        out.push(`<g id="${esc(id)}" data-name="${esc(part.label)}">${body}</g>`);
      }
    }
  } finally {
    // The scene on screen is the same scene. Whatever happened, it gets all of itself back.
    for (const o of hidden) o.visible = true;
  }

  return out.join('');
}

/** A fully vector SVG: each pane's geometry as editable shapes, plus the vector annotations. */
function buildVectorSvg(target: ExportTarget, rect: Rect, host: HTMLElement): string {
  const rects = rectsOf(host);
  const panes = target === 'ALL' ? VIEW_NAMES : [target as ViewName];
  const clips: string[] = [];
  const bodies: string[] = [];

  for (const name of panes) {
    const paneR = target === 'ALL' ? rects[name] : rect;
    const offX = paneR.x - rect.x;
    const offY = paneR.y - rect.y;
    const geometry = paneVector(name, paneR.width, paneR.height);
    const id = `clip-${name}`;
    // The outer group clips to the pane so nothing bleeds into a neighbour; the inner group moves
    // the pane-centred coordinates SVGRenderer emits to where the pane sits.
    clips.push(
      `<clipPath id="${id}"><rect x="${offX}" y="${offY}" width="${paneR.width}" height="${paneR.height}"/></clipPath>`,
    );
    bodies.push(
      `<g clip-path="url(#${id})"><g transform="translate(${offX + paneR.width / 2} ${offY + paneR.height / 2})">${geometry}</g></g>`,
    );
  }

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${rect.width}" height="${rect.height}" ` +
    `viewBox="0 0 ${rect.width} ${rect.height}">` +
    `<defs>${clips.join('')}</defs>` +
    `<rect width="${rect.width}" height="${rect.height}" fill="${BACKGROUND}"/>` +
    bodies.join('') +
    overlaySvg(target, rect, host) +
    `</svg>`
  );
}

/** Vector annotations for the SVG export, in CSS coordinates relative to the crop. */
function overlaySvg(target: ExportTarget, rect: Rect, host: HTMLElement): string {
  const rects = rectsOf(host);
  let out = '';

  if (target === 'ALL') {
    const vx = rects.FRONT.x;
    const hy = rects.LEFT.y;
    out +=
      `<line x1="${vx}" y1="0" x2="${vx}" y2="${rect.height}" stroke="${PALETTE.grey}"/>` +
      `<line x1="0" y1="${hy}" x2="${rect.width}" y2="${hy}" stroke="${PALETTE.grey}"/>`;
  }

  for (const name of dimensionPanes(target)) {
    const svg = document.querySelector<SVGSVGElement>(`svg[data-pane="${name}"]`);
    if (!svg) continue;
    const paneR = rects[name];
    const inner = Array.from(svg.childNodes)
      .map((n) => new XMLSerializer().serializeToString(n))
      .join('');
    out += `<g transform="translate(${paneR.x - rect.x} ${paneR.y - rect.y})">${inner}</g>`;
  }

  for (const name of labelPanes(target)) {
    const paneR = rects[name];
    const x = paneR.x - rect.x + LABEL_PAD_X;
    const y = paneR.y - rect.y + LABEL_PAD_Y + 10;
    // One text element with a tspan per run, so the browser advances between runs itself rather
    // than us measuring web-font widths off-screen (which came out too tight).
    const runs = labelSegments(name, paneR.width)
      .map((seg, i) => {
        const family = seg.mono ? MONO : SANS;
        const weight = seg.bold ? ' font-weight="700"' : '';
        const spacing = seg.bold ? ' letter-spacing="1"' : '';
        const dx = i === 0 ? '' : ` dx="${LABEL_GAP}"`;
        return `<tspan${dx} font-family="${esc(family)}"${weight}${spacing} fill="${seg.fill}">${esc(seg.text)}</tspan>`;
      })
      .join('');
    out += `<text x="${x}" y="${y}" font-size="11">${runs}</text>`;
  }
  return out;
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('The browser could not encode the image.'))),
      type,
      quality,
    );
  });
}

function baseName(target: ExportTarget): string {
  return target === 'ALL' ? 'fovlab-all-views' : `fovlab-${target.toLowerCase()}`;
}

/** The pixel size a capture of `target` at `scale`× would produce — shown in the dialog. */
export function outputSize(
  target: ExportTarget,
  scale: number = EXPORT_SCALE,
): { width: number; height: number } | null {
  const host = document.getElementById(STAGE_DOM_ID);
  if (!host || host.clientWidth === 0) return null;
  const rect = targetRect(target, host);
  return { width: Math.round(rect.width * scale), height: Math.round(rect.height * scale) };
}

/**
 * Waits for the renderer to have drawn `count` more frames — or for a moment to pass, whichever
 * lands first.
 *
 * The timeout is not belt and braces. A browser stops serving `requestAnimationFrame` to a page
 * it does not consider visible, so an export begun and then left in a background tab would sit
 * here for ever with the layout unmaximised and never put back. Sixteen milliseconds a frame is
 * what a drawing browser gives anyway; a stalled one gets the same answer a little late.
 */
function frames(count: number): Promise<void> {
  return new Promise((resolve) => {
    let left = count;
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, 40 * count + 60);
    const tick = () => (left-- > 0 ? requestAnimationFrame(tick) : done());
    requestAnimationFrame(tick);
  });
}

/**
 * Puts the viewport into the state the file should show, runs the capture, and puts it back.
 *
 * An export used to photograph whatever happened to be on screen: half a vehicle if the last pan
 * had pushed it off, a close-up if the last scroll had zoomed in, the wrong panes entirely if one
 * was filled. The file is a document about the layout, not about where somebody had scrolled to,
 * so it is taken from a known state — four panes, each fitted, exactly as pressing F would leave
 * them.
 *
 * The state is restored afterwards, so asking for a picture does not move the work. Both changes
 * need frames to reach the renderer: React has to commit the new views and three has to draw
 * them, and the buffer is only read once it has.
 */
async function stagedForExport<T>(run: () => Promise<T>): Promise<T> {
  const before = useStore.getState();
  const maximized = before.maximizedView;
  const views = before.views;

  // Set directly rather than through `restoreLayout`, which also dismisses the pane hint — an
  // export should not be the thing that decides a note has been read.
  if (maximized !== null) useStore.setState({ maximizedView: null });
  useStore.getState().requestFit();
  /**
   * The panes have to exist before they can be drawn, and while one was maximised the other three
   * were not mounted at all — `viewportRects` gives them an empty rect and `Stage` renders none.
   * Each registers itself as it mounts, so that is the thing to wait for rather than a count of
   * frames, and only then is there anything for `rendered` to wait on.
   */
  const ready = performance.now() + 1500;
  while (!VIEW_NAMES.every((v) => getPaneScene(v)) && performance.now() < ready) await frames(1);
  // One more, so the refit those panes were asked for is committed onto their cameras. Nothing
  // waits for it to be *drawn* here: raising the pixel ratio next discards the buffer anyway, and
  // `renderAtScale` waits for every pane to draw into the one that is actually read.
  await frames(1);

  try {
    return await run();
  } finally {
    useStore.setState({ maximizedView: maximized, views });
    await frames(1);
  }
}

/** Fit the panes, capture `target`, hand the user a file in `format`, and put the view back. */
export async function exportViewport(
  format: ExportFormat,
  target: ExportTarget,
  scale: number = EXPORT_SCALE,
): Promise<void> {
  return stagedForExport(() => captureViewport(format, target, scale));
}

async function captureViewport(
  format: ExportFormat,
  target: ExportTarget,
  scale: number,
): Promise<void> {
  const host = stageHost();
  const rect = targetRect(target, host);
  const name = baseName(target);

  // SVG is resolution-independent vector, so it never touches the WebGL buffer or the pixel ratio.
  if (format === 'svg') {
    triggerDownload(new Blob([buildVectorSvg(target, rect, host)], { type: 'image/svg+xml' }), `${name}.svg`);
    return;
  }

  const { gl, restore } = await renderAtScale(scale);
  try {
    const canvas = await composeRaster(target, scale, gl, host);
    if (format === 'png') {
      triggerDownload(await canvasToBlob(canvas, 'image/png'), `${name}.png`);
    } else if (format === 'jpeg') {
      triggerDownload(await canvasToBlob(canvas, 'image/jpeg', 0.95), `${name}.jpg`);
    } else {
      const dataUrl = canvas.toDataURL('image/png');
      const orientation = canvas.width >= canvas.height ? 'landscape' : 'portrait';
      const pdf = new jsPDF({ orientation, unit: 'px', format: [canvas.width, canvas.height] });
      pdf.addImage(dataUrl, 'PNG', 0, 0, canvas.width, canvas.height);
      pdf.save(`${name}.pdf`);
    }
  } finally {
    restore();
  }
}
