import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  plugins: [react()],
  build: {
    manifest: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('commonjsHelpers')) return 'vendor-react';
          if (!id.includes('node_modules')) return;
          if (id.includes('@douyinfe/semi')) return 'vendor-semi';
          if (id.includes('pixi')) return 'vendor-pixi';
          if (id.includes('vis-network') || id.includes('vis-data')) return 'vendor-vis';
          if (id.includes('react') || id.includes('@babel/runtime')) return 'vendor-react';
        },
      },
    },
  },
  resolve: {
    alias: {
      '@ai-novel/shared-types': fileURLToPath(new URL('../../packages/shared-types/src/index.ts', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
});
