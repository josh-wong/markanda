import { expect, test } from 'vitest';
import { detectDialect } from './dialect';

test.each([
  [['.obsidian', 'Notes'], 'obsidian'],
  [['logseq', 'pages', 'journals'], 'logseq'],
  [['hugo.toml', 'content'], 'site-generator'],
  [['mkdocs.yml', 'docs'], 'site-generator'],
  [['_config.yml', 'index.md'], 'site-generator'],
  [['config.toml', 'content'], 'site-generator'],
  [['config.yaml', 'content'], 'site-generator'],
  [['config.yaml', 'notes'], 'plain'],
  [['config.toml'], 'plain'],
  [['README.md', 'notes'], 'plain'],
  [[], 'plain'],
] as const)('top-level names %j are detected as %s', (names, expected) => {
  expect(detectDialect([...names])).toBe(expected);
});

test('an Obsidian vault that also holds a logseq folder is Obsidian', () => {
  expect(detectDialect(['logseq', '.obsidian'])).toBe('obsidian');
});

test('names are compared without regard to letter case', () => {
  expect(detectDialect(['Logseq'])).toBe('logseq');
});
