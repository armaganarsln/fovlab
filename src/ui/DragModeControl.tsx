/**
 * The Off / Move / Rotate control, in the app bar.
 *
 * It sat in Display, among the switches that decide what is drawn. It does not decide that: it
 * decides whether a pointer on a viewport moves a sensor or only looks at one, which is a mode
 * the whole window is in. Modes belong where the window's own controls are, beside the frame it
 * is signed in — and out of a panel you can collapse, since collapsing it left the mode on with
 * nothing on screen saying so.
 */

import { useEffect, useRef, useState } from 'react';
import Box from '@mui/material/Box';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useStore } from '../store/useStore';
import { CONTROL_LABEL_SX } from '../theme';
import HintPopper, { HINT_DELAY_MS } from './HintPopper';

export default function DragModeControl() {
  const dragMode = useStore((s) => s.dragMode);
  const setDragMode = useStore((s) => s.setDragMode);
  const hintOpen = useStore((s) => s.dragHintOpen);
  const paneHintOpen = useStore((s) => s.paneHintOpen);
  const dismissDragHint = useStore((s) => s.dismissDragHint);
  const anchor = useRef<HTMLDivElement>(null);

  /**
   * Held back after the app opens, the same as the pane hint — and then held back again until
   * that one has gone. Two cards at once is not twice the guidance; it is a queue to clear.
   */
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), HINT_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);

  // Touching the control is the same answer as reading about it.
  const choose = (mode: typeof dragMode) => {
    setDragMode(mode);
    dismissDragHint();
  };

  return (
    <Box ref={anchor} sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
      <Typography variant="caption" sx={{ ...CONTROL_LABEL_SX, flexShrink: 0 }}>
        Drag
      </Typography>
      <ToggleButtonGroup
        size="small"
        exclusive
        value={dragMode}
        onChange={(_, v) => v && choose(v)}
      >
        <ToggleButton value="off" sx={{ px: 1.25, py: 0.25 }}>
          Off
        </ToggleButton>
        <ToggleButton value="translate" sx={{ px: 1.25, py: 0.25 }}>
          Move
        </ToggleButton>
        <ToggleButton value="rotate" sx={{ px: 1.25, py: 0.25 }}>
          Rotate
        </ToggleButton>
      </ToggleButtonGroup>

      <HintPopper
        open={waited && hintOpen && !paneHintOpen}
        anchorEl={anchor.current}
        placement="bottom-start"
        pointerFrom="left"
        onDismiss={dismissDragHint}
      >
        Use this to place sensors by hand: <strong>Move</strong> drags one across the vehicle and
        snaps it to the bodywork, <strong>Rotate</strong> turns it where it stands. Leave it
        <strong> Off</strong> and a drag only moves the view.
      </HintPopper>
    </Box>
  );
}
