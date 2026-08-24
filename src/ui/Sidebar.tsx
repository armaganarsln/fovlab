import Box from '@mui/material/Box';
import { useStore } from '../store/useStore';
import CoverageReport from './CoverageReport';
import DisplayPanel from './DisplayPanel';
import SensorMetrics from './SensorMetrics';
import ShortcutsPanel from './ShortcutsPanel';
import VehicleSensorTabs from './VehicleSensorTabs';

/**
 * Two regions, and the line between them is what each half is for.
 *
 * Above: the controls — the vehicle, the sensors, what is drawn. A column that grows with the
 * layout and scrolls, because a bus with twenty sensors has more to set than a car with two.
 *
 * Below, pinned: the readings. They were at the bottom of that same scroll, which is exactly
 * where a measurement is least use — the whole point of the footprint area is to watch it move
 * while the range above it is being dragged, and it had scrolled off the screen by then. Held
 * here they are always in view, and the eye learns one place to look for an answer.
 *
 * Capped at half the height, because it is the controls that must always be reachable: a
 * measurement nobody can get to the field for is worse than one that has to be scrolled.
 */
export default function Sidebar() {
  const width = useStore((s) => s.sidebarWidth);

  return (
    <Box
      component="aside"
      sx={{
        width,
        flexShrink: 0,
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
        overflow: 'hidden',
        // Off-white behind the cards, so each panel reads as a raised surface.
        bgcolor: 'background.default',
      }}
    >
      <Box sx={{ flexGrow: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', px: 1.5, pt: 1.5 }}>
        <VehicleSensorTabs />
        <DisplayPanel />
        <ShortcutsPanel />
      </Box>

      <Box
        sx={{
          flexShrink: 0,
          maxHeight: '50%',
          overflowY: 'auto',
          overflowX: 'hidden',
          px: 1.5,
          pt: 1.5,
          pb: 1.5,
          // A rule, not a shadow: the cards below already stand off the sidebar, and a second
          // raised edge under them would read as a third panel rather than as a boundary.
          borderTop: 1,
          borderColor: 'divider',
          // Cards carry their own bottom margin; the last one would double the padding here.
          '& > :last-child': { mb: 0 },
        }}
      >
        <SensorMetrics />
        <CoverageReport />
      </Box>
    </Box>
  );
}
