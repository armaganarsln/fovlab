/**
 * Everything measurable about the selected sensor: what it covers, how finely, and where it aims.
 *
 * These used to sit at the foot of the sensor editor, which put them below a screenful of fields
 * and out of sight for most of the work they are useful to. They are readings rather than
 * controls, so they belong with the other readings, pinned where they can be watched while
 * something above is being changed.
 *
 * Titled for what is in it rather than for whose it is — the sensor's own name and colour sit in
 * the header beside it, so the card has no need to spend its title saying "selected sensor" and
 * leaving what it holds to be guessed at.
 */

import { useMemo } from 'react';
import Box from '@mui/material/Box';
import Divider from '@mui/material/Divider';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { effectiveSpec, findSpec, specKey } from '../core/catalog';
import { frustum } from '../core/frustum';
import { groundCoverage } from '../core/ground';
import {
  boresight,
  formatVec3,
  frustumVolume,
  groundReach,
  groundSampleDistance,
} from '../core/metrics';
import { useStore } from '../store/useStore';
import { Panel, Readout } from './Panel';
import { MONO } from '../theme';

/**
 * Shown for a readout that has no answer rather than a zero one, which happens only when the
 * volume never reaches the ground. A word rather than a dash: a lone dash in a column of numbers
 * reads as a minus sign for as long as it takes to look twice.
 */
const NO_VALUE = 'n/a';

/** Above which a gap around the car is worth the warning colour, in metres. */
const BLIND_GAP_WARN = 0.5;

/**
 * Where the resolution on the ground is quoted, in metres.
 *
 * Distances rather than a curve, because the decision is made at distances: can it read a plate
 * at ten, make out a pedestrian at thirty. The sensor's own range joins them, so a lens is always
 * told what it manages at the edge of what it claims.
 */
const GSD_AT = [10, 30];

const RESOLUTION_NOTE =
  'Pixels across and down, from the catalogue entry. Every figure below is worked out from it.';

/**
 * Why the boxes are empty, said where the emptiness is.
 *
 * The block used to vanish when there was nothing to divide by, which answered the question by
 * not asking it: an engineer wondering what resolution their placement gives got no figure and no
 * reason either. It stays, saying what is missing and where to get it.
 */
const NO_RESOLUTION_NOTE =
  'A custom sensor states no resolution, so there is nothing to work this out from. Choose an entry in the Sensor model list above and its pixel count fills these in.';

/** Past a hundred millimetres a decimal is noise, and the figure is being compared not surveyed. */
function mm(v: number): string {
  return v >= 100 ? String(Math.round(v)) : v.toFixed(1);
}

