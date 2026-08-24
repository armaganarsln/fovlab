import { useState } from 'react';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Typography from '@mui/material/Typography';
import SensorList from './SensorList';
import VehiclePanel from './VehiclePanel';
import { CARD_SHADOW, HEADER_TINT } from '../theme';

type Tab = 'vehicle' | 'sensors';

const TABS: ReadonlyArray<[Tab, string]> = [
  ['vehicle', 'Vehicle'],
  ['sensors', 'Sensors'],
];

/**
 * The Vehicle and Sensors sections, as one card with two headers.
 *
 * They were two accordions in a stack of five, and the two that matter most were the two most
 * often shut: a sensor list long enough to be worth reading pushed the vehicle's dimensions off
 * the screen, so people closed one to see the other. A switch does that closing for them, and
 * costs one header row instead of two.
 *
 * Built to sit where the header of any other panel sits — same height, same uppercase label —
 * because it *is* one, just split in two.
 *
 * The tab in force is filled solid in slate, the colour every panel title is already written in.
 * Not blue: in this app blue means *do something* — Add, the links, the export buttons — and a
 * tab is a place you are, not an action you take. Not white either, which is what this was and
 * what made it weak: a pale tab beside a pale tint is two shades of the same nothing, and the
 * eye had to hunt for which one was live.
 *
 * With the two fills that far apart the strip needs no rules inside it. The only line is the one
 * under the whole header, which is the line every other panel already draws.
 *
 * The panel not in force is unmounted rather than hidden. `SensorList` depends on that: see the
 * note there about which selection opens a row.
 */
export default function VehicleSensorTabs() {
  const [tab, setTab] = useState<Tab>('vehicle');

  return (
    <Box
      sx={{
        bgcolor: 'background.paper',
        border: 1,
        borderColor: 'divider',
        borderRadius: 2,
        // The tint would otherwise square off the top corners.
        overflow: 'hidden',
        boxShadow: CARD_SHADOW,
        mb: 1.5,
      }}
    >
      <Box sx={{ display: 'flex', borderBottom: 1, borderColor: 'divider' }}>
        {TABS.map(([value, label]) => {
          const on = tab === value;
          return (
            <ButtonBase
              key={value}
              onClick={() => setTab(value)}
              sx={{
                flex: 1,
                minHeight: 44,
                px: 2,
                justifyContent: 'flex-start',
                bgcolor: on ? 'secondary.main' : HEADER_TINT,
                transition: 'background-color 160ms ease',
                '&:hover': { bgcolor: on ? 'secondary.dark' : 'rgba(176, 206, 215, 0.58)' },
              }}
            >
              <Typography
                variant="subtitle2"
                sx={{
                  textTransform: 'uppercase',
                  color: on ? 'secondary.contrastText' : 'secondary.main',
                  fontWeight: on ? 700 : 600,
                  letterSpacing: 0.8,
                }}
              >
                {label}
              </Typography>
            </ButtonBase>
          );
        })}
      </Box>

      {/* No padding tricks: the sensor rows pull themselves out to the card's edge. */}
      <Box sx={{ px: 2, py: 2 }}>
        {tab === 'vehicle' ? <VehiclePanel /> : <SensorList />}
      </Box>
    </Box>
  );
}
