import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'

// Standalone build for the QC-0 trial page. It does NOT touch the main Office build
// (index.html, Worker, CSP). Output goes to dist/gis-uji and is served at /gis-uji/
// when its contents are copied next to the main assets. Remove it by not copying it.
// See docs/GIS_QUICK_COUNT_SCOPE_AMENDMENT_2026-12-29.md.
const here = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig({
  root: here,
  base: '/',
  publicDir: false,
  build: {
    outDir: resolve(here, 'dist/gis-uji'),
    emptyOutDir: true,
    assetsDir: 'gis-uji/assets',
    rollupOptions: { input: resolve(here, 'gis-uji/index.html') },
  },
})
