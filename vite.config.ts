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

// Replaces `import.meta.env.GA_MEASUREMENT_ID` with a literal, so an offline build sees ''
// and the minifier drops every Google code path in analytics.ts as dead code.
function measurementIdConstant(): Plugin {
  return {
    name: 'markanda:measurement-id',
    config() {
      // Read per build, like the policy above, and validated by the same function.
      const measurementId = process.env.GA_MEASUREMENT_ID ?? '';
      buildModeFor(measurementId);
      return { define: { 'import.meta.env.GA_MEASUREMENT_ID': JSON.stringify(measurementId) } };
    },
  };
}

export default defineConfig({
  // A relative base lets one build run at a domain root and from any folder
  // of a static server, which a local or self-hosted copy needs.
  base: './',
  plugins: [react(), contentSecurityPolicyMetaTag(), measurementIdConstant()],
  resolve: { alias: { 'decode-named-character-reference': entityDecoderWithoutDom } },
  // The analytics e2e tests serve the hosted build under its real hostname, mapped to
  // 127.0.0.1, because Google Analytics sends nothing when its pinned cookie domain
  // does not match the page.
  preview: { allowedHosts: ['markanda.080f53.com'] },
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'build/**/*.test.ts', 'scripts/**/*.test.{ts,mjs}', 'fixtures/**/*.test.ts'],
  },
});
