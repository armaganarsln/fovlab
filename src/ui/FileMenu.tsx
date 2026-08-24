/**
 * The two arrows in the app bar: everything in, and everything out.
 *
 * They were a `File` button and an `Image` button, which put the layout under one heading and a
 * picture of it under another — and left importing buried two clicks inside a menu whose name did
 * not mention it. Direction is the thing that actually distinguishes these: one arrow brings a
 * file in, the other sends one out, and what kind of file is the second question, asked in the
 * menu rather than in the toolbar.
 *
 * Import has no menu because there is only one thing to import. Export has one because there are
 * two things to send out, and they are different in kind: the layout is the work, the drawing is
 * a picture of it.
 *
 * `drawing` rather than `image`, which is what this said and what half of it is not: two of the
 * four formats on offer are vector, and a PDF is not an image by any reading. A drawing is what
 * the tool makes and what every one of them carries.
 */

import { useRef, useState } from 'react';
import Divider from '@mui/material/Divider';
import DownloadIcon from '@mui/icons-material/FileDownloadOutlined';
import Button from '@mui/material/Button';
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Snackbar from '@mui/material/Snackbar';
import Tooltip from '@mui/material/Tooltip';
import UploadIcon from '@mui/icons-material/FileUploadOutlined';
import { downloadLayout, readLayoutFile } from '../store/persist';
import { FIELD_FONT } from './fieldMetrics';
import { currentLayout, useStore } from '../store/useStore';

/**
 * An outlined `Button` with no label rather than an `IconButton`.
 *
 * An icon button is round by definition — MUI states the radius as 50% and wins whatever an `sx`
 * says — and these want to be the rounded squares the rest of the bar is made of. A button with
 * its minimum width taken away is that shape already, and asks for no argument.
 */
/** A step under the item's own line, which is the panel's size. Explains rather than names. */
const MENU_SECONDARY_FONT = 11.5;

const ARROW_SX = {
  minWidth: 0,
  px: 1,
  py: 0.5,
  color: 'secondary.main',
  borderColor: 'divider',
  '&:hover': { borderColor: 'primary.main', color: 'primary.main' },
} as const;

export default function FileMenu({ onExportDrawing }: { onExportDrawing: () => void }) {
  const importLayout = useStore((s) => s.importLayout);
  const requestFit = useStore((s) => s.requestFit);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);

  const onImport = async (file: File | undefined) => {
    if (!file) return;
    try {
      importLayout(await readLayoutFile(file));
      requestFit();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That file could not be read.');
    }
  };

  return (
    <>
      <Tooltip title="Export">
        <Button
          size="small"
          variant="outlined"
          sx={ARROW_SX}
          aria-label="Export"
          onClick={(e) => setAnchor(e.currentTarget)}
        >
          <DownloadIcon sx={{ fontSize: 19 }} />
        </Button>
      </Tooltip>

      <Tooltip title="Import layout">
        <Button
          size="small"
          variant="outlined"
          sx={ARROW_SX}
          aria-label="Import layout"
          onClick={() => fileRef.current?.click()}
        >
          <UploadIcon sx={{ fontSize: 19 }} />
        </Button>
      </Tooltip>

      {/*
        Set in the panel's own type size rather than MUI's menu default, which is the body size —
        two steps above everything else on screen. A menu of two items was carrying the largest
        text in the app for being the least often seen.
      */}
      <Menu
        anchorEl={anchor}
        open={Boolean(anchor)}
        onClose={() => setAnchor(null)}
        slotProps={{
          paper: {
            sx: {
              '& .MuiListItemText-primary': { fontSize: FIELD_FONT },
              '& .MuiListItemText-secondary': { fontSize: MENU_SECONDARY_FONT },
            },
          },
        }}
      >
        <MenuItem
          onClick={() => {
            setAnchor(null);
            downloadLayout(currentLayout());
          }}
        >
          <ListItemIcon>
            <DescriptionOutlinedIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText
            primary="Export layout"
            secondary="Vehicle, sensors and any models they use"
          />
        </MenuItem>
        <Divider />
        <MenuItem
          onClick={() => {
            setAnchor(null);
            onExportDrawing();
          }}
        >
          <ListItemIcon>
            <ImageOutlinedIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText primary="Export drawing" secondary="A picture of the panes, fitted first" />
        </MenuItem>
      </Menu>

      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(e) => {
          void onImport(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      <Snackbar
        open={Boolean(error)}
        autoHideDuration={6000}
        onClose={() => setError(null)}
        message={error ?? ''}
      />
    </>
  );
}
