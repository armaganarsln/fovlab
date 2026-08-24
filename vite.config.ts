import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    rollupOptions: {
      /**
       * A chunk cycle is a broken build, so it stops being a warning.
       *
       * This one shipped: two vendor chunks importing each other, rollup saying so on every
       * build, and the app dying at load on `Cannot read properties of undefined` with nothing
       * but a white page. Nobody saw it because the production bundle is not what `npm run dev`
       * serves — dev does not chunk at all — and the warning scrolled past above the size table.
       */
      onwarn(warning, defaultHandler) {
        if (warning.message.includes('Circular chunk')) {
          throw new Error(`${warning.message}\nA chunk cycle blanks the page at load.`);
        }
        defaultHandler(warning);
      },
      output: {
        // three.js and MUI change far less often than this app does; splitting them keeps a
        // redeploy from invalidating a megabyte of unchanged vendor code in everyone's cache.
        //
        // React gets its own chunk, and that is not for caching. It is the one dependency both
        // of the others share, so without a chunk of its own rollup hoists it into whichever of
        // them it reaches first and the other imports it back across the boundary — a cycle,
        // which rollup reports and then emits anyway. At load the `mui` chunk ran before the
        // chunk holding the JSX runtime had initialised, and the whole app died on
        // `Cannot read properties of undefined (reading 'jsx')` with a blank page. React depends
        // on neither of them, so a chunk of its own has nothing to point back at.
        // Matched on the module path rather than by package name. The name form silently failed
        // to move React at all — it is CommonJS, so it reaches rollup as a generated proxy whose
        // id is not `react` — leaving a 60-byte chunk and the cycle exactly where it was.
        manualChunks(id: string) {
          if (!id.includes('node_modules')) return undefined;
          // Anchored at `node_modules/`, because `@emotion/react` also ends in `/react/` and an
          // unanchored test put half of emotion in the React chunk — which then depended on MUI,
          // which is the same cycle again wearing a different name.
          if (/node_modules[\\/](@mui|@emotion)[\\/]/.test(id)) return 'mui';
          if (/node_modules[\\/](three|@react-three)[\\/]/.test(id)) return 'three';
          if (/node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'react';
          return undefined;
        },
      },
    },
    chunkSizeWarningLimit: 900,
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
