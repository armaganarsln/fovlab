/**
 * Model selection for one sensor instance.
 *
 * Picking a model links the instance to a catalogue spec; it never copies the numbers in. That
 * way a corrected datasheet value reaches every instance using it. `Customise` cuts the link and
 * freezes the current numbers into the instance.
 */

import { useMemo, useState } from 'react';
import AddIcon from '@mui/icons-material/Add';
import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import Link from '@mui/material/Link';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import TextField from '@mui/material/TextField';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import { MENU_ITEM_SX, MENU_MAX_HEIGHT } from './fieldMetrics';
import { MONO } from '../theme';
import Tooltip from '@mui/material/Tooltip';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import ListSubheader from '@mui/material/ListSubheader';
import {
  byManufacturer,
  effectiveSpec,
  findSpec,
  modelsForType,
  splitModel,
} from '../core/catalog';
import type { SensorInstance, SensorSpec } from '../core/types';
import { useStore } from '../store/useStore';
import AddModelDialog from './AddModelDialog';

const UNVERIFIED_NOTE =
  'These numbers have not been checked against a datasheet. Do not trust them.';

/**
 * A heading in the list, not a row of it: smaller, quieter and tighter than the models beneath,
 * so the eye reads down the part numbers and picks up the maker without stopping on it.
 */
const SUBHEADER_SX = {
  fontSize: 11,
  lineHeight: 1.6,
  fontWeight: 700,
  letterSpacing: 0.6,
  textTransform: 'uppercase',
  color: 'text.secondary',
  bgcolor: 'background.paper',
  py: 0.5,
} as const;

/** The row that opens the new-model dialog rather than choosing a model. */
const ADD_MODEL = '\u0000add';


/**
 * One model, drawn the same in the list and in the closed box.
 *
 * `onDelete` is the only difference between the two, and the reason this is a component: a
 * `Select` renders the chosen item's own children into the closed field, so a bin put on the row
 * appeared inside the box as well — a delete control one stray click from the arrow that opens
 * the list.
 */
function ModelRow({ option, onDelete }: { option: SensorSpec; onDelete?: () => void }) {
  const { stem, variant } = splitModel(option.model);

  return (
    // Just enough of a step under the maker's heading to read as belonging to it.
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, width: '100%', minWidth: 0, pl: 0.75 }}>
      {/*
        Only the entries that need watching are marked, and only they pay for the mark.

        A tick against every checked entry is a mark on almost every row, and a mark that is
        almost always there stops being read — while the one row that matters, the one nobody has
        checked, has to be found among a column of green. Checked is the state this catalogue is
        meant to be in; it is unremarkable, so it goes unremarked, and no space is held open for
        a mark that is not coming. What a warning costs is the width of itself, on its own row.
      */}
      {!option.verified && (
        <Tooltip title={UNVERIFIED_NOTE}>
          <WarningAmberIcon sx={{ fontSize: 15, color: 'warning.main', flexShrink: 0 }} />
        </Tooltip>
      )}
      {/*
        A part number, chunked rather than weighted.

        Monospaced, because that is what a part number is: fixed-width columns line the codes up
        character for character, and `IMX490` stops looking like `IMX390`. Split at the last
        hyphen so it arrives as a family and a variant instead of as fourteen characters — the
        break alone does the work, and the two halves are set alike. Greying the stem and
        bolding the variant was tried and reads as shouting in a column of quiet rows.
      */}
      <Box
        sx={{
          flexGrow: 1,
          minWidth: 0,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          fontFamily: MONO,
          fontSize: 12,
        }}
      >
        {variant ? (
          <>
            {stem}
            <Box component="span" sx={{ color: 'text.disabled', mx: 0.4 }}>
              ·
            </Box>
            {variant}
          </>
        ) : (
          option.model
        )}
      </Box>
      <Box sx={{ fontFamily: MONO, fontSize: 11, color: 'text.secondary', flexShrink: 0 }}>
        {option.hfov}°×{option.vfov}° {option.range}m
      </Box>
      {/*
        Deleting a model belongs beside the model, not under the box: the button that used to live
        down there acted on whichever entry happened to be selected, so removing one meant
        selecting it first — and a model you want gone is rarely the one you want to be looking
        at. Only ever on this person's own entries; the built-ins ship with the app.
      */}
      {onDelete && (
        <Tooltip title="Delete this model">
          <IconButton
            size="small"
            color="error"
            sx={{ p: 0.25, flexShrink: 0 }}
            onClick={(e) => {
              // Or the click chooses the model on its way out of existence.
              e.stopPropagation();
              onDelete();
            }}
          >
            <DeleteOutlineIcon sx={{ fontSize: 15 }} />
          </IconButton>
        </Tooltip>
      )}
    </Box>
  );
}

