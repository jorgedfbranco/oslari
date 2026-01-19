import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { copyFileSync, mkdirSync, existsSync } from 'fs';

// Plugin to copy static assets after build
function copyStaticAssets() {
  return {
    name: 'copy-static-assets',
    closeBundle() {
      const distDir = path.resolve(__dirname, 'dist/renderer');
      if (!existsSync(distDir)) {
        mkdirSync(distDir, { recursive: true });
      }
      // Copy CSS files
      copyFileSync(
        path.resolve(__dirname, 'renderer/hljs.css'),
        path.resolve(distDir, 'hljs.css')
      );
      copyFileSync(
        path.resolve(__dirname, 'renderer/styles.css'),
        path.resolve(distDir, 'styles.css')
      );
      // Copy icon
      copyFileSync(
        path.resolve(__dirname, 'renderer/icon.svg'),
        path.resolve(distDir, 'icon.svg')
      );
    }
  };
}

export default defineConfig({
  plugins: [react(), copyStaticAssets()],
  root: 'renderer',
  base: './',
  build: {
    outDir: '../dist/renderer',
    emptyDirFirst: true,
    rollupOptions: {
      input: path.resolve(__dirname, 'renderer/index.html'),
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'renderer'),
      '@types': path.resolve(__dirname, 'src/types'),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
