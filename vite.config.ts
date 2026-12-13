/// <reference types="vitest/config" />
import { createRequire } from 'node:module';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// micromark's entity decoder has a `browser` build that calls `document.createElement`,
// which throws inside the parser worker. Resolving it as Node does gives the plain build.
const entityDecoderWithoutDom = createRequire(import.meta.url).resolve('decode-named-character-reference');

export default defineConfig({
  // A relative base lets one build run at a domain root and from any folder
  // of a static server, which the offline zip needs.
  base: './',
  plugins: [react()],
  resolve: { alias: { 'decode-named-character-reference': entityDecoderWithoutDom } },
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.{ts,mjs}', 'fixtures/**/*.test.ts'],
  },
});
