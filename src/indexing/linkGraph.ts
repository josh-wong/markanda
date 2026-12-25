import { compareStrings } from '../filtering/filterState';
import { withoutSubpath, type NoteLink } from '../parsing/links';
import { NOTE_EXTENSION } from '../parsing/parsedNote';

/** What the graph needs of a note, so it can be built without the rest of the record. */
export interface LinkSource {
  path: string;
  links: readonly NoteLink[];
}

/** A wikilink or Markdown link that no note answers to. */
export interface UnresolvedLink {
  target: string;
  kind: NoteLink['kind'];
}

/**
 * Resolved links between notes, indexed by note id and valid only for the id order it was built
 * from. Every list is distinct and ascending, and leaves out a note's links to itself. It is never
 * stored, because ids and resolution both change whenever the set of notes does.
 */
export interface LinkGraph {
  outgoing: readonly (readonly number[])[];
  incoming: readonly (readonly number[])[];
  unresolved: readonly (readonly UnresolvedLink[])[];
}

// Files a vault embeds or links without being notes. The scan reads only Markdown, so they cannot
// be checked, and counting them as broken would flag every image.
const ATTACHMENT_EXTENSIONS = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'bmp', 'avif', 'pdf', 'mp3', 'wav', 'ogg', 'm4a', 'flac',
  'mp4', 'webm', 'mov', 'mkv', 'csv', 'txt', 'json', 'zip', 'docx', 'xlsx', 'pptx', 'canvas', 'base',
]);

// A Markdown link names a file path, so any extension but a note's means a file the scan never reads
// (`app.ts`, `deploy.yaml`). Digits-first endings such as `v1.2` are part of a name, not an extension.
const NON_NOTE_EXTENSION = /\.[a-z][a-z0-9]*$/i;

/** True for a name ending in a file extension other than a note's; false for an empty target. */
function isNonNoteFileLink(target: string): boolean {
  return NON_NOTE_EXTENSION.test(target) && !NOTE_EXTENSION.test(target);
}

/** Markdown targets keep `#` and `^` because file names may contain them; an empty target stays empty. */
function withoutSubpathFor(target: string, kind: NoteLink['kind']): string {
  return kind === 'md' ? target : withoutSubpath(target);
}

/** True when the target ends in a known attachment extension; false for an empty target or none. */
function isAttachmentTarget(target: string): boolean {
  const extension = /\.([a-z0-9]+)$/i.exec(target)?.[1]?.toLowerCase();
  return extension !== undefined && ATTACHMENT_EXTENSIONS.has(extension);
}

/**
 * Resolves every link of every note. Notes must be in id order. A wikilink matches by the shortest
 * unique path (`Garden` or `Projects/Garden`), ignoring case and the note's extension; when several
 * notes share the name, the one in the linking note's folder wins, then the shortest path, then
 * the first in path order. A Markdown link is relative to the linking note, or to the folder root
 * when it starts with `/`, and also finds `name.md`, `name/index.md` and `name/_index.md`,
 * or the same names with another note extension.
 * Links to attachments and web addresses are skipped, and so are links a note makes to itself.
 */
export function buildLinkGraph(notes: readonly LinkSource[]): LinkGraph {
  const idsByPathSuffix = indexPathSuffixes(notes);
  const outgoing: number[][] = [];
  const incoming: number[][] = notes.map(() => []);
  const unresolved: UnresolvedLink[][] = [];

  notes.forEach((note, id) => {
    const targetIds = new Set<number>();
    const missing: UnresolvedLink[] = [];
    const folder = note.path.slice(0, Math.max(note.path.lastIndexOf('/'), 0));
    for (const { target, kind } of note.links) {
      if (kind === 'url' || isAttachmentTarget(withoutSubpathFor(target, kind))) {
        continue;
      }
      const targetId =
        kind === 'md' ? resolveMarkdownLink(target, folder, idsByPathSuffix, notes) : resolveWikilinkText(target, folder, idsByPathSuffix, notes);
      if (targetId === undefined) {
        // The whole text is shown: `[[C# notes]]` must not read as `C`, and `[[Ghost#One]]` is a link someone wrote.
        const isListed = missing.some((link) => link.kind === kind && link.target === target);
        if (!isListed && !isNotANoteName(withoutSubpathFor(target, kind), kind)) {
          missing.push({ target, kind });
        }
      } else if (targetId !== id) {
        targetIds.add(targetId);
      }
    }
    const sortedTargets = [...targetIds].sort((first, second) => first - second);
    for (const targetId of sortedTargets) {
      (incoming[targetId] as number[]).push(id);
    }
    outgoing.push(sortedTargets);
    unresolved.push(missing);
  });
  return { outgoing, incoming, unresolved };
}

/** Maps every trailing run of path segments, without the extension and in lower case, to the ids that end that way. */
function indexPathSuffixes(notes: readonly LinkSource[]): Map<string, number[]> {
  const idsBySuffix = new Map<string, number[]>();
  notes.forEach((note, id) => {
    const segments = note.path.replace(NOTE_EXTENSION, '').toLowerCase().split('/');
    for (let first = 0; first < segments.length; first++) {
      const suffix = segments.slice(first).join('/');
      const ids = idsBySuffix.get(suffix);
      if (ids) {
        ids.push(id);
      } else {
        idsBySuffix.set(suffix, [id]);
      }
    }
  });
  return idsBySuffix;
}

