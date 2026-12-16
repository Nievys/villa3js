import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  optimizeDeps: {
    include: ['three/addons/loaders/HDRLoader.js', 'three/addons/postprocessing/SMAAPass.js', 'three/addons/objects/Reflector.js'],
  },
  build: { chunkSizeWarningLimit: 850 },
});
