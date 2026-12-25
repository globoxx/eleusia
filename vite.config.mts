import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

const backend = 'http://localhost:5000'

export default defineConfig({
  plugins: [react(), {
    name: 'lazy-module-urls',
    // Keep retry URLs tied to this HTML build without preloading either module.
    transformIndexHtml(_, { bundle }) {
      const modules = bundle
        ? Object.values(bundle).flatMap(chunk =>
          chunk.type === 'chunk' && chunk.isDynamicEntry ? [[chunk.name, chunk.fileName]] : [])
        : [['AIModel', 'src/components/AIModel.ts'], ['ScoreChart', 'src/components/ScoreChart.tsx']]
      return modules.map(([name, file]) => ({
        tag: 'meta', attrs: { name: 'module-' + name, content: '/' + file }
      }))
    }
  }],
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