export default function SensorMetrics() {
  const selectedId = useStore((s) => s.selectedId);
  const sensor = useStore((s) => s.sensors.find((x) => x.id === s.selectedId) ?? null);
  const catalog = useStore((s) => s.catalog);
  const vehicle = useStore((s) => s.vehicle);

  const spec = sensor ? effectiveSpec(sensor, catalog) : null;
  const coverage = useMemo(
    () => (sensor && spec ? groundCoverage(frustum(sensor.pose, spec), vehicle) : null),
    [sensor?.pose, spec ? specKey(spec) : null, vehicle, selectedId],
  );

  const fmt = (v: number, digits = 2) => v.toFixed(digits);

  /**
   * The pixel count comes from the catalogue entry, and only from there.
   *
   * A custom sensor has angles and a range because those are what it was drawn with; it has no
   * resolution because nobody has said one. Inventing a plausible 1920 x 1080 would put a figure
   * on screen in millimetres per pixel that no datasheet stands behind, which is the one thing
   * this tool must not do. So the whole block simply is not there until a model supplies it.
   */
  /**
   * And only for a camera, whatever the entry carries.
   *
   * `groundSampleDistance` divides the width of a flat image plane by the pixels across it. A
   * lidar has no image plane: its beams are spread evenly in *angle*, so the same arithmetic
   * comes out wrong — for a 120° unit at 10 m it reads 9.6 mm where the beams are really 17.5 mm
   * apart. Rather than quietly print that, the block is for the sensor the formula describes.
   */
  const resolution =
    sensor?.type === 'camera' ? findSpec(sensor.specId, catalog)?.resolution : undefined;
  const reach = sensor && coverage?.polygon ? groundReach(coverage.polygon, sensor.pose) : null;
  /**
   * Ten metres, thirty, and the sensor's own range — deduplicated, since a 30 m camera would
   * otherwise be asked the same question twice and answer it in two identical boxes.
   */
  const gsdAt = spec ? [...new Set([...GSD_AT, spec.range])] : [];

  return (
    <Panel
      title="Sensor metrics"
      /*
        The name in the header, in the sensor's own colour. Pinned away from the list, these
        figures otherwise describe a sensor the panel never names — and with four of them mounted
        the same shape of numbers is true of any one.
      */
      action={
        sensor ? (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
            <Box
              sx={{
                width: 10,
                height: 10,
                borderRadius: '50%',
                bgcolor: sensor.color,
                flexShrink: 0,
              }}
            />
            <Typography variant="caption" noWrap sx={{ color: 'text.secondary' }}>
              {sensor.name}
            </Typography>
          </Box>
        ) : undefined
      }
    >
      {!sensor || !coverage ? (
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          Pick a sensor to see what it covers.
        </Typography>
      ) : (
        <>
          {/*
            How far to trust these figures, said once, above them.

            They are geometry: the shape the quoted angles and range cut out of the ground plane,
            measured exactly. What they are not is a statement about what the sensor will detect.
            Nothing here models a lens, a target, the light, or the body getting in the way, and
            the range is one number where a real one falls off with distance. Precise about the
            wrong thing is the way a layout tool misleads, so the caveat sits with the numbers
            rather than in a manual.

            Small and grey, on purpose. It has to be read once and then live under a column of
            figures without arguing with them; an `Alert` here shouted at every sensor ever
            selected.
          */}
          <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 0.75, mb: 1 }}>
            <InfoOutlinedIcon
              sx={{ fontSize: 13, color: 'warning.main', mt: '2px', flexShrink: 0 }}
            />
            <Typography
              variant="caption"
              sx={{ color: 'text.secondary', lineHeight: 1.35, textAlign: 'justify' }}
            >
              These calculations are not final results and should be used for reference only.
              Occlusion, lens distortion, and distance-related detection losses are not taken into
              account.
            </Typography>
          </Box>

          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
            <Readout
              label="Footprint area"
              hint="Area of the ground this sensor's field covers, where the volume meets z = 0."
              value={coverage.polygon ? `${fmt(coverage.area, 1)} m²` : 'no ground contact'}
            />
            <Readout
              label="X extent"
              hint="How far that covered ground reaches along the vehicle, from the origin. +X is forward."
              value={
                coverage.extentX
                  ? `${fmt(coverage.extentX[0])} … ${fmt(coverage.extentX[1])} m`
                  : NO_VALUE
              }
            />
            <Readout
              label="Y extent"
              hint="The same across the vehicle. +Y is left, so a symmetric pair means the sensor looks straight ahead."
              value={
                coverage.extentY
                  ? `${fmt(coverage.extentY[0])} … ${fmt(coverage.extentY[1])} m`
                  : NO_VALUE
              }
            />
            <Readout
              label="Blind gap to body"
              hint="Shortest distance from the vehicle's outline to the nearest covered ground: the ring around the car this sensor cannot see. Zero when the two overlap."
              value={coverage.blindGap === null ? NO_VALUE : `${fmt(coverage.blindGap)} m`}
              color={
                coverage.blindGap && coverage.blindGap > BLIND_GAP_WARN
                  ? 'warning.main'
                  : undefined
              }
            />
            <Readout
              label="Ground reach"
              hint="Nearest and farthest covered ground, measured from the point under the sensor. The extents above are an axis-aligned box; this is the footprint's own reach, so it still means something when the sensor looks off to one side."
              value={reach ? `${fmt(reach.near)} … ${fmt(reach.far)} m` : NO_VALUE}
            />
          </Box>

          {/*
            Resolution on the ground, when the model says what its resolution is.

            This is the figure a camera placement is actually decided on — 27 mm per pixel at
            thirty metres is a pedestrian in a handful of pixels — and it is the one the tool
            could not answer at all. It stays absent rather than estimated: see `resolution`.
          */}
          {/*
            Three distances side by side rather than three more rows in the column.

            These are not read one at a time, they are compared: the question a lens is chosen on
            is how much coarser thirty metres is than ten, and a row apiece buries that in a list
            where every other line answers something else. Abreast, the fall is the shape of the
            three numbers. The pixel count sits in the heading because everything under it is
            worked out from that one figure.
          */}
          {spec && sensor.type === 'camera' && (
            <>
              <Divider sx={{ my: 1 }} />
              <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, mb: 0.75 }}>
                <Typography variant="subtitle2" sx={{ color: 'text.secondary', flexGrow: 1 }}>
                  GROUND SAMPLE DISTANCE
                </Typography>
                <Tooltip title={resolution ? RESOLUTION_NOTE : NO_RESOLUTION_NOTE}>
                  <Typography
                    sx={{
                      fontFamily: MONO,
                      fontSize: 11,
                      color: resolution ? 'secondary.main' : 'text.disabled',
                      cursor: 'help',
                    }}
                  >
                    {resolution ? `${resolution.h}×${resolution.v}` : 'no resolution'}
                  </Typography>
                </Tooltip>
              </Box>
              <Tooltip
                title={
                  resolution
                    ? "Millimetres of ground per pixel across the middle of the frame: the finest detail resolvable at that distance, before any lens or lighting is taken into account. Bigger is coarser. Quoted at ten metres, at thirty, and at the sensor's own range."
                    : NO_RESOLUTION_NOTE
                }
              >
                <Box
                  sx={{
                    display: 'grid',
                    // As many columns as there are figures: a camera whose range is already one
                    // of the two fixed distances has two, and an empty third cell reads as a
                    // number that failed to arrive.
                    gridTemplateColumns: `repeat(${gsdAt.length}, 1fr)`,
                    gap: 1,
                    cursor: 'help',
                  }}
                >
                  {gsdAt.map((d) => {
                    const g = resolution
                      ? groundSampleDistance({ ...spec, resolution }, d)
                      : null;
                    return (
                      <Box
                        key={d}
                        sx={{
                          border: 1,
                          borderColor: 'divider',
                          borderRadius: 1,
                          px: 1,
                          py: 0.5,
                          minWidth: 0,
                        }}
                      >
                        <Typography
                          sx={{
                            fontSize: 10,
                            color: 'text.secondary',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          @ {fmt(d, 0)} m
                        </Typography>
                        <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 0.4 }}>
                          <Typography sx={{ fontFamily: MONO, fontSize: 13 }}>
                            {g === null ? NO_VALUE : mm(g)}
                          </Typography>
                          {g !== null && (
                            <Typography
                              sx={{ fontFamily: MONO, fontSize: 9.5, color: 'text.secondary' }}
                            >
                              mm/px
                            </Typography>
                          )}
                        </Box>
                      </Box>
                    );
                  })}
                </Box>
              </Tooltip>
            </>
          )}

          <Divider sx={{ my: 1 }} />

          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
            <Readout
              label="Boresight"
              hint="The optical axis as a unit vector in vehicle coordinates: the same aim the yaw, pitch and roll fields state, in the form a calibration file wants it."
              value={formatVec3(boresight(sensor.pose))}
            />
            <Readout
              label="Field volume"
              hint="The volume of the field itself, in cubic metres. A body of air: quoted because it is asked for, but it is the area on the ground that a mounting decision is made on."
              value={spec ? `${fmt(frustumVolume(spec), 0)} m³` : NO_VALUE}
            />
          </Box>
        </>
      )}
    </Panel>
  );
}
