import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  optimizeDeps: {
    include: ['lucide-react', 'motion/react', 'react-router', 'zod', '@simplewebauthn/browser'],
  },
  server: {
    host: 'localhost',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replaceAll('\\', '/');
          if (
            normalized.includes('node_modules/react/') ||
            normalized.includes('node_modules/react-dom/')
          ) {
            return 'react-vendor';
          }
          if (normalized.includes('node_modules/react-router')) {
            return 'router-vendor';
          }
          if (normalized.includes('node_modules/motion')) {
            return 'motion-vendor';
          }
          if (normalized.includes('node_modules/lucide-react')) {
            return 'icons-vendor';
          }
          if (normalized.includes('node_modules/zod')) {
            return 'zod-vendor';
          }
          return undefined;
        },
      },
    },
  },
});
