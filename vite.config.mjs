import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  optimizeDeps: { include: ['three/addons/loaders/HDRLoader.js', 'three/addons/postprocessing/SMAAPass.js'] },
  build: { chunkSizeWarningLimit: 850 },
});
