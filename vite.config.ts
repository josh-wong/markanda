/// <reference types="vitest/config" />
import { createRequire } from 'node:module';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { buildModeFor, contentSecurityPolicy } from './build/contentSecurityPolicy.ts';

// micromark's entity decoder has a `browser` build that calls `document.createElement`,
// which throws inside the parser worker. Resolving it as Node does gives the plain build.
const entityDecoderWithoutDom = createRequire(import.meta.url).resolve('decode-named-character-reference');

// Build only: the dev server needs an inline React refresh script and a hot-reload
// WebSocket, which the policy would block.
function contentSecurityPolicyMetaTag(): Plugin {
  return {
    name: 'markanda:content-security-policy',
    apply: 'build',
    transformIndexHtml() {
      // Read at build time, not config time, so a test can build both modes in one process.
      const policy = contentSecurityPolicy(buildModeFor(process.env.GA_MEASUREMENT_ID));
      return [
        {
          tag: 'meta',
          attrs: { 'http-equiv': 'Content-Security-Policy', content: policy },
          // A meta policy covers only what comes after it, so it goes before every script.
          injectTo: 'head-prepend',
        },
      ];
    },
  };
}

export default defineConfig({
  // A relative base lets one build run at a domain root and from any folder
  // of a static server, which a local or self-hosted copy needs.
  base: './',
  plugins: [react(), contentSecurityPolicyMetaTag()],
  resolve: { alias: { 'decode-named-character-reference': entityDecoderWithoutDom } },
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'build/**/*.test.ts', 'scripts/**/*.test.{ts,mjs}', 'fixtures/**/*.test.ts'],
  },
});
