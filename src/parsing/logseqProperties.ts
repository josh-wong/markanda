import type { ParsedFrontmatter } from './frontmatter';

// A leading `- ` is the first bullet of an outliner page; the key holds no space, so prose containing `::` is not a property.
const PROPERTY_LINE = /^(?:- )?[ \t]*([\p{L}\p{N}_.-]+)::(?:[ \t]+(.*))?$/u;
const WIKILINK_BRACKETS = /\[\[|\]\]/g;

export interface LogseqPropertySplit {
  fm: ParsedFrontmatter['fm'];
  body: string;
}

/**
 * Expects text with `\n` line endings. Reads the `key:: value` lines that open the first block and
 * returns them as frontmatter, with the rest as the body. Returns null when the text does not start
 * with a property line, so the caller keeps the whole text as the body. A key in `listKeys`
 * (compared without regard to letter case) splits on commas into a list, as Logseq does for tags and aliases.
 */
export function splitLogseqProperties(text: string, listKeys: string[]): LogseqPropertySplit | null {
  const lowerListKeys = listKeys.map((key) => key.toLowerCase());
  const lines = text.split('\n');
  const fm: Record<string, unknown> = {};
  let propertyLineCount = 0;
  for (const line of lines) {
    const match = PROPERTY_LINE.exec(line);
    if (!match) {
      break;
    }
    const [, key = '', value = ''] = match;
    fm[key] = lowerListKeys.includes(key.toLowerCase()) ? listItemsOf(value) : value.trim();
    propertyLineCount++;
  }
  if (propertyLineCount === 0) {
    return null;
  }
  return { fm, body: lines.slice(propertyLineCount).join('\n') };
}

/** Empty value gives []. `[[A]], [[B]]` gives `['A', 'B']`. */
function listItemsOf(value: string): string[] {
  return value
    .replace(WIKILINK_BRACKETS, '')
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '');
}
