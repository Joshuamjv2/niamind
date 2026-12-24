import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  plugins: [tanstackRouter({ target: 'react', autoCodeSplitting: true }), react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { port: 5173 },
  build: {
    sourcemap: false,
    // what several screens share travels as one file, not as dozens of tiny ones (each is a trip to the server)
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            // libraries hardly change, so people keep this one from one release to the next
            { name: 'vendor', test: /[\\/]node_modules[\\/]/, minShareCount: 3, priority: 2 },
            { name: 'shared', test: /[\\/]src[\\/]/, minShareCount: 3, priority: 1 },
          ],
        },
      },
    },
  },
});
