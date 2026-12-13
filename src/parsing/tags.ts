const WORD_CHARACTER = '\\p{L}\\p{N}_';
// The body must hold a letter or underscore, so `#2026`, `#1/2` and `#2026-01-05` are not tags.
const INLINE_TAG = new RegExp(
  `(?<![${WORD_CHARACTER}])#([${WORD_CHARACTER}][${WORD_CHARACTER}\\-/]*)`,
  'gu',
);
const HAS_LETTER_OR_UNDERSCORE = /[\p{L}_]/u;
// A colour such as #fff, #ffff, #ffffff or #ffffffff.
const HEX_COLOUR = /^(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const WIKILINK = /!?\[\[[^\]\n]*\]\]/g;

export const DEFAULT_TAG_KEYS = ['tags', 'tag'];

/**
 * Reads tags from every key that matches `tagKeys`, so `tags` and `tag` both count. A list keeps each item whole; a string splits on
 * commas and spaces. Returns [] when no key matches or the value is neither.
 */
export function tagsFromFrontmatter(fm: Record<string, unknown> | null, tagKeys: string[]): string[] {
  if (!fm) {
    return [];
  }
  const lowerTagKeys = tagKeys.map((key) => key.toLowerCase());
  const tags: string[] = [];
  for (const [key, value] of Object.entries(fm)) {
    if (!lowerTagKeys.includes(key.toLowerCase())) {
      continue;
    }
    const rawTags = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[,\s]+/) : [];
    for (const rawTag of rawTags) {
      const tag = typeof rawTag === 'string' || typeof rawTag === 'number' ? String(rawTag) : '';
      const withoutHash = tag.trim().replace(/^#/, '');
      if (withoutHash !== '') {
        tags.push(withoutHash);
      }
    }
  }
  return tags;
}

/** Blanks every wikilink first, so `[[#Heading]]` and `[[note|#alias]]` cannot yield a tag. */
export function extractInlineTags(proseText: string): string[] {
  const tags: string[] = [];
  for (const match of proseText.replace(WIKILINK, ' ').matchAll(INLINE_TAG)) {
    const tag = (match[1] ?? '').replace(/[-/]+$/, '');
    if (HAS_LETTER_OR_UNDERSCORE.test(tag) && !HEX_COLOUR.test(tag)) {
      tags.push(tag);
    }
  }
  return tags;
}

/** Keeps the first spelling of each tag, comparing without regard to letter case. */
export function dedupeTags(tags: string[]): string[] {
  const firstSpellings = new Map<string, string>();
  for (const tag of tags) {
    const lowerTag = tag.toLowerCase();
    if (!firstSpellings.has(lowerTag)) {
      firstSpellings.set(lowerTag, tag);
    }
  }
  return [...firstSpellings.values()];
}

/** Display text of each wikilink, with embeds dropped, so link syntax does not add words. */
export function wikilinksToDisplayText(proseText: string): string {
  return proseText.replace(/(!?)\[\[([^\]\n]*)\]\]/g, (_match, embedMark: string, inner: string) => {
    if (embedMark === '!') {
      return ' ';
    }
    const [target = '', alias] = inner.split('|');
    return alias ?? target.split('#')[0] ?? '';
  });
}
