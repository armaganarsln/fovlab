import Box from '@mui/material/Box';
import type { BlindSector } from '../core/types';
import { PALETTE } from '../theme';

/**
 * Teal for covered, amber for blind.
 *
 * Not red against blue. Red is this app's colour for *destroying* something — the bins, the
 * clear-all — and spending it on ground a sensor merely does not reach put a panel in alarm
 * before anything was wrong. Amber is what the app already uses to mean look here: the unverified
 * chip, the blind-gap readout. Teal carries the settled half without being the blue that means an
 * action everywhere else.
 *
 * Saturated, because the tints that replaced the alarm went so quiet the ring stopped being the
 * first thing read in the panel — which is the whole of what it is for. The pair separates in
 * hue and in brightness, and avoids the red-and-green axis the common colour deficiencies sit on.
 */
const COVERED = '#2E9E8F';
const BLIND = '#E8952E';

const SIZE = 92;
const R = 34;
const C = SIZE / 2;

/**
 * Where a bearing lands on screen.
 *
 * Oriented like the TOP pane, because that is where the same sectors are shaded: forward is up
 * and bearings climb anticlockwise, since +Y is left. SVG's y grows downward, so the sine is
 * negated and an anticlockwise arc is drawn with the sweep flag clear.
 */
function point(deg: number, r: number): [number, number] {
  const t = ((90 + deg) * Math.PI) / 180;
  return [C + r * Math.cos(t), C - r * Math.sin(t)];
}

function arc(from: number, to: number, r: number): string {
  const [x0, y0] = point(from, r);
  const [x1, y1] = point(to, r);
  const large = to - from > 180 ? 1 : 0;
  return `M ${x0} ${y0} A ${r} ${r} 0 ${large} 0 ${x1} ${y1}`;
}

/**
 * The ring of azimuth around the vehicle, covered in blue and blind in red.
 *
 * It replaced a pair of numbers per gap — a bearing range and a width — that said the same thing
 * twice and neither of which said *where*. A gap is a direction, and a direction is read off a
 * circle faster than off any pair of figures.
 */
export default function AzimuthRing({ blind }: { blind: BlindSector[] }) {
  // A single run that closes on itself: two arc endpoints would land on each other and vanish.
  const whole = blind.length === 1 && blind[0].endDeg - blind[0].startDeg >= 359.9;

  return (
    <Box sx={{ flexShrink: 0, lineHeight: 0 }}>
      <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden>
        <circle cx={C} cy={C} r={R} fill="none" stroke={COVERED} strokeWidth={9} />
        {whole ? (
          <circle cx={C} cy={C} r={R} fill="none" stroke={BLIND} strokeWidth={9} />
        ) : (
          blind.map((run) => (
            <path
              key={`${run.startDeg},${run.endDeg}`}
              d={arc(run.startDeg, run.endDeg, R)}
              fill="none"
              stroke={BLIND}
              strokeWidth={9}
            />
          ))
        )}
        {/* Which way the vehicle faces, so the ring reads without a caption. */}
        <path
          d={`M ${C} ${C - 13} L ${C - 5} ${C + 6} L ${C} ${C + 2} L ${C + 5} ${C + 6} Z`}
          fill={PALETTE.slate}
        />
      </svg>
    </Box>
  );
}
