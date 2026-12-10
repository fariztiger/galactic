import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The preview is served through a proxied host, so the dev server has to accept
// it. `allowedHosts: true` is safe here: this app has no backend and no secrets.
export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    allowedHosts: true,
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
    allowedHosts: true,
  },
});
