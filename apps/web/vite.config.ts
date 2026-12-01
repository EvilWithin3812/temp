/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

const API = 'http://localhost:3000';

export default defineConfig(({ mode }) => {
  // Same env files Vite itself reads (the root is the working directory, apps/web).
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return {
    plugins: [react()],
    // Local backend (apps/api on :3000). Lets VITE_API_URL=/api work without CORS; /media serves uploaded photos.
    // Shared post links (/p/<id>) go to the API's preview page only with the real API; on mocks the
    // app's own /p/:postId route sends them to the post. `^/p/` so /plans and /post stay in the app.
    server: {
      proxy: {
        '/api': API,
        '/media': API,
        ...(env.VITE_API_URL ? { '^/p/': API } : {}),
      },
    },
    test: {
      environment: 'jsdom',
      setupFiles: ['./src/test/setup.ts'],
      css: { modules: { classNameStrategy: 'non-scoped' } },
    },
  };
});
