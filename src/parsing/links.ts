/** `wiki` is `[[note]]`, `embed` is `![[note]]`, `md` is a relative Markdown link, `url` is an http(s) address. */
export type LinkKind = 'wiki' | 'md' | 'embed' | 'url';

export interface NoteLink {
  /**
   * What the note wrote. A wikilink keeps any `#heading` or `^block` part, since a note's own name
   * can hold those characters and only resolution can tell; it is never just that part. A Markdown
   * link is minus its query and fragment. A `url` keeps its full address. It is never empty.
   */
  target: string;
  kind: LinkKind;
}

const WIKILINK = /(!?)\[\[([^\]\n]*)\]\]/g;
const URL_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const WEB_SCHEME = /^https?:\/\//i;

/** A wikilink target without its `#heading` or `^block` part, trimmed. */
export function withoutSubpath(wikilinkTarget: string): string {
  return (wikilinkTarget.split(/[#^]/)[0] ?? '').trim();
}

/**
 * Wikilinks and embeds in prose text, which has code and comments already removed. Returns []
 * when there are none. A link that only points at a heading in its own note, `[[#Tasks]]`, has
 * no target and is left out.
 */
export function extractWikilinks(proseText: string): NoteLink[] {
  const links: NoteLink[] = [];
  for (const [, embedMark, inner = ''] of proseText.matchAll(WIKILINK)) {
    const target = (inner.split('|')[0] ?? '').trim();
    if (withoutSubpath(target) !== '') {
      links.push({ target, kind: embedMark === '!' ? 'embed' : 'wiki' });
    }
  }
  return links;
}

/**
 * Turns a Markdown link or autolink destination into a link, or undefined when it is not one a
 * note can be checked against: a pure `#anchor`, an empty destination, or a scheme other than
 * http and https such as `mailto:`.
 */
export function linkFromDestination(rawDestination: string): NoteLink | undefined {
  const destination = rawDestination.replace(/^<|>$/g, '').trim();
  if (WEB_SCHEME.test(destination) || /^www\./i.test(destination)) {
    return { target: destination, kind: 'url' };
  }
  if (URL_SCHEME.test(destination) || destination.startsWith('//')) {
    return undefined;
  }
  const target = safeDecodeUri(destination.split(/[#?]/)[0] ?? '');
  return target === '' ? undefined : { target, kind: 'md' };
}

/** Keeps the first of each kind and target pair, in order. */
export function dedupeLinks(links: NoteLink[]): NoteLink[] {
  const seenKeys = new Set<string>();
  return links.filter(({ kind, target }) => {
    const key = `${kind}\0${target}`;
    if (seenKeys.has(key)) {
      return false;
    }
    seenKeys.add(key);
    return true;
  });
}

function safeDecodeUri(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    // A stray `%` is common in hand-written paths, and the text as written is the best guess then.
    return text;
  }
}
