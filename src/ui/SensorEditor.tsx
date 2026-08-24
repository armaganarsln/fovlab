/**
 * The inline editor for the selected sensor.
 *
 * Every angle field carries its sign convention in the label. Engineers get these wrong
 * otherwise, and a wrong sign is invisible until the FOV points the wrong way.
 */

import { useMemo, useState } from 'react';
import Alert from '@mui/material/Alert';
import AddIcon from '@mui/icons-material/Add';
import Box from '@mui/material/Box';
import InputAdornment from '@mui/material/InputAdornment';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Tooltip from '@mui/material/Tooltip';
import UndoIcon from '@mui/icons-material/Undo';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { defaultCameraRange, effectiveSpec } from '../core/catalog';
import {
  clampFov,
  FOV_INPUT_MAX,
  FOV_MIN,
  maxVfovOffset,
  RANGE_MIN,
  VFOV_MAX,
} from '../core/frustum';
import { isInsideBody } from '../core/ground';
import { MOUNTS, mountPose } from '../core/mounts';
import { toSensorTypeId, type SensorInstance } from '../core/types';
import { FIELD_SX, MENU_ITEM_SX, MENU_MAX_HEIGHT } from './fieldMetrics';
import { LIMITS } from '../store/persist';
import { SENSOR_COLORS, sensorTypeColor, sensorTypeList, useStore } from '../store/useStore';
import CatalogPicker from './CatalogPicker';
import NumberField from './NumberField';

/**
 * The menu row that opens the naming prompt rather than choosing a type.
 *
 * A sentinel no type id can collide with: `isSensorTypeId` admits lower-case letters, digits,
 * spaces and hyphens, and nothing else.
 */
const ADD_TYPE = '\u0000add';



function ColorSwatch({ color, size = 18 }: { color: string; size?: number }) {
  return (
    <Box
      sx={{
        width: size,
        height: size,
        borderRadius: '50%',
        bgcolor: color,
        border: 1,
        borderColor: 'rgba(0,0,0,0.2)',
        flexShrink: 0,
      }}
    />
  );
}

