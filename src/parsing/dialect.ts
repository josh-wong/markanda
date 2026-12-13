/** Dialects only switch features on or off; none of them changes the record shape. */
export type Dialect = 'obsidian' | 'logseq' | 'site-generator' | 'plain';

const SITE_GENERATOR_CONFIG_NAMES = new Set([
  'hugo.toml',
  'hugo.yaml',
  'hugo.json',
  '_config.yml',
  '_config.yaml',
  'mkdocs.yml',
  'mkdocs.yaml',
  'docusaurus.config.js',
  'docusaurus.config.ts',
]);

// Hugo's older config names are too common in other projects to count alone, so they need Hugo's `content` folder beside them.
const AMBIGUOUS_CONFIG_NAMES = new Set(['config.toml', 'config.yaml', 'config.yml']);

/**
 * Takes the top-level names from `FileSource.probe()`, which still include dot-folders
 * and non-Markdown files, so it must run before the ignore rules and extension filter.
 * Obsidian wins over Logseq, because a vault can hold a `logseq` folder of notes.
 */
export function detectDialect(topLevelNames: string[]): Dialect {
  const lowerNames = topLevelNames.map((name) => name.toLowerCase());
  if (lowerNames.includes('.obsidian')) {
    return 'obsidian';
  }
  if (lowerNames.includes('logseq')) {
    return 'logseq';
  }
  const hasHugoContentFolder = lowerNames.includes('content');
  const hasSiteGeneratorConfig = lowerNames.some(
    (name) => SITE_GENERATOR_CONFIG_NAMES.has(name) || (hasHugoContentFolder && AMBIGUOUS_CONFIG_NAMES.has(name)),
  );
  if (hasSiteGeneratorConfig) {
    return 'site-generator';
  }
  return 'plain';
}
