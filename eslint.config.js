import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig(
  { ignores: ['dist', 'dist-hosted', 'coverage', 'playwright-report', 'test-results', 'bench-output'] },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
    plugins: { 'react-hooks': reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  {
    files: ['build/**/*.ts', 'scripts/**/*.mjs', 'tests/**/*.ts', 'fixtures/*.ts', '*.config.{js,ts}'],
    languageOptions: { globals: globals.node },
  },
);
