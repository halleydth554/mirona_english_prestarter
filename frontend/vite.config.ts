import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { audioManifest } from './content/audio';
import { approvedClip } from './domain/audio';

const root = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig(({ mode }) => ({
  root,
  base: './',
  envDir: false,
  envPrefix: 'MIRONA_V2_PUBLIC_',
  publicDir: false,
  server: { host: '127.0.0.1', port: 4282, strictPort: true, fs: { allow: [root] } },
  preview: { host: '127.0.0.1', port: 4283, strictPort: true },
  build: { rollupOptions: { input: {
    student: fileURLToPath(new URL(mode === 'learning-check' ? './learning-lab.html' : './index.html', import.meta.url)),
    auth: fileURLToPath(new URL('./auth.html', import.meta.url)),
    ...(mode !== 'learning-check' && { management: fileURLToPath(new URL('./management.html', import.meta.url)) }),
  } } },
  esbuild: { jsx: 'automatic' },
  plugins: [{
    name: 'mirona-approved-assets',
    apply: 'build',
    generateBundle() {
      for (const name of ['Andika', 'Bricolage']) {
        const fileName = name + '-OFL.txt';
        const source = readFileSync(new URL('./assets/branding/' + fileName, import.meta.url));
        this.emitFile({ type: 'asset', fileName: 'licenses/' + fileName, source });
      }
      const emitted = new Set<string>();
      for (const entry of audioManifest) {
        for (const speed of ['normal', 'slow'] as const) {
          const path = approvedClip([entry], entry, speed);
          if (!path || emitted.has(path)) continue;
          if (!path.startsWith('assets/audio/published/')) throw new Error('Approved clips must use assets/audio/published/.');
          const source = readFileSync(new URL('./' + path, import.meta.url));
          this.emitFile({ type: 'asset', fileName: path, source });
          emitted.add(path);
        }
      }
    },
  }],
}));