export default function SensorEditor({ sensor }: { sensor: SensorInstance }) {
  const catalog = useStore((s) => s.catalog);
  const vehicle = useStore((s) => s.vehicle);
  const userTypes = useStore((s) => s.userTypes);
  const addUserType = useStore((s) => s.addUserType);
  const types = useMemo(() => sensorTypeList(userTypes), [userTypes]);
  /** Null while the naming prompt is shut; the draft name while it is open. */
  const [newType, setNewType] = useState<string | null>(null);

  const commitNewType = () => {
    const id = addUserType(newType ?? '');
    if (id) updateSensor(sensor.id, { type: id });
    setNewType(null);
  };
  const updateSensor = useStore((s) => s.updateSensor);
  const updatePose = useStore((s) => s.updatePose);
  const [colorAnchor, setColorAnchor] = useState<HTMLElement | null>(null);

  const spec = effectiveSpec(sensor, catalog);
  const inherited = sensor.specId !== null;

  const insideBody = isInsideBody(sensor.pose, vehicle);

  /** Writing an FOV field means overriding the catalogue spec, or editing the custom block. */
  const setFov = (patch: Partial<typeof spec>) => {
    /**
     * Widening a custom camera brings its range with it, because on a camera the two are one
     * decision: the same sensor spread over a wider field puts fewer pixels on a target, and a
     * 190° lens quoted at the 25 m a 60° one manages is a drawing that overstates its coverage.
     * The range field is still free — this is the default moving, and the next thing typed into
     * it wins until the width is changed again.
     *
     * A catalogue sensor keeps its entry's range whatever is done to the angles here. That figure
     * came from a datasheet, and a guess must not quietly overwrite one.
     */
    const followRange =
      !inherited && sensor.type === 'camera' && patch.hfov !== undefined
        ? { range: defaultCameraRange(patch.hfov) }
        : null;

    if (inherited) {
      updateSensor(sensor.id, { override: { ...sensor.override, ...patch } });
    } else {
      updateSensor(sensor.id, { custom: { ...spec, ...patch, ...followRange } });
    }
  };

  /**
   * Whether the vertical field is currently being read as a dome's arc.
   *
   * A dome is a band whose upper edge sits on the zenith, which is exactly the top of the offset's
   * travel. Derived rather than stored, so it stays true however the angles were reached.
   */
  const readAsDome =
    spec.vfovOffset !== undefined &&
    Math.abs(spec.vfovOffset - maxVfovOffset(spec.vfov)) < 1e-6;


  return (
    /*
      Shorter fields, and only here. See `fieldMetrics` for the sizes and why they are shared
      with the model picker rather than declared once at this level.
    */
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        gap: 1.25,
        py: 1,
        ...FIELD_SX,
      }}
    >
      {/*
        What the sensor is, above what model it is, because the answer narrows the second
        question: the model list below offers only the models that are this kind of sensor.

        A sensor made from a catalogue entry starts on that entry's own kind where the entry names
        a known type; this is where that guess gets corrected.
      */}
      <TextField
          select
          label="Sensor type"
          value={types.some((t) => t.id === sensor.type) ? sensor.type : ''}
          onChange={(e) => {
            if (e.target.value === ADD_TYPE) {
              setNewType('');
              return;
            }
            updateSensor(sensor.id, { type: e.target.value });
          }}
          fullWidth
          slotProps={{
            select: { MenuProps: { slotProps: { paper: { sx: { maxHeight: MENU_MAX_HEIGHT } } } } },
          }}
        >
          {types.map((t) => (
            <MenuItem key={t.id} value={t.id} sx={MENU_ITEM_SX}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <Box
                  sx={{
                    width: 10,
                    height: 10,
                    borderRadius: '2px',
                    bgcolor: t.color,
                    flexShrink: 0,
                  }}
                />
                {t.label}
              </Box>
            </MenuItem>
          ))}
          {/*
            A type this machine has not heard of, carried in on someone else's layout. Offered so
            the box shows what the sensor actually is rather than snapping it to something else,
            and so leaving the menu alone leaves the sensor alone.
          */}
          {!types.some((t) => t.id === sensor.type) && (
            <MenuItem value={sensor.type} sx={MENU_ITEM_SX}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <Box
                  sx={{
                    width: 10,
                    height: 10,
                    borderRadius: '2px',
                    bgcolor: sensorTypeColor(sensor.type, userTypes),
                    flexShrink: 0,
                  }}
                />
                {sensor.type}
              </Box>
            </MenuItem>
          )}
          <Divider />
          <MenuItem value={ADD_TYPE} sx={MENU_ITEM_SX}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, color: 'primary.main' }}>
              <AddIcon sx={{ fontSize: 16 }} />
              Add type
            </Box>
          </MenuItem>
        </TextField>

      <Dialog open={newType !== null} onClose={() => setNewType(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Add sensor type</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            fullWidth
            size="small"
            label="Sensor name"
            placeholder="Thermal camera"
            value={newType ?? ''}
            onChange={(e) => setNewType(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && commitNewType()}
            sx={{ mt: 1 }}
          />
          <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mt: 1 }}>
            It gets a colour of its own and joins the list for every sensor. Kept on this machine.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setNewType(null)}>Cancel</Button>
          <Button variant="contained" disabled={!toSensorTypeId(newType ?? '')} onClick={commitNewType}>
            Add
          </Button>
        </DialogActions>
      </Dialog>

      <CatalogPicker sensor={sensor} />

      {/*
        The colour lives inside the box rather than beside it, so this field is exactly as wide as
        the type and model boxes above it. Sitting outside, it made the name three quarters of
        their width and the three left edges the only thing that lined up.
      */}
      <Box>
        <TextField
          label="Sensor name"
          value={sensor.name}
          fullWidth
          onChange={(e) => updateSensor(sensor.id, { name: e.target.value })}
          slotProps={{
            input: {
              endAdornment: (
                <InputAdornment position="end">
                  <Button
                    onClick={(e) => setColorAnchor(e.currentTarget)}
                    sx={{ minWidth: 0, p: 0.25 }}
                    aria-label="Colour"
                  >
                    <ColorSwatch color={sensor.color} size={18} />
                  </Button>
                </InputAdornment>
              ),
            },
          }}
        />
        <Menu
          anchorEl={colorAnchor}
          open={Boolean(colorAnchor)}
          onClose={() => setColorAnchor(null)}
        >
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 1, p: 1.5 }}>
            {SENSOR_COLORS.map((c) => (
              <Box
                key={c}
                onClick={() => {
                  updateSensor(sensor.id, { color: c });
                  setColorAnchor(null);
                }}
                sx={{ cursor: 'pointer', p: 0.25 }}
              >
                <ColorSwatch color={c} size={24} />
              </Box>
            ))}
          </Box>
        </Menu>
      </Box>

      {/*
        The six places a sensor is usually bolted to, so the common case costs one click instead
        of six numbers. Each is resolved against the vehicle currently on screen — see
        `core/mounts` — so it lands on the body as drawn, and a mount picked on a car and then
        changed to a bus is simply picked again rather than recomputed by hand.

        Position and heading only. What the sensor *sees* is the datasheet's business, and a
        shortcut that quietly reset the field of view would be undoing work rather than saving it.
      */}
      <Typography variant="subtitle2" sx={{ color: 'text.secondary', mt: 0.5 }}>
        MOUNTING SHORTCUTS
      </Typography>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 0.75 }}>
        {MOUNTS.map((mount) => (
          <Button
            key={mount.id}
            size="small"
            variant="outlined"
            color="secondary"
            onClick={() => updatePose(sensor.id, mountPose(mount.id, vehicle))}
            /*
              A point under the button default. At the narrowest the sidebar goes, three columns
              leave about 88 px a cell and "Front bumper" wants every one of them at 13 px, so the
              longest labels sat against their own borders with nothing to spare.
            */
            sx={{
              textTransform: 'none',
              fontSize: 11.5,
              letterSpacing: 0,
              px: 0.5,
              minWidth: 0,
              whiteSpace: 'nowrap',
            }}
          >
            {mount.label}
          </Button>
        ))}
      </Box>

      <Typography variant="subtitle2" sx={{ color: 'text.secondary', mt: 0.5 }}>
        POSITION
      </Typography>
      <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 1 }}>
        <NumberField
          label="X (fwd)"
          unit="m"
          value={sensor.pose.x}
          min={LIMITS.x[0]}
          max={LIMITS.x[1]}
          onChange={(x) => updatePose(sensor.id, { x })}
        />
        <NumberField
          label="Y (left)"
          unit="m"
          value={sensor.pose.y}
          min={LIMITS.y[0]}
          max={LIMITS.y[1]}
          onChange={(y) => updatePose(sensor.id, { y })}
        />
        <NumberField
          label="Z (up)"
          unit="m"
          value={sensor.pose.z}
          min={LIMITS.z[0]}
          max={LIMITS.z[1]}
          onChange={(z) => updatePose(sensor.id, { z })}
        />
      </Box>

      <Typography variant="subtitle2" sx={{ color: 'text.secondary', mt: 0.5 }}>
        ORIENTATION
      </Typography>
      <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 1 }}>
        <NumberField
          label="Yaw (+ left)"
          unit="°"
          step={1}
          value={sensor.pose.yaw}
          min={-360}
          max={360}
          onChange={(yaw) => updatePose(sensor.id, { yaw })}
        />
        <NumberField
          label="Pitch (+ up)"
          unit="°"
          step={1}
          value={sensor.pose.pitch}
          min={-90}
          max={90}
          onChange={(pitch) => updatePose(sensor.id, { pitch })}
        />
        <NumberField
          label="Roll (+ CW)"
          unit="°"
          step={1}
          value={sensor.pose.roll}
          min={-360}
          max={360}
          onChange={(roll) => updatePose(sensor.id, { roll })}
        />
      </Box>

      {/*
        A dome sensor is quoted in a different vertical angle from every other sensor, and the
        number alone does not say which.

        A spinning lidar's `360° × 40°` is a band about the horizon: −20° to +20°. A dome's
        `360° × 180°` is the arc of its fan measured *over the top* — from one rim, through the
        zenith, to the other rim — so it is a hemisphere, and `189°` is a hemisphere whose rim
        dips 4.5° below the horizon. Read as a band, the same 180° would be the whole sphere: a
        roof sensor drawn seeing down through its own vehicle.

        Nothing in the figure distinguishes the two, so this converts rather than guesses: half
        the arc is the band, and the band is pushed to the top of its travel so its upper edge
        lands on the zenith.

        A switch, not a one-way conversion. As a button it applied the same halving on every
        press, so a second one — an accident, or a reasonable check that the first had taken —
        quartered the field instead. Pressing again now puts the arc back.

        Which state it is in is read from the numbers rather than remembered. A dome is exactly a
        field whose band reaches the zenith, so `vfovOffset === maxVfovOffset(vfov)` is not a
        guess about intent but the definition of one, and nothing can go stale when the angles are
        edited by hand in between.
      */}
      <Typography variant="subtitle2" sx={{ color: 'text.secondary', mt: 0.5 }}>
        FIELD OF VIEW
      </Typography>
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr 1fr',
          columnGap: 1,
          // More between the rows than across them. Each box wears its label on its top edge, so
          // an even gap puts the second row's labels against the first row's boxes.
          rowGap: 1.75,
        }}
      >
        <NumberField
          label="HFOV"
          unit="°"
          step={1}
          value={spec.hfov}
          min={FOV_MIN}
          max={Math.max(FOV_INPUT_MAX, spec.hfov)}
          inherited={inherited && sensor.override?.hfov === undefined}
          onChange={(hfov) => setFov({ hfov })}
        />
        <NumberField
          label="VFOV"
          unit="°"
          step={1}
          value={spec.vfov}
          min={FOV_MIN}
          max={Math.max(FOV_INPUT_MAX, spec.vfov)}
          inherited={inherited && sensor.override?.vfov === undefined}
          onChange={(vfov) => setFov({ vfov })}
        />
        <NumberField
          label="Range"
          unit="m"
          step={0.5}
          value={spec.range}
          min={RANGE_MIN}
          max={1000}
          inherited={inherited && sensor.override?.range === undefined}
          onChange={(range) => setFov({ range })}
        />
        {/*
          Where the vertical field sits, for the fields that are not centred on the axis.

          Zero for almost everything, and it stays out of the way by being the last of four in a
          row of three — it wraps under HFOV and reads as an adjustment to the pair above it
          rather than as a fourth thing to fill in. A roof lidar quoted `+15° … −25°` is 40° wide
          centred at −5°; a dome that sees from just under the horizon to straight up is 94.5°
          wide centred at 42.75°.

          Its bound is the geometry's: past `maxVfovOffset` the band would run beyond a pole and
          begin covering itself.
        */}
        <NumberField
          label="VFOV centre"
          hint="Where the vertical field sits, in degrees above the optical axis. Zero for most sensors, whose field is centred on the way they point. A lidar quoted +15° to −25° is 40° wide centred at −5°, so leave this alone unless the datasheet gives the vertical field as two different figures."
          unit="°"
          step={1}
          value={spec.vfovOffset ?? 0}
          min={-maxVfovOffset(spec.vfov)}
          max={maxVfovOffset(spec.vfov)}
          inherited={inherited && sensor.override?.vfovOffset === undefined}
          onChange={(vfovOffset) => setFov({ vfovOffset })}
        />
        {/*
          Beside the two fields it writes, in the space the wrapped row leaves. It used to sit up
          on the heading, where it looked like a setting for the whole group rather than the one
          thing it does: rewrite the VFOV and its centre.
        */}
        <Box
          sx={{
            gridColumn: 'span 2',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
          }}
        >
          <Tooltip
            title={
              readAsDome
                ? 'The VFOV is being read as a dome\u2019s arc over the top. Press again to put the arc back and read it as an ordinary band about the optical axis.'
                : 'Read the VFOV as a dome\u2019s arc over the top, the way a hemispherical lidar quotes it: 180\u00B0 becomes a hemisphere, 189\u00B0 a hemisphere reaching 4.5\u00B0 below the horizon. Pressing again undoes it.'
            }
          >
            <Button
              size="small"
              aria-pressed={readAsDome}
              /*
                The label says what the press will do, not what state the field is in. `Undo dome`
                is the whole of how anyone learns this button reverses: a name that stayed put
                while only a background changed left the second press looking like a repeat of the
                first, which is exactly what it used to be.
              */
              startIcon={readAsDome ? <UndoIcon sx={{ fontSize: 14 }} /> : undefined}
              onClick={() => {
                if (readAsDome) {
                  // Back to the figure that was typed: the band was half of it.
                  setFov({ vfov: spec.vfov * 2, vfovOffset: 0 });
                  return;
                }
                const vfov = clampFov(spec.vfov / 2, VFOV_MAX);
                setFov({ vfov, vfovOffset: maxVfovOffset(vfov) });
              }}
              sx={{ minWidth: 0, px: 1, py: 0, fontSize: 12, textTransform: 'none' }}
            >
              {readAsDome ? 'Undo dome' : 'Read as dome'}
            </Button>
          </Tooltip>
        </Box>
      </Box>

      {insideBody && (
        <Alert severity="warning" sx={{ py: 0 }}>
          This sensor sits inside the vehicle box. The body will occlude it.
        </Alert>
      )}
    </Box>
  );
}
