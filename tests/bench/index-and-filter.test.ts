import { existsSync } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import { createFilterEngine } from '../../src/filtering/filterEngine';
import { EMPTY_FILTER, type FilterState } from '../../src/filtering/filterState';
import { NoteIndex } from '../../src/indexing/noteIndex';
import { Vocabulary } from '../../src/indexing/vocabulary';
import { parseNoteText } from '../../src/parsing/parseNote';
import type { ParsedNote } from '../../src/parsing/parsedNote';
import { FILES_PER_BATCH } from '../../src/parsing/workerPool';

const BENCH_OUTPUT = path.join(import.meta.dirname, '..', '..', 'bench-output');
// The PRD budget is 1 s to build the index and 50 ms to apply a filter on 5,000 notes.
// The 20,000-note folder gets four times that; the 1,000-note one keeps the 5,000-note budget,
// because at that size timer noise and JIT warm-up outweigh the work itself.
const BUDGETS = [
  { noteCount: 1000, maxBuildMs: 1000, maxFilterMs: 50 },
  { noteCount: 5000, maxBuildMs: 1000, maxFilterMs: 50 },
  { noteCount: 20000, maxBuildMs: 4000, maxFilterMs: 200 },
];
// Each run starts cold, with a new vocabulary and index; the median hides a one-off pause.
const RUNS = 5;

// One filter per facet, both tag modes and every frontmatter operator, then all facets at once.
// The values come from the pools in scripts/generate-bench-folders.mjs.
const FILTERS: FilterState[] = [
  { ...EMPTY_FILTER, folders: ['topic-1', 'topic-7'] },
  { ...EMPTY_FILTER, tags: { mode: 'any', values: ['project', 'garden'] } },
  { ...EMPTY_FILTER, tags: { mode: 'all', values: ['project', 'idea'] } },
  { ...EMPTY_FILTER, fm: [{ key: 'status', op: 'eq', value: 'draft' }] },
  { ...EMPTY_FILTER, fm: [{ key: 'status', op: 'in', value: ['active', 'done'] }] },
  { ...EMPTY_FILTER, fm: [{ key: 'created', op: 'exists' }] },
  { ...EMPTY_FILTER, fm: [{ key: 'status', op: 'missing' }] },
  { ...EMPTY_FILTER, fm: [{ key: 'created', op: 'range', value: { min: '2022-01-01', max: '2023-01-01' } }] },
  { ...EMPTY_FILTER, date: { field: 'created', from: '2021-01-01', to: '2022-12-31' } },
  { ...EMPTY_FILTER, date: { field: 'modified', from: '2000-01-01' }, includeFileDates: true },
  { ...EMPTY_FILTER, words: { min: 100, max: 200 } },
  { ...EMPTY_FILTER, text: 'garden memory' },
  {
    folders: ['topic-1', 'topic-2', 'topic-3'],
    tags: { mode: 'any', values: ['project', 'idea', 'reading'] },
    fm: [{ key: 'status', op: 'in', value: ['draft', 'active'] }],
    date: { field: 'created', from: '2021-01-01' },
    words: { min: 50 },
    text: 'the',
    includeFileDates: false,
  },
];

async function parseFolder(folderPath: string): Promise<ParsedNote[]> {
  const relativePaths = (await readdir(folderPath, { recursive: true })).filter((relativePath) => relativePath.endsWith('.md'));
  const options = { dialect: 'obsidian' as const, tagKeys: ['tags', 'tag'], createdDateKey: '', modifiedDateKey: '' };
  const notes: ParsedNote[] = [];
  for (const relativePath of relativePaths) {
    const absolutePath = path.join(folderPath, relativePath);
    const [text, { size, mtimeMs }] = await Promise.all([readFile(absolutePath, 'utf8'), stat(absolutePath)]);
    const notePath = relativePath.split(path.sep).join('/');
    notes.push(parseNoteText(text, { path: notePath, size, lastModified: mtimeMs }, options));
  }
  return notes;
}

function median(samples: number[]): number {
  const sorted = [...samples].sort((first, second) => first - second);
  return sorted[Math.floor(sorted.length / 2)] as number;
}

for (const { noteCount, maxBuildMs, maxFilterMs } of BUDGETS) {
  const folderPath = path.join(BENCH_OUTPUT, `notes-${noteCount}`);

  test(`the index for ${noteCount} notes builds and filters inside the budget`, async () => {
    // CI generates the folders first, so a missing folder there is a broken job, not a skip.
    if (!process.env.CI && !existsSync(folderPath)) {
      console.log(`Skipped: run \`npm run bench:generate\` to create ${folderPath}`);
      return;
    }
    const notes = await parseFolder(folderPath);
    expect(notes).toHaveLength(noteCount);

    const buildMsSamples: number[] = [];
    const slowestFilterMsSamples: number[] = [];
    for (let run = 0; run < RUNS; run++) {
      const buildStartedAt = performance.now();
      const index = new NoteIndex(new Vocabulary());
      for (let start = 0; start < notes.length; start += FILES_PER_BATCH) {
        index.addBatch(notes.slice(start, start + FILES_PER_BATCH));
      }
      index.reassignIdsByPath();
      buildMsSamples.push(performance.now() - buildStartedAt);

      // A new engine over a just-built index has no memo and no lookups yet, so each match is cold.
      const engine = createFilterEngine(index);
      const filterMs = FILTERS.map((filter) => {
        const filterStartedAt = performance.now();
        engine.match(filter);
        return performance.now() - filterStartedAt;
      });
      slowestFilterMsSamples.push(Math.max(...filterMs));
    }

    const buildMs = median(buildMsSamples);
    const slowestFilterMs = median(slowestFilterMsSamples);
    console.log(`${noteCount} notes: index built in ${buildMs.toFixed(0)} ms; slowest cold filter ${slowestFilterMs.toFixed(1)} ms`);
    expect(buildMs).toBeLessThanOrEqual(maxBuildMs);
    expect(slowestFilterMs).toBeLessThanOrEqual(maxFilterMs);
  });
}
