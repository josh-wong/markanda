import type { NoteLink } from '../parsing/links';
import type { NoteIndex } from '../indexing/noteIndex';
import { compareStrings } from './filterState';
import type { IdSet } from './idSet';

/** How many rows each Links list keeps, so a big folder costs no more to remember than a small one. */
export const SHOWN_LINK_ROWS = 20;
/** Cap on listed broken links; the total stays in `brokenLinkCount`. */
export const SHOWN_BROKEN_LINKS = 50;

export interface LinkedNote {
  path: string;
  title: string;
  /** Notes that link to it, whether or not they match the filter. */
  backlinkCount: number;
}

export interface BrokenLink {
  fromPath: string;
  fromTitle: string;
  target: string;
  kind: NoteLink['kind'];
}

export interface ExternalDomain {
  domain: string;
  /** Links to the domain, counting one per note and address. */
  linkCount: number;
  noteCount: number;
}

export interface LinkSummary {
  /** Resolved links from matching notes, counting each target once per note. */
  resolvedLinkCount: number;
  brokenLinkCount: number;
  externalLinkCount: number;
  orphanCount: number;
  /** Matching notes with a backlink, of which `mostLinked` lists the top few. */
  linkedNoteCount: number;
  /** Distinct domains, of which `externalDomains` lists the top few. */
  externalDomainCount: number;
  /** Matching notes with backlinks, most linked first, then by path. */
  mostLinked: LinkedNote[];
  /** Matching notes with no backlinks and no resolved links out, in note id order. A note with only broken links is one. */
  orphans: LinkedNote[];
  /** In note id order, which is path order only once the scan has finished. Capped at `SHOWN_BROKEN_LINKS`. */
  brokenLinks: BrokenLink[];
  externalDomains: ExternalDomain[];
}

/**
 * Link statistics over the matching notes. Backlinks and orphans are judged against every note,
 * since a note's backlinks do not change with the filter; the links counted and listed are the
 * ones the matching notes make. An empty index or an empty `ids` gives zero counts and empty lists.
 */
export function summarizeLinks(index: NoteIndex, ids: IdSet): LinkSummary {
  const graph = index.linkGraph();
  const summary: LinkSummary = {
    resolvedLinkCount: 0,
    brokenLinkCount: 0,
    externalLinkCount: 0,
    orphanCount: 0,
    linkedNoteCount: 0,
    externalDomainCount: 0,
    mostLinked: [],
    orphans: [],
    brokenLinks: [],
    externalDomains: [],
  };
  const linkedNotes: LinkedNote[] = [];
  const domainStats = new Map<string, { linkCount: number; noteCount: number }>();

  // An unread note has no links because it was never parsed, not because it has none.
  const wasRead = (note: { oversized?: boolean; readError?: string }) => !note.oversized && note.readError === undefined;

  ids.forEach((id) => {
    const note = index.notes[id];
    if (!note) {
      return;
    }
    const backlinkCount = graph.incoming[id]?.length ?? 0;
    const outgoingCount = graph.outgoing[id]?.length ?? 0;
    const brokenOnNote = graph.unresolved[id] ?? [];
    summary.resolvedLinkCount += outgoingCount;
    summary.brokenLinkCount += brokenOnNote.length;
    if (backlinkCount > 0) {
      linkedNotes.push({ path: note.path, title: note.title, backlinkCount });
    } else if (outgoingCount === 0 && wasRead(note)) {
      summary.orphanCount++;
      if (summary.orphans.length < SHOWN_LINK_ROWS) {
        summary.orphans.push({ path: note.path, title: note.title, backlinkCount });
      }
    }
    for (const { target, kind } of brokenOnNote) {
      if (summary.brokenLinks.length < SHOWN_BROKEN_LINKS) {
        summary.brokenLinks.push({ fromPath: note.path, fromTitle: note.title, target, kind });
      }
    }
    const domainsOnNote = new Set<string>();
    for (const { kind, target } of note.links) {
      const domain = kind === 'url' ? domainOf(target) : undefined;
      if (domain === undefined) {
        continue;
      }
      summary.externalLinkCount++;
      const stats = domainStats.get(domain) ?? { linkCount: 0, noteCount: 0 };
      stats.linkCount++;
      if (!domainsOnNote.has(domain)) {
        domainsOnNote.add(domain);
        stats.noteCount++;
      }
      domainStats.set(domain, stats);
    }
  });

  summary.linkedNoteCount = linkedNotes.length;
  summary.externalDomainCount = domainStats.size;
  summary.mostLinked = linkedNotes
    .sort((first, second) => second.backlinkCount - first.backlinkCount || compareStrings(first.path, second.path))
    .slice(0, SHOWN_LINK_ROWS);
  summary.externalDomains = [...domainStats]
    .map(([domain, stats]) => ({ domain, ...stats }))
    .sort((first, second) => second.linkCount - first.linkCount || compareStrings(first.domain, second.domain))
    .slice(0, SHOWN_LINK_ROWS);
  return summary;
}

/** The host without a leading `www.`, in lower case, or undefined for an address that does not parse. */
export function domainOf(address: string): string | undefined {
  try {
    const withScheme = /^https?:\/\//i.test(address) ? address : `https://${address}`;
    return new URL(withScheme).hostname.toLowerCase().replace(/^www\./, '') || undefined;
  } catch {
    return undefined;
  }
}
