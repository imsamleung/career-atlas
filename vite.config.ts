import { defineConfig } from 'vite'

// Vite only bundles the interface. The local HTTP server never serves project files.
export default defineConfig({
  root: 'dashboard',
  publicDir: false,
  envDir: false,
  build: { outDir: 'dist', sourcemap: false, emptyOutDir: true },
})
