import { useState } from 'react';
import AddIcon from '@mui/icons-material/Add';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import Snackbar from '@mui/material/Snackbar';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import VisibilityIcon from '@mui/icons-material/Visibility';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';
import { describeFov, effectiveSpec } from '../core/catalog';
import { sensorTypeColor, useStore } from '../store/useStore';
import SensorEditor from './SensorEditor';
import { FIELD_FONT, FIELD_HEIGHT } from './fieldMetrics';
import { MONO } from '../theme';

/**
 * Marks on a row that already carries a colour, a name and a summary, at a sidebar that may be
 * only 340 px wide. Tighter than MUI's default, as is the gap between the row's parts — with
 * seven of them, the default spacing alone was costing the name more room than the marks did.
 */
const ROW_ICON_SX = { p: 0.25, color: 'text.secondary' } as const;

/**
 * Duplicate and delete are held back until the row is under the pointer or is the selected one.
 *
 * Drawn on every row they were four red bins in a column, and red is the loudest thing on this
 * screen: a list of sensors read as a list of warnings. They are also the two marks you reach for
 * least — the eye beside them reports a *state* and has to stay legible, but these only ever act,
 * and an action can wait to be asked for.
 *
 * The selected row keeps them, so there is always one row showing what is on offer and always a
 * way to reach them without a pointer that hovers.
 */
const ROW_ACTIONS = 'row-actions';

/**
 * Equal light above and below the Add row, measured to the ink rather than to the boxes.
 *
 * What the eye reads it against is the last row's rule above and the `Sensor type` label below —
 * and an outlined field draws that label three pixels down from the top of its own container. A
 * plain equal margin either side therefore looks short at the top by exactly that much, which is
 * why the two numbers here differ and why the second is not simply the first.
 */
const ADD_ROW_GAP = 11.5;
const FIELD_LABEL_INSET = 3;

