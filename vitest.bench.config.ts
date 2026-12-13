import { defineConfig } from 'vitest/config';

// Separate from the unit tests so `npm test` never parses the generated folders, which
// take tens of seconds and need `npm run bench:generate` first.
export default defineConfig({
  test: {
    include: ['tests/bench/**/*.test.ts'],
    // Print the measured times even when the budgets pass.
    silent: false,
    // Parsing the 20,000-note folder in one thread takes most of this.
    testTimeout: 180_000,
  },
});
