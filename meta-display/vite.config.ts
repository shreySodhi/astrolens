/// <reference types="vitest/config" />
import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  base: './',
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
