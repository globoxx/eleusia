import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

const backend = 'http://localhost:5000'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 3000,
    strictPort: true,
    proxy: {
      '/socket.io': { target: backend, ws: true },
      '/thumbnails': backend
    }
  },
  build: {
    outDir: 'build',
    assetsDir: 'static',
    manifest: 'asset-manifest.json'
  },
  test: {
    globals: false,
    clearMocks: true,
    environment: 'jsdom',
    setupFiles: ['./src/setupTests.ts'],
    include: ['src/**/*.test.{ts,tsx}']
  }
})