/**
 * Whether an unresolved target was never meant to be a note, so listing it as broken would be noise:
 * a folder link (`docs/`, `..`) with no index note, a file the scan does not read (`[[deploy.yaml]]`),
 * or a number, which in prose is a footnote mark or an index (`[[1]]`, `array[[0]]`). A wikilink
 * is judged only after it failed to resolve, because a note can be named `Node.js` or `2024`.
 */
function isNotANoteName(target: string, kind: UnresolvedLink['kind']): boolean {
  if (kind === 'md') {
    return /(^|\/)\.{1,2}\/?$/.test(target) || target.endsWith('/') || isNonNoteFileLink(target);
  }
  return /^\d+$/.test(target) || isNonNoteFileLink(target);
}

/** Tries the whole text first, since a note's name can contain `#` or `^`, then the name before them. */
function resolveWikilinkText(
  text: string,
  fromFolder: string,
  idsByPathSuffix: Map<string, number[]>,
  notes: readonly LinkSource[],
): number | undefined {
  const withSubpath = resolveWikilink(text, fromFolder, idsByPathSuffix, notes);
  const name = withoutSubpath(text);
  return withSubpath ?? (name === text ? undefined : resolveWikilink(name, fromFolder, idsByPathSuffix, notes));
}

function resolveWikilink(
  target: string,
  fromFolder: string,
  idsByPathSuffix: Map<string, number[]>,
  notes: readonly LinkSource[],
): number | undefined {
  const candidateIds = idsByPathSuffix.get(target.replace(NOTE_EXTENSION, '').replace(/^\/+/, '').toLowerCase());
  return candidateIds && closestNote(preferWrittenExtension(candidateIds, target, notes), fromFolder, notes);
}

/** Keeps the notes with the extension the link names, or every candidate when it names none or no note has it. */
function preferWrittenExtension(candidateIds: readonly number[], target: string, notes: readonly LinkSource[]): readonly number[] {
  const extension = NOTE_EXTENSION.exec(target)?.[0].toLowerCase();
  if (extension === undefined) {
    return candidateIds;
  }
  const namedIds = candidateIds.filter((id) => (notes[id] as LinkSource).path.toLowerCase().endsWith(extension));
  return namedIds.length > 0 ? namedIds : candidateIds;
}

function resolveMarkdownLink(
  target: string,
  fromFolder: string,
  idsByPathSuffix: Map<string, number[]>,
  notes: readonly LinkSource[],
): number | undefined {
  const isRootRelative = target.startsWith('/');
  const writtenTarget = target.replace(/\/+$/, '');
  const withoutExtension = writtenTarget.replace(NOTE_EXTENSION, '');
  const path = normalizePath(isRootRelative ? withoutExtension : `${fromFolder}/${withoutExtension}`);
  if (path === undefined) {
    return undefined;
  }
  const lowerPath = path.toLowerCase();
  const candidates = [lowerPath, `${lowerPath}/index`, `${lowerPath}/_index`];
  const exactMatch = (candidate: string) =>
    idsByPathSuffix.get(candidate)?.filter((id) => (notes[id] as LinkSource).path.replace(NOTE_EXTENSION, '').toLowerCase() === candidate) ?? [];
  for (const candidate of candidates) {
    const matchingIds = exactMatch(candidate);
    if (matchingIds.length > 0) {
      return closestNote(preferWrittenExtension(matchingIds, writtenTarget, notes), fromFolder, notes);
    }
  }
  if (!isRootRelative) {
    return undefined;
  }
  // A root-relative link in a site folder leaves out the content directory, so a suffix is as close as it gets,
  // but only once no note sits at that exact path.
  for (const candidate of candidates) {
    const suffixIds = idsByPathSuffix.get(candidate);
    if (suffixIds && suffixIds.length > 0) {
      return closestNote(preferWrittenExtension(suffixIds, writtenTarget, notes), fromFolder, notes);
    }
  }
  return undefined;
}

/** Resolves `.` and `..` segments. Undefined when the path climbs above the folder root. */
function normalizePath(path: string): string | undefined {
  const segments: string[] = [];
  for (const segment of path.split('/')) {
    if (segment === '..') {
      if (segments.pop() === undefined) {
        return undefined;
      }
    } else if (segment !== '' && segment !== '.') {
      segments.push(segment);
    }
  }
  return segments.join('/');
}

/** Picks the best of the notes sharing a name. `candidateIds` must not be empty: nothing is returned for an empty list. */
function closestNote(candidateIds: readonly number[], fromFolder: string, notes: readonly LinkSource[]): number {
  if (candidateIds.length === 1) {
    return candidateIds[0] as number;
  }
  const pathOf = (id: number) => (notes[id] as LinkSource).path;
  const isInFromFolder = (id: number) => pathOf(id).slice(0, Math.max(pathOf(id).lastIndexOf('/'), 0)) === fromFolder;
  return [...candidateIds].sort(
    (first, second) =>
      Number(isInFromFolder(second)) - Number(isInFromFolder(first)) ||
      pathOf(first).length - pathOf(second).length ||
      compareStrings(pathOf(first), pathOf(second)),
  )[0] as number;
}
