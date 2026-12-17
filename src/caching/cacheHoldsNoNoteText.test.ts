import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { toSourceFile, type FileSource } from '../ingestion/fileSource';
import { NoteIndex } from '../indexing/noteIndex';
import { detectDialect } from '../parsing/dialect';
import { splitFrontmatter } from '../parsing/frontmatter';
import { parseBatch } from '../parsing/parseBatch';
import { MAX_PARSED_FILE_BYTES, type ParseOptions } from '../parsing/parseNote';
import { createMemoryCacheBackend } from './cacheBackend';
import { NoteCache, parseSettingsKey } from './noteCache';

const FIXTURES_DIR = path.join(import.meta.dirname, '..', '..', 'fixtures');
const FIXTURE_FOLDERS = ['obsidian', 'logseq', 'hugo', 'plain', 'edge-cases', 'analytics-markers'];
/** Three words in a row are a fragment of prose. */
const WORDS_PER_FRAGMENT = 3;
const LINK_TARGETS = /\]\([^)]*\)|\[\[[^\]]*\]\]|https?:\/\/\S+/g;

function markdownPaths(folderPath: string, relativeFolder = ''): string[] {
  return readdirSync(path.join(folderPath, relativeFolder)).flatMap((name) => {
    const relativePath = relativeFolder === '' ? name : `${relativeFolder}/${name}`;
    if (statSync(path.join(folderPath, relativePath)).isDirectory()) {
      return markdownPaths(folderPath, relativePath);
    }
    return name.endsWith('.md') ? [relativePath] : [];
  });
}

/**
 * Every run of three words in the note's body, as the note spells it, minus the first H1, which
 * is the title, and minus link targets, which the cache keeps as written.
 */
function proseFragments(text: string): string[] {
  const body = splitFrontmatter(text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')).body;
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'word' });
  return body
    .split('\n')
    .filter((line) => !line.startsWith('# '))
    .map((line) => line.replace(LINK_TARGETS, ' '))
    .flatMap((line) => {
      const words = [...segmenter.segment(line)].filter((segment) => segment.isWordLike);
      return words.slice(WORDS_PER_FRAGMENT - 1).map((lastWord, index) => {
        const firstWord = words[index] as Intl.SegmentData;
        return line.slice(firstWord.index, lastWord.index + lastWord.segment.length).toLowerCase();
      });
    });
}

/** Typed arrays as plain arrays, so the term counts show up in the text the test searches. */
function serialize(values: unknown[]): string {
  return JSON.stringify(values, (_key, value: unknown) => (value instanceof Uint32Array ? [...value] : value)).toLowerCase();
}

test.each(FIXTURE_FOLDERS)('no record the cache stores for the %s fixture holds a fragment of its note text', async (folderName) => {
  const folderPath = path.join(FIXTURES_DIR, folderName);
  // The oversized fixture is generated, never read by the parser, and too large to search.
  const notePaths = markdownPaths(folderPath).filter((notePath) => statSync(path.join(folderPath, notePath)).size <= MAX_PARSED_FILE_BYTES);
  const files = notePaths.map((notePath) => {
    const content = readFileSync(path.join(folderPath, notePath));
    return toSourceFile(notePath, new File([content], path.basename(notePath), { lastModified: 1_700_000_000_000 }));
  });
  const options: ParseOptions = {
    dialect: detectDialect(readdirSync(folderPath)),
    tagKeys: ['tags', 'tag'],
    createdDateKey: '',
    modifiedDateKey: '',
  };
  const backend = createMemoryCacheBackend();
  const cache = new NoteCache(backend);
  const source: FileSource = { rootName: folderName, kind: 'input', async *list() {}, probe: async () => [] };

  const plan = await cache.planScan(source, files, parseSettingsKey(options));
  const index = new NoteIndex(plan.vocabulary);
  const batchFiles = await Promise.all(files.map(async (file) => ({ ...file, file: await file.file() })));
  index.addBatch(await parseBatch(batchFiles, options));
  await cache.saveScan(plan.target!, index.notes);

  const stored = serialize(backend.storedValues());
  // The cache may keep a note's title, frontmatter, tags and link targets, so prose that repeats them is no leak.
  let fragmentCount = 0;
  const leakedFragments = notePaths.flatMap((notePath) => {
    const note = index.noteAtPath(notePath);
    const allowed = serialize([note?.title, note?.fm, note?.tags, note?.links]);
    const fragments = proseFragments(readFileSync(path.join(folderPath, notePath), 'utf8'));
    fragmentCount += fragments.length;
    return fragments.filter((fragment) => stored.includes(fragment) && !allowed.includes(fragment));
  });
  expect(fragmentCount).toBeGreaterThan(0);
  expect(leakedFragments).toEqual([]);
});
