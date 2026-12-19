import type { ParsedFrontmatter } from './frontmatter';

// The key holds no space, so prose containing `::` is not a property. Only the first line may open with the
// outliner bullet `- `; a later `- key:: value` is a new block, so it is body text.
const FIRST_PROPERTY_LINE = /^(?:- )?[ \t]*([\p{L}\p{N}_.-]+)::(?:[ \t]+(.*))?$/u;
const NEXT_PROPERTY_LINE = /^[ \t]*([\p{L}\p{N}_.-]+)::(?:[ \t]+(.*))?$/u;
const WIKILINK_BRACKETS = /\[\[|\]\]/g;
const COMMA_OUTSIDE_WIKILINK = /,(?![^[]*\]\])/;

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
  const firstLineEnd = text.indexOf('\n');
  const firstLine = firstLineEnd === -1 ? text : text.slice(0, firstLineEnd);
  if (!FIRST_PROPERTY_LINE.test(firstLine)) {
    return null;
  }
  const lowerListKeys = listKeys.map((key) => key.toLowerCase());
  const lines = text.split('\n');
  const fm: Record<string, unknown> = {};
  let propertyLineCount = 0;
  for (const line of lines) {
    const match = (propertyLineCount === 0 ? FIRST_PROPERTY_LINE : NEXT_PROPERTY_LINE).exec(line);
    if (!match) {
      break;
    }
    const [, key = '', value = ''] = match;
    fm[key] = lowerListKeys.includes(key.toLowerCase()) ? listItemsOf(value) : value.trim();
    propertyLineCount++;
  }
  return { fm, body: lines.slice(propertyLineCount).join('\n') };
}

/** Empty value gives []. `[[A]], [[B]]` gives `['A', 'B']`; a comma inside brackets stays in the name. */
function listItemsOf(value: string): string[] {
  return value
    .split(COMMA_OUTSIDE_WIKILINK)
    .map((item) => item.replace(WIKILINK_BRACKETS, '').trim())
    .filter((item) => item !== '');
}
