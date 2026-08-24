/**
 * One size, one row height and one label for every box in the sensor panel.
 *
 * A point below the body default, which is what buys the height back: the figures stay readable
 * at 13 px in a monospaced face, and twelve boxes at a shorter row is the difference between
 * reading a whole sensor at once and scrolling for the last of it.
 */
import { MENU_HOVER, MENU_SELECTED, MENU_SELECTED_HOVER } from '../theme';

export const FIELD_FONT = 13;
export const FIELD_PAD = '6px';
/** The notch label, the same on every box. */
export const FIELD_LABEL_FONT = 12;

/**
 * What a box in this panel comes out at: `FIELD_PAD` either side of one 13 px line, plus the two
 * borders. Measured from the rendered field rather than derived, because the line height is the
 * browser's and the font's business and there is no honest way to compute it here.
 *
 * Written down because the sensor rows have to stand exactly as tall. They are boxes of the same
 * family in the same column, and cannot ask MUI what height it chose.
 */
export const FIELD_HEIGHT = 31;

/**
 * Applied to the panel, not to each box.
 *
 * Every control here is a `TextField`, plain or `select`, so one rule reaches all of them. That
 * is the reason the model picker stopped being an `Autocomplete`: it padded its own wrapper as
 * well as its input, at a specificity an ancestor's `sx` could not reach, and so stood five
 * pixels taller than everything beside it for no reason a reader could see.
 */
export const FIELD_SX = {
  '& .MuiOutlinedInput-root': { fontSize: FIELD_FONT },
  '& .MuiOutlinedInput-input': {
    fontSize: FIELD_FONT,
    paddingTop: FIELD_PAD,
    paddingBottom: FIELD_PAD,
  },
  '& .MuiSelect-select.MuiSelect-select': {
    fontSize: FIELD_FONT,
    paddingTop: FIELD_PAD,
    paddingBottom: FIELD_PAD,
    minHeight: 'unset',
  },
  '& .MuiInputLabel-root': { fontSize: FIELD_LABEL_FONT },
} as const;

/** How far a dropdown may grow before it scrolls, so a long catalogue cannot fill the window. */
export const MENU_MAX_HEIGHT = 320;

/** One row in either dropdown: the same height, type size and padding in both. */
export const MENU_ITEM_SX = {
  fontSize: FIELD_FONT,
  minHeight: 32,
  py: 0.5,
  /*
    Both dropdowns take this, so the pointer is answered the same way in each.

    The class names are doubled to win on specificity. A `Select` opens with the chosen row
    already focused, so it carries `Mui-selected` and `Mui-focusVisible` at once, and MUI styles
    that pair with a two-class rule — which beats a one-class rule from `sx` however late it is
    written. Measured, not guessed: the row came back `rgba(30, 121, 211, 0.2)`, MUI's blue, not
    the colour asked for here.
  */
  '&:hover': { bgcolor: MENU_HOVER },
  '&.Mui-focusVisible.Mui-focusVisible': { bgcolor: MENU_HOVER },
  '&.Mui-selected.Mui-selected': { bgcolor: MENU_SELECTED },
  '&.Mui-selected.Mui-selected.Mui-focusVisible': { bgcolor: MENU_SELECTED },
  '&.Mui-selected.Mui-selected:hover': { bgcolor: MENU_SELECTED_HOVER },
} as const;
