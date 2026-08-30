/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vitest/config';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const CATALOG = path.resolve(here, '../core/data/sky-v3.bin');

/**
 * Serves the shared star catalogue straight out of `core/data`.
 *
 * Both products read the same file, so copying it into this package's public/ would leave two
 * binaries that can silently drift. This keeps one canonical copy: streamed in dev, emitted
 * into the bundle at build time.
 */
function sharedCatalog(): Plugin {
  return {
    name: 'astrolens-shared-catalog',
    configureServer(server) {
      server.middlewares.use('/sky-v3.bin', (_req, res) => {
        res.setHeader('Content-Type', 'application/octet-stream');
        fs.createReadStream(CATALOG).pipe(res);
      });
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'sky-v3.bin',
        source: fs.readFileSync(CATALOG),
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [sharedCatalog()],
  resolve: {
    // The shared spatial engine, resolved by name rather than by reaching into a sibling.
    alias: { '@core': path.resolve(here, '../core/src') },
  },
  server: {
    fs: { allow: [path.resolve(here, '..')] },
  },
  build: { target: 'es2022' },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
  },
});