function SensorRow({ id }: { id: string }) {
  const sensor = useStore((s) => s.sensors.find((x) => x.id === id))!;
  const catalog = useStore((s) => s.catalog);
  const selectedId = useStore((s) => s.selectedId);
  const updateSensor = useStore((s) => s.updateSensor);
  const duplicateSensor = useStore((s) => s.duplicateSensor);
  const requestDeleteSensor = useStore((s) => s.requestDeleteSensor);
  const select = useStore((s) => s.select);
  const userTypes = useStore((s) => s.userTypes);

  const selected = selectedId === sensor.id;
  const summary = describeFov(effectiveSpec(sensor, catalog));

  return (
    /*
      A box each, cut to the same pattern as the `Sensor type` field below.

      The list used to be rules across the panel — a table, which is what it is, and which said
      the sensors were a different kind of thing from every control under them. They are the same
      kind of thing: one names what a sensor is, these name which sensor. Given the same outline,
      the same corner and the same width, the panel reads as one column instead of a table with a
      form bolted underneath, and the selected row is a box that is on rather than a stripe.
    */
    <Box
      onClick={() => select(sensor.id)}
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 0.5,
        pl: 1,
        pr: 0.5,
        // Held to the field height rather than left to its contents, which the marks made taller.
        height: FIELD_HEIGHT,
        boxSizing: 'border-box',
        // So the type bar, which runs to the box's inner edge, is cut by its corners.
        overflow: 'hidden',
        cursor: 'pointer',
        border: 1,
        borderRadius: 1,
        borderColor: selected ? 'primary.main' : 'divider',
        bgcolor: selected ? 'primary.light' : 'transparent',
        opacity: sensor.visible ? 1 : 0.5,
        [`& .${ROW_ACTIONS}`]: {
          opacity: selected ? 1 : 0,
          transition: 'opacity 120ms ease',
        },
        // `:focus-within` so tabbing through reaches them; they are buttons, not decoration.
        [`&:hover .${ROW_ACTIONS}, &:focus-within .${ROW_ACTIONS}`]: { opacity: 1 },
        '&:hover': { borderColor: selected ? 'primary.main' : 'text.disabled' },
      }}
    >
      <>
        {/*
          Two colours, and they answer different questions. The bar is what the sensor *is* — one
          of four, so it reads as a key down the list; the disc is which fan on screen belongs to
          this row, which is per sensor and arbitrary by design. The bar goes outermost, flush
          with the box's inner edge and running its full height, so scanning the list for every
          radar is one straight sweep rather than a hunt among discs. The box's corners cut its
          ends, which is the whole of what the outline changed about it.
        */}
        <Box
          sx={{
            width: 4,
            alignSelf: 'stretch',
            // Back out through the row's own padding, to the inside of its border.
            ml: -1,
            bgcolor: sensorTypeColor(sensor.type, userTypes),
            flexShrink: 0,
          }}
        />
        <Box
          sx={{
            width: 12,
            height: 12,
            borderRadius: '50%',
            bgcolor: sensor.color,
            flexShrink: 0,
          }}
        />
        {/* The name takes the slack and truncates; the summary keeps its width beside the eye. */}
        <Typography
          noWrap
          sx={{
            flexGrow: 1,
            minWidth: 0,
            // The size the boxes below are set in, so a name and a model read as one column.
            fontSize: FIELD_FONT,
            fontWeight: selected ? 600 : 400,
          }}
        >
          {sensor.name}
        </Typography>
        <Typography
          sx={{
            fontFamily: MONO,
            fontSize: 11,
            color: 'text.secondary',
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
        >
          {summary}
        </Typography>
        {/*
          Hide, duplicate, delete — each acting on the row it is drawn in.
          
          They were three marks under the list acting on whichever sensor was selected, so using
          one meant selecting first and then reading back up to check what was about to be
          duplicated or deleted. On the row there is nothing to check.

          Every one stops the click from reaching the row, or the act of pressing delete would
          also select the sensor it is about to remove.
        */}
        <Tooltip title={sensor.visible ? 'Hide' : 'Show'}>
          <IconButton
            size="small"
            sx={ROW_ICON_SX}
            onClick={(e) => {
              e.stopPropagation();
              updateSensor(sensor.id, { visible: !sensor.visible });
            }}
          >
            {sensor.visible ? (
              <VisibilityIcon sx={{ fontSize: 17 }} />
            ) : (
              <VisibilityOffIcon sx={{ fontSize: 17 }} />
            )}
          </IconButton>
        </Tooltip>
        <Tooltip title="Duplicate">
          <IconButton
            size="small"
            className={ROW_ACTIONS}
            sx={ROW_ICON_SX}
            onClick={(e) => {
              e.stopPropagation();
              duplicateSensor(sensor.id);
            }}
          >
            <ContentCopyIcon sx={{ fontSize: 15 }} />
          </IconButton>
        </Tooltip>
        <Tooltip title="Delete">
          <IconButton
            size="small"
            className={ROW_ACTIONS}
            // Grey until it is pointed at. A bin that is red before you reach it is a warning
            // about a thing you have not done.
            sx={{ ...ROW_ICON_SX, '&:hover': { color: 'error.main' } }}
            // Through the prompt, so it honours the same "don't ask again" everything else does.
            onClick={(e) => {
              e.stopPropagation();
              requestDeleteSensor(sensor.id);
            }}
          >
            <DeleteOutlineIcon sx={{ fontSize: 16 }} />
          </IconButton>
        </Tooltip>
      </>
    </Box>
  );
}

