import { readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFixture } from '../../fixtures/fixtureNotes';
import { createUnparsedNote, folderOf } from '../parsing/parsedNote';
import { NoteIndex } from '../indexing/noteIndex';
import { Vocabulary } from '../indexing/vocabulary';
import { createFilterEngine } from './filterEngine';
import { EMPTY_FILTER } from './filterState';
import { fullIdSet } from './idSet';
import { summarizeLinks } from './linkSummary';

function markdownFilesIn(folderName: string, subfolder = ''): string[] {
  const folderPath = path.join(import.meta.dirname, '../../fixtures', folderName, subfolder);
  return readdirSync(folderPath, { withFileTypes: true }).flatMap((entry) => {
    const relativePath = path.posix.join(subfolder, entry.name);
    if (entry.isDirectory()) {
      return entry.name.startsWith('.') ? [] : markdownFilesIn(folderName, relativePath);
    }
    return entry.name.endsWith('.md') ? [relativePath] : [];
  });
}

function indexOfFixture(folderName: string): NoteIndex {
  const index = new NoteIndex(new Vocabulary());
  index.addBatch(markdownFilesIn(folderName).map((relativePath) => parseFixture(folderName, relativePath)));
  index.reassignIdsByPath();
  return index;
}

describe('the Obsidian fixture', () => {
  const index = indexOfFixture('obsidian');
  const summary = summarizeLinks(index, fullIdSet(index.noteCount));

  it('ranks the most linked note by its backlinks', () => {
    expect(summary.mostLinked.map(({ path: notePath, backlinkCount }) => [notePath, backlinkCount])).toEqual([
      ['Welcome.md', 3],
      ['Projects/Garden.md', 2],
      ['Reading list.md', 1],
    ]);
  });

  it('has no broken links and counts each resolved link once', () => {
    expect(summary.brokenLinks).toEqual([]);
    expect(summary.resolvedLinkCount).toBe(6);
  });

  it('shows backlinks of the Welcome note in the graph', () => {
    const graph = index.linkGraph();
    const welcomeId = index.noteAtPath('Welcome.md')?.id as number;

    expect(graph.incoming[welcomeId]?.map((id) => index.notes[id]?.path)).toEqual([
      'Daily/2026-01-05.md',
      'Projects/Garden.md',
      'Reading list.md',
    ]);
  });
});

describe('the broken-links fixture beside the Obsidian notes', () => {
  it('lists the missing wikilink and Markdown link, skips the missing image and counts the web link', () => {
    const index = indexOfFixture('obsidian');
    index.addBatch([parseFixture('edge-cases', 'broken-links.md')]);
    index.reassignIdsByPath();

    const summary = summarizeLinks(index, fullIdSet(index.noteCount));

    expect(summary.brokenLinks.map(({ target }) => target)).toEqual(['Does not exist', './gone.md']);
    expect(summary.externalDomains).toEqual([{ domain: 'example.org', linkCount: 1, noteCount: 1 }]);
    expect(summary.orphanCount).toBe(0);
  });
});

describe('the capped lists', () => {
  it('count every linked note and domain, not only the rows shown', () => {
    const index = indexOfFixture('obsidian');
    const summary = summarizeLinks(index, fullIdSet(index.noteCount));

    expect(summary.linkedNoteCount).toBeGreaterThanOrEqual(summary.mostLinked.length);
    expect(summary.externalDomainCount).toBeGreaterThanOrEqual(summary.externalDomains.length);
  });
});

describe('the filter', () => {
  it('limits the notes whose links are counted but not the backlinks they get', () => {
    const index = indexOfFixture('obsidian');
    const engine = createFilterEngine(index);
    const welcomeOnly = engine.match({ ...EMPTY_FILTER, text: 'vault' });

    const summary = engine.aggregate('linkSummary', welcomeOnly);

    expect(summary.mostLinked).toEqual([{ path: 'Welcome.md', title: 'Welcome', backlinkCount: 3 }]);
    expect(summary.resolvedLinkCount).toBe(2);
  });
});

describe('the Logseq fixture', () => {
  it('resolves page names to files, journals included', () => {
    const index = indexOfFixture('logseq');
    const summary = summarizeLinks(index, fullIdSet(index.noteCount));

    expect(summary.brokenLinks).toEqual([]);
    expect(summary.resolvedLinkCount).toBe(3);
  });
});

describe('notes that were not read', () => {
  it('are left out of the orphans, because their links are unknown', () => {
    const index = new NoteIndex(new Vocabulary());
    const file = { path: 'big.md', size: 3_000_000, lastModified: 0 };
    index.addBatch([{ ...createUnparsedNote(file, { oversized: true }), folder: folderOf(file.path) }]);
    index.reassignIdsByPath();

    const summary = summarizeLinks(index, fullIdSet(index.noteCount));

    expect(summary.orphanCount).toBe(0);
    expect(summary.orphans).toEqual([]);
  });
});
