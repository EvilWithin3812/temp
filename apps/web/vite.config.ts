/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const API = 'http://localhost:3000';

/**
 * Drops media files nothing in the build points to. The mock's sample video is only used by the
 * in-browser mock, which a live build leaves out, but Vite would still copy the file into dist.
 */
function dropUnusedMedia(): Plugin {
  return {
    name: 'circle:drop-unused-media',
    apply: 'build',
    generateBundle(_options, bundle) {
      const files = Object.values(bundle);
      const text = files.map((f) => (f.type === 'chunk' ? f.code : typeof f.source === 'string' ? f.source : '')).join('\n');
      for (const [fileName, file] of Object.entries(bundle)) {
        const baseName = fileName.split('/').pop() ?? fileName;
        if (file.type === 'asset' && /\.(mp4|jpe?g|png|webp|svg)$/.test(fileName) && !text.includes(baseName)) delete bundle[fileName];
      }
    },
  };
}

export default defineConfig(({ mode }) => {
  // Same env files Vite itself reads (the root is the working directory, apps/web).
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return {
    plugins: [react(), dropUnusedMedia()],
    // Local backend (apps/api on :3000). Lets VITE_API_URL=/api work without CORS; /media serves uploaded photos.
    // Shared links (/p/<id> posts, /s/<kind>/<id> rides, games, listings, Lost & Found) go to the API's
    // preview page only with the real API; on mocks the app's own /p/:postId and /s/:kind/:id routes
    // send them on. `^/p/` and `^/s/` so /plans, /post and the like stay in the app.
    server: {
      proxy: {
        '/api': API,
        '/media': API,
        ...(env.VITE_API_URL ? { '^/p/': API, '^/s/': API } : {}),
      },
    },
    test: {
      environment: 'jsdom',
      setupFiles: ['./src/test/setup.ts'],
      css: { modules: { classNameStrategy: 'non-scoped' } },
    },
  };
});