export default function SensorList() {
  const ids = useStore((s) => s.sensors.map((x) => x.id).join(','));
  const sensors = useStore((s) => s.sensors);
  const selectedId = useStore((s) => s.selectedId);
  const addSensor = useStore((s) => s.addSensor);
  const clearSensors = useStore((s) => s.clearSensors);
  const requestFit = useStore((s) => s.requestFit);

  const [error, setError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const list = ids ? ids.split(',') : [];
  const selected = sensors.find((x) => x.id === selectedId) ?? null;

  const reset = () => {
    clearSensors();
    requestFit();
    setConfirmReset(false);
  };

  return (
    <>
      <Box sx={{ mx: -1, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
        {list.length === 0 ? (
          <Typography variant="body2" sx={{ color: 'text.secondary', py: 1 }}>
            No sensors yet. Add one to begin.
          </Typography>
        ) : (
          list.map((id) => (
            <SensorRow key={id} id={id} />
          ))
        )}
      </Box>

      {/*
        One labelled action and one mark. Add is the thing you come here to do, so it keeps its
        word; clearing the list is recognisable as a shape and carries a tooltip.

        Duplicate and delete used to stand here too, acting on whichever sensor was selected. They
        are on the rows now, where the sensor they act on is the one under the pointer. What is
        left is the pair that acts on the list itself rather than on any one member of it.

        Right-aligned, so clearing the list sits under the column of per-row deletes and the two
        destructive marks read as one edge rather than as two habits.
      */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-end',
          gap: 0.5,
          mt: `${ADD_ROW_GAP}px`,
          // The rows bleed to the card's edge; this row has to reach the same edge or the mark at
          // its end sits sixteen pixels inboard of the column of bins it is meant to join.
          mr: -2,
          pr: 0.5,
        }}
      >
        {/*
          Outlined, not filled. A filled button was right while the rows below it carried four red
          bins and something had to be louder than they were; with the rows quiet it became the
          loudest thing on the panel, for the least dangerous act on it.
        */}
        <Button size="small" variant="outlined" startIcon={<AddIcon />} onClick={() => addSensor()}>
          Add
        </Button>

        <Tooltip title="Remove every sensor">
          <IconButton
            size="small"
            /*
              Red standing, not only under the pointer. The bins on the rows can afford to wait to
              be asked, because each of them takes one sensor and the row it sits on says which.
              This one takes the lot, and it is the only control on the panel that does — so it
              says so before it is reached rather than after. Its size and column are still the
              bins', so the difference reads as the colour and nothing else.
            */
            sx={{ ...ROW_ICON_SX, color: 'error.main', '&:hover': { color: 'error.dark' } }}
            // Nothing to lose when the list is already empty, so skip straight to the refit.
            onClick={() => (list.length === 0 ? reset() : setConfirmReset(true))}
          >
            <RestartAltIcon sx={{ fontSize: 16 }} />
          </IconButton>
        </Tooltip>
      </Box>

      {/*
        One editor, at the foot of the list, for whichever sensor is selected.
        
        The rows used to open into their own copy of this, which meant the controls moved down the
        panel as you picked a sensor further along, and comparing two meant losing your place in
        the list to reach either. Fixed here they stay put: the list above only ever changes which
        sensor these fields are pointed at.
      */}
      {/*
        Nothing at all while the list is empty. The line above already says to add one, and a
        second sentence here only makes the panel look like it is missing something rather than
        waiting for something.

        No rule above it either. The editor is not a separate section from the list — it is the
        selected row's own fields, and a line across the panel argued the opposite while adding a
        third horizontal stroke to a column that already has the list's own.
      */}
      {list.length > 0 && (
        <Box
          sx={{
            mt: `${ADD_ROW_GAP - (selected ? FIELD_LABEL_INSET : 0)}px`,
            /*
              Half the card's padding back, on both sides.

              The rows above bleed the whole sixteen pixels to the card's walls, so the fields
              under them were the narrowest thing in the panel by that much on each side, and the
              three left edges — bar, button, box — were all different. Taking half of it back
              lets the fields carry more of the sensor's name and a model's full title, and leaves
              them the one edge in the column that is still clear of the wall.
            */
            mx: -1,
          }}
        >
          {selected ? (
            <SensorEditor sensor={selected} />
          ) : (
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              Pick a sensor above to set its position and field of view.
            </Typography>
          )}
        </Box>
      )}

      <Dialog open={confirmReset} onClose={() => setConfirmReset(false)}>
        <DialogTitle>Remove all sensors?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            {`This deletes ${list.length} sensor${list.length === 1 ? '' : 's'} and refits the four views. The vehicle dimensions stay as they are.`}
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmReset(false)}>Cancel</Button>
          <Button color="error" variant="contained" onClick={reset}>
            Remove all
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar
        open={Boolean(error)}
        autoHideDuration={6000}
        onClose={() => setError(null)}
        message={error ?? ''}
      />
    </>
  );
}
