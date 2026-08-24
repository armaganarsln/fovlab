import Box from '@mui/material/Box';
import Checkbox from '@mui/material/Checkbox';
import CircularProgress from '@mui/material/CircularProgress';
import FormControlLabel from '@mui/material/FormControlLabel';
import Typography from '@mui/material/Typography';
import Divider from '@mui/material/Divider';
import Tooltip from '@mui/material/Tooltip';
import { BLIND_RADIUS, SECTOR_COUNT, SECTOR_DEG } from '../core/coverage';
import type { Redundancy } from '../core/coverage';
import type { BlindSector } from '../core/types';
import { useStore } from '../store/useStore';
import AzimuthRing from './AzimuthRing';
import { Panel, Readout } from './Panel';
import { MONO } from '../theme';

/** Where a bearing points, in words. 0 is forward, + is left. */
function bearingName(deg: number): string {
  const a = ((((deg + 180) % 360) + 360) % 360) - 180;
  if (Math.abs(a) <= 22.5) return 'front';
  if (a > 22.5 && a < 67.5) return 'front left';
  if (a >= 67.5 && a <= 112.5) return 'left';
  if (a > 112.5 && a < 157.5) return 'rear left';
  if (Math.abs(a) >= 157.5) return 'rear';
  if (a < -22.5 && a > -67.5) return 'front right';
  if (a <= -67.5 && a >= -112.5) return 'right';
  return 'rear right';
}

function describe(run: BlindSector): string {
  const mid = (run.startDeg + run.endDeg) / 2;
  return bearingName(mid);
}

/**
 * The three ways a bearing can be covered, as one bar.
 *
 * A percentage says how much is covered and hides the question a safety case actually asks: by
 * how many. A layout can be a hundred percent covered and have no second opinion anywhere, and
 * then one dead sensor is a dark sector. Three lengths, in the order they are worth having.
 */
function RedundancyBar({ blind, single, multiple }: Redundancy) {
  const parts = [
    { n: multiple, color: 'success.main', label: '2+ sensors' },
    { n: single, color: 'primary.main', label: 'single' },
    { n: blind, color: 'error.main', label: 'blind' },
  ];

  /**
   * What the bar divides, and why the split is worth drawing at all.
   *
   * Three counts appearing under a percentage explain nothing on their own: neither what is being
   * counted — bearings, not sensors, not area — nor why two is a different answer from one. Both
   * belong on the thing itself, one hover away, rather than in a manual nobody has.
   */
  return (
    <Tooltip
      placement="top"
      enterDelay={200}
      title={
        `The ${SECTOR_COUNT} bearings around the vehicle, ${SECTOR_DEG}° each, counted by how many ` +
        `sensors reach into them within ${BLIND_RADIUS} m of the body. A bearing held by one sensor ` +
        `goes dark if that sensor fails or something parks in front of it; one held by two has a ` +
        `second opinion.`
      }
    >
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75, cursor: 'help' }}>
        <Box sx={{ display: 'flex', height: 6, borderRadius: 3, overflow: 'hidden', bgcolor: 'divider' }}>
          {parts.map((p) => (
            <Box key={p.label} sx={{ flexGrow: p.n, bgcolor: p.color, transition: 'flex-grow 120ms' }} />
          ))}
        </Box>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.25 }}>
          {parts.map((p) => (
            <Box key={p.label} sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
              <Box sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: p.color }} />
              <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                {p.label} {p.n}/{SECTOR_COUNT}
              </Typography>
            </Box>
          ))}
        </Box>
      </Box>
    </Tooltip>
  );
}

