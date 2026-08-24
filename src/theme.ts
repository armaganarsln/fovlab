/** Roboto for the interface, Roboto Mono for every number an engineer reads off the screen. */

import { createTheme } from '@mui/material/styles';

/**
 * The interface face, for anywhere that needs to name it explicitly rather than inherit it.
 *
 * The theme sets this as the default, so almost nothing should reach for it: everything is in it
 * already. The exception is the numbers, which are deliberately not — see `MONO`.
 */
export const DISPLAY = "'Prompt', Roboto, 'Helvetica Neue', Arial, sans-serif";

/**
 * Width of the little caption that labels a segmented control — Shape, Drag, Range. Shared so the
 * three option groups start on the same x even though they live in different panels.
 */
export const CONTROL_LABEL_WIDTH = 58;

/** The caption that labels a control. `text.secondary` alone reads as disabled next to the rows. */
export const CONTROL_LABEL_SX = {
  // Darker than the surrounding captions, but not bold — the weight read as shouting.
  color: 'text.primary',
  fontWeight: 500,
  // Two-word labels have to stay on one line, or the column stops lining up.
  whiteSpace: 'nowrap',
} as const;

export const MONO = "'Roboto Mono', ui-monospace, SFMono-Regular, Menlo, monospace";

/**
 * The house palette. Six fixed colours, so anything added later picks from these rather than
 * inventing a neighbouring shade.
 */
export const PALETTE = {
  blue: '#1E79D3',
  slate: '#495F81',
  sky: '#B0CED7',
  orange: '#FFA52C',
  offWhite: '#F1F1F1',
  grey: '#BFBFBF',
} as const;

/**
 * The fill under a chosen segment: the sidebar's off-white, a step down.
 *
 * Grey rather than a colour, because a segment group is a place to read a choice from, not a
 * thing to be drawn to — and one step, not two: enough to read as pressed against the white card
 * behind it, not so much that it competes with the divider grey a shade further down.
 */
export const SEGMENT_FILL = '#E4E4E4';


/** Panel headers: the sky at low alpha, so a header separates without becoming a second colour. */
export const HEADER_TINT = 'rgba(176, 206, 215, 0.38)';
/**
 * A row of a dropdown under the pointer, and the row already chosen.
 *
 * MUI's own are four and eight percent black, which on a white menu is a shade nobody sees: the
 * lists gave no sign of what the pointer was on. The sky at low alpha instead — the same colour
 * the panel headers are tinted with, so a menu belongs to the panel it opened from — at three
 * strengths, so hovering a chosen row still says something.
 */
export const MENU_HOVER = 'rgba(176, 206, 215, 0.32)';
export const MENU_SELECTED = 'rgba(176, 206, 215, 0.58)';
export const MENU_SELECTED_HOVER = 'rgba(176, 206, 215, 0.75)';

/** Enough lift to read as a raised card on the off-white sidebar, not a drop shadow. */
export const CARD_SHADOW = '0 1px 3px rgba(73, 95, 129, 0.16)';

export const theme = createTheme({
  palette: {
    mode: 'light',
    primary: { main: PALETTE.blue, light: PALETTE.sky, dark: PALETTE.slate, contrastText: '#FFFFFF' },
    secondary: { main: PALETTE.slate, light: PALETTE.sky, dark: '#33455F', contrastText: '#FFFFFF' },
    error: { main: '#B3261E', light: '#F9DEDC', dark: '#8C1D18', contrastText: '#FFFFFF' },
    // Orange carries dark text: white on it is about 1.9:1, which is unreadable.
    warning: { main: PALETTE.orange, light: '#FFE3B8', dark: '#B36F00', contrastText: '#16202E' },
    success: { main: '#3F6B2B' },
    background: { default: PALETTE.offWhite, paper: '#FFFFFF' },
    text: { primary: '#16202E', secondary: PALETTE.slate },
    divider: PALETTE.grey,
  },
  shape: { borderRadius: 12 },
  typography: {
    fontFamily: "'Prompt', Roboto, 'Helvetica Neue', Arial, sans-serif",
    h6: { fontSize: '1rem', fontWeight: 500, letterSpacing: 0.15 },
    subtitle2: { fontSize: '0.75rem', fontWeight: 500, letterSpacing: 0.5 },
    button: { textTransform: 'none', fontWeight: 500, letterSpacing: 0.1 },
    caption: { fontSize: '0.6875rem', letterSpacing: 0.4 },
  },
  components: {
    MuiTextField: { defaultProps: { size: 'small', variant: 'outlined' } },
    MuiButton: { defaultProps: { disableElevation: true } },
    MuiPaper: { defaultProps: { elevation: 0 } },
    MuiTooltip: { defaultProps: { enterDelay: 500 } },
    /**
     * A selected segment takes `SEGMENT_FILL` rather than MUI's own grey.
     *
     * Not because the default was the wrong kind of colour, but because it was an unnamed one:
     * `rgba(0, 0, 0, 0.08)` is whatever the white behind it happens to make of it, and nothing
     * else in this file could refer to it. A token can be matched, darkened, or changed once.
     *
     * Set here rather than on the three groups that prompted it, including the export dialog's:
     * a selected segment should look the same wherever it is, and the odd one out would be
     * whichever was left on the default.
     */
    MuiToggleButton: {
      styleOverrides: {
        root: {
          '&.Mui-selected': {
            backgroundColor: SEGMENT_FILL,
            '&:hover': { backgroundColor: '#DADADA' },
            /*
              The rule that divides one segment from the next.
              
              A group overlaps its buttons by a pixel and makes every non-first button's left
              border transparent, so the line you see between two of them is the left one's right
              border. Fill a button and its own background covers that overlap — which is why the
              divider vanished on whichever side of the selection had a neighbour, and why it was
              only ever noticed on the pair, where selecting the second leaves no line at all.
            */
            '&:not(:first-of-type)': { borderLeftColor: PALETTE.grey },
          },
        },
      },
    },
    MuiCssBaseline: {
      styleOverrides: {
        'html, body, #root': { height: '100%', overflow: 'hidden' },
      },
    },
  },
});
