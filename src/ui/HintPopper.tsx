import type { ReactNode } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Fade from '@mui/material/Fade';
import Paper from '@mui/material/Paper';
import Popper from '@mui/material/Popper';
import type { PopperPlacementType } from '@mui/material/Popper';
import Typography from '@mui/material/Typography';

/**
 * How long the opening layout is left to itself before a hint appears.
 *
 * Shorter than the pause you actually see: the timer only starts once React has mounted and the
 * first frame is up, and on a cold load that is a second or two on its own. Five seconds here
 * landed at about seven on screen.
 */
export const HINT_DELAY_MS = 1000;

/**
 * The card the app uses to point at one of its own controls.
 *
 * One component rather than one per hint, because "the same design" is a thing to share, not a
 * thing to copy: the second copy is where the two start drifting.
 */
export default function HintPopper({
  open,
  anchorEl,
  placement = 'bottom-end',
  pointerFrom = 'right',
  onDismiss,
  children,
}: {
  open: boolean;
  anchorEl: HTMLElement | null;
  placement?: PopperPlacementType;
  /** Which end of the card's top edge the pointer sits under. */
  pointerFrom?: 'left' | 'right';
  onDismiss(): void;
  children: ReactNode;
}) {
  return (
    <Popper
      open={open && Boolean(anchorEl)}
      anchorEl={anchorEl}
      placement={placement}
      transition
      modifiers={[{ name: 'offset', options: { offset: [0, 12] } }]}
      sx={{ zIndex: 1300 }}
    >
      {({ TransitionProps }) => (
        <Fade {...TransitionProps} timeout={220}>
          <Paper
            sx={{
              position: 'relative',
              maxWidth: 288,
              p: 1.75,
              borderRadius: 1.5,
              // No border. A border is a line the pointer has to meet exactly, and at a rounded
              // corner it cannot — which is what left a notch here twice. The shadow gives the
              // card its edge instead, and the pointer is simply more of the same paper.
              boxShadow: '0 8px 26px rgba(22, 32, 46, 0.22)',
              '&::before': {
                content: '""',
                position: 'absolute',
                top: -6,
                // Clear of the corner radius, so the pointer sits on the straight run of the edge.
                [pointerFrom]: 24,
                width: 14,
                height: 14,
                bgcolor: 'background.paper',
                transform: 'rotate(45deg)',
                borderRadius: '3px 0 0 0',
              },
            }}
          >
            {/* The wordmark's face: this is the app talking, not another panel label. */}
            <Typography
              sx={{
                fontSize: 13.5,
                // Light: the sidebar's headings and labels carry this face at 500 and 600, so
                // running copy in it has to sit below them or the card reads as a heading.
                fontWeight: 400,
                lineHeight: 1.55,
                color: 'text.primary',
              }}
            >
              {children}
            </Typography>
            <Box sx={{ display: 'flex', justifyContent: 'flex-end', mt: 1 }}>
              <Button
                size="small"
                variant="contained"
                onClick={onDismiss}
                sx={{ py: 0.25, px: 1.75, fontWeight: 600 }}
              >
                Got it
              </Button>
            </Box>
          </Paper>
        </Fade>
      )}
    </Popper>
  );
}