export default function CoverageReport() {
  const report = useStore((s) => s.blindReport);
  const stale = useStore((s) => s.blindReportStale);
  const sensors = useStore((s) => s.sensors);
  const sensorCount = useStore((s) => s.sensors.filter((x) => x.visible).length);
  const footprints = useStore((s) => s.footprints);
  const display = useStore((s) => s.display);
  const setDisplay = useStore((s) => s.setDisplay);

  return (
    <Panel
      title="Coverage"
      defaultExpanded={false}
      action={stale ? <CircularProgress size={12} thickness={6} /> : undefined}
    >
      {sensorCount === 0 ? (
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          Add a sensor to see where the coverage stops.
        </Typography>
      ) : !report ? (
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          Measuring…
        </Typography>
      ) : (
        <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5 }}>
          <AzimuthRing blind={report.blind} />

          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, minWidth: 0, flexGrow: 1 }}>
            {/*
              One figure, then where the gaps are. The panel used to give each gap a bearing range
              *and* a width — the same fact twice, in two number formats, and neither of them
              saying where. The ring says where; a line each says how much.
            */}
            <Readout
              label={`Covered within ${BLIND_RADIUS} m`}
              value={`${Math.round((1 - report.blindFraction) * 100)}%`}
              color={report.blindFraction === 0 ? 'success.main' : undefined}
            />

            {report.blind.length === 0 ? (
              <Typography variant="body2" sx={{ color: 'success.main' }}>
                No gaps.
              </Typography>
            ) : (
              report.blind.map((run) => (
                <Box
                  key={`${run.startDeg},${run.endDeg}`}
                  // The exact bearings, one hover away rather than on the line competing with the
                  // words. Precision is wanted when aiming a sensor at the gap, not while reading.
                  title={`${run.startDeg.toFixed(0)}° to ${run.endDeg.toFixed(0)}°`}
                  sx={{ display: 'flex', justifyContent: 'space-between', gap: 1 }}
                >
                  {/*
                    The ring's amber, not red: one colour to a meaning. `warning.dark` rather than
                    `warning.main`, because the ring can carry a tone at nine pixels thick that
                    text at thirteen cannot.
                  */}
                  <Typography variant="body2" sx={{ color: 'warning.dark' }}>
                    {describe(run)}
                  </Typography>
                  <Typography
                    sx={{ fontFamily: MONO, fontSize: 12.5, color: 'text.secondary' }}
                  >
                    {(run.endDeg - run.startDeg).toFixed(0)}°
                  </Typography>
                </Box>
              ))
            )}
          </Box>
        </Box>
      )}

      {report && sensorCount > 0 && (
        <>
          <Box sx={{ mt: 1.5 }}>
            <RedundancyBar {...report.redundancy} />
          </Box>

          {/*
            What the sensors cover between them, and what each covers alone.

            Never the sum of the footprints: they overlap, and adding them counts the shared
            ground twice. `only this one` is the figure worth having — the ground that goes dark
            if that sensor is taken off, which is the question every one of them has to answer.
          */}
          {footprints && footprints.union > 0 && (
            <>
              <Divider sx={{ my: 1.5 }} />
              {/*
                Whole square metres, where the per-sensor footprint above carries a decimal.

                That one is solved; these are sampled on a grid a decimetre or two across, and a
                tenth of a square metre is finer than the sampling can honestly claim. Rounding to
                the precision the method has is the difference between a figure and a suggestion
                of one.
              */}
              <Readout
                label="Covered between them"
                hint="Ground reached by at least one visible sensor. Not the sum of the footprints: where two overlap, that ground is covered once. Estimated on a grid, so read it to the square metre."
                value={`${Math.round(footprints.union)} m²`}
              />
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, mt: 0.75 }}>
                {sensors
                  .filter((x) => x.visible && footprints.unique[x.id] !== undefined)
                  .map((x) => (
                    <Box
                      key={x.id}
                      sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}
                    >
                      <Box
                        sx={{
                          width: 8,
                          height: 8,
                          borderRadius: '50%',
                          bgcolor: x.color,
                          flexShrink: 0,
                        }}
                      />
                      <Typography variant="caption" noWrap sx={{ flexGrow: 1, minWidth: 0 }}>
                        {x.name}
                      </Typography>
                      <Typography
                        title="Ground only this sensor covers"
                        sx={{ fontFamily: MONO, fontSize: 12, color: 'text.secondary' }}
                      >
                        {Math.round(footprints.unique[x.id])} m² alone
                      </Typography>
                    </Box>
                  ))}
              </Box>
            </>
          )}
        </>
      )}

      {/*
        Outside the branches above. This used to live beside the gap list, so it disappeared in
        the one state where the shading is most puzzling — an empty layout, where every sector is
        blind and there was no way on screen to turn the red off.
      */}
      <FormControlLabel
        control={
          <Checkbox
            size="small"
            checked={display.blindSectors}
            onChange={(e) => setDisplay({ blindSectors: e.target.checked })}
          />
        }
        label="Shade the gaps in TOP"
        slotProps={{ typography: { variant: 'body2' } }}
        sx={{ mt: 1 }}
      />
    </Panel>
  );
}