export default function CatalogPicker({ sensor }: { sensor: SensorInstance }) {
  const catalog = useStore((s) => s.catalog);
  const userModels = useStore((s) => s.userModels);
  const updateSensor = useStore((s) => s.updateSensor);
  const removeModel = useStore((s) => s.removeModel);
  const [adding, setAdding] = useState(false);

  const spec = findSpec(sensor.specId, catalog) ?? null;

  /**
   * Only the models that are this kind of sensor.
   *
   * A catalogue entry's `kind` is free text and a sensor's `type` is a register id, so the match
   * is on the id: an entry that says "radar" is offered to a radar. Entries whose kind names no
   * type at all stay out of every list rather than clutter all of them — the way to reach one is
   * to give it a kind that means something.
   *
   * The entry already chosen is always kept, whatever its kind. Filtering it out would leave the
   * box displaying a model the list denies exists, and the next keystroke would clear it.
   */
  const options = useMemo(
    () => modelsForType(catalog, sensor.type, spec?.id),
    [catalog, sensor.type, spec],
  );
  const overridden = Object.keys(sensor.override ?? {}).length > 0;

  const choose = (next: SensorSpec | null) => {
    if (!next) {
      // Back to fully custom, keeping whatever numbers are on screen right now.
      updateSensor(sensor.id, {
        specId: null,
        custom: effectiveSpec(sensor, catalog),
        override: undefined,
      });
      return;
    }
    updateSensor(sensor.id, { specId: next.id, custom: undefined, override: undefined });
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      {/*
        A `select`, like the type box above it, rather than the `Autocomplete` this was.
        
        Autocomplete earns its keep on a long free-typed list; this one is already filtered to the
        handful of models that are this kind of sensor, and it cost the panel a control that
        looked and measured differently from every other. Same design in both dropdowns now, and
        both are bounded so a full catalogue scrolls instead of filling the window.
      */}
      <TextField
        select
        label="Sensor model"
        value={spec?.id ?? ''}
        onChange={(e) => {
          if (e.target.value === ADD_MODEL) {
            setAdding(true);
            return;
          }
          choose(options.find((o) => o.id === e.target.value) ?? null);
        }}
        fullWidth
        /*
          The label stays on the notch even with nothing chosen, and the empty value draws itself
          as "Custom sensor". Left to itself MUI does the opposite of both: it drops the label
          into the box as placeholder text and renders the empty row as nothing, so a sensor with
          no model showed a box labelled "Sensor model" and containing silence — the one state
          where it most needs to say what it is.
        */
        slotProps={{
          inputLabel: { shrink: true },
          select: {
            displayEmpty: true,
            renderValue: (value) => {
              const chosen = options.find((o) => o.id === value);
              return chosen ? (
                <ModelRow option={chosen} />
              ) : (
                <Box sx={{ color: 'text.secondary' }}>Custom sensor</Box>
              );
            },
            MenuProps: { slotProps: { paper: { sx: { maxHeight: MENU_MAX_HEIGHT } } } },
          },
        }}
      >
        {/*
          Cutting the link to the catalogue is a choice about the model, so it belongs in the list
          of models rather than in a button beside it — which is what `Customise` used to be, and
          did exactly this.
        */}
        <MenuItem value="" sx={MENU_ITEM_SX}>
          <Box sx={{ color: 'text.secondary' }}>Custom sensor</Box>
        </MenuItem>

        {/*
          Grouped under the maker, because a part number does not say who made it.

          Flattened into one array rather than nested: a `Select` reads its children to find the
          one whose `value` matches, and a group wrapped in its own element would hide the rows
          from that search.
        */}
        {byManufacturer(options).flatMap(([maker, models]) => [
          <ListSubheader key={`h-${maker}`} sx={SUBHEADER_SX}>
            {maker}
          </ListSubheader>,
          ...models.map((option) => (
            <MenuItem key={option.id} value={option.id} sx={MENU_ITEM_SX}>
              <ModelRow
                option={option}
                onDelete={
                  userModels.some((m) => m.id === option.id)
                    ? () => removeModel(option.id)
                    : undefined
                }
              />
            </MenuItem>
          )),
        ])}

        <Divider />
        <MenuItem value={ADD_MODEL} sx={MENU_ITEM_SX}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, color: 'primary.main' }}>
            <AddIcon sx={{ fontSize: 16 }} />
            Add model
          </Box>
        </MenuItem>
      </TextField>


      <AddModelDialog
        open={adding}
        onClose={() => setAdding(false)}
        // Point this sensor at the type that was just defined.
        onCreated={(id) => updateSensor(sensor.id, { specId: id, custom: undefined, override: undefined })}
      />

      {spec && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          {spec.datasheetUrl && (
            <Link
              href={spec.datasheetUrl}
              target="_blank"
              rel="noreferrer"
              variant="caption"
              sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.25 }}
            >
              Datasheet <OpenInNewIcon sx={{ fontSize: 12 }} />
            </Link>
          )}
          {overridden && (
            <Chip
              size="small"
              variant="outlined"
              label="Overridden"
              onDelete={() => updateSensor(sensor.id, { override: undefined })}
            />
          )}
        </Box>
      )}
    </Box>
  );
}
