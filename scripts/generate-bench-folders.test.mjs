import { mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, test, vi } from 'vitest';
import { buildNote, createRandom, writeFolder } from './generate-bench-folders.mjs';

test('the same seed produces the same note', () => {
  const first = buildNote(7, 1000, createRandom(1000));
  const second = buildNote(7, 1000, createRandom(1000));

  expect(second).toEqual(first);
});

test('every eighth note has no frontmatter', () => {
  const { content } = buildNote(8, 1000, createRandom(1));

  expect(content.startsWith('---')).toBe(false);
});

test('notes with frontmatter open and close it', () => {
  const { content } = buildNote(3, 1000, createRandom(1));

  expect(content.split('\n').filter((line) => line === '---')).toHaveLength(2);
});

test('every tenth note carries a date in its file name', () => {
  const { relativePath } = buildNote(10, 1000, createRandom(1));

  expect(relativePath).toMatch(/\d{4}-\d{2}-\d{2} note-10\.md$/);
});

test('links to dated notes use the full file name so they resolve', () => {
  const datedNoteBaseName = path.basename(buildNote(0, 1, createRandom(1)).relativePath, '.md');
  const linkTargets = Array.from({ length: 50 }, (_, noteIndex) =>
    buildNote(noteIndex + 1, 1, createRandom(noteIndex)).content.match(/\[\[[^\]]+\]\]/g) ?? [],
  )
    .flat()
    .filter((link) => !link.startsWith('[[missing-'));

  expect(linkTargets.length).toBeGreaterThan(0);
  expect(new Set(linkTargets)).toEqual(new Set([`[[${datedNoteBaseName}]]`]));
});

test('writeFolder writes one file per note and leaves no unfinished folder', async () => {
  const outputDir = await mkdtemp(path.join(os.tmpdir(), 'markanda-bench-'));
  vi.spyOn(console, 'log').mockImplementation(() => {});
  try {
    await writeFolder(60, outputDir);

    expect(await readdir(outputDir)).toEqual(['notes-60']);
    const topicFolders = await readdir(path.join(outputDir, 'notes-60'));
    const noteFiles = (
      await Promise.all(
        topicFolders.map((folder) => readdir(path.join(outputDir, 'notes-60', folder))),
      )
    ).flat();
    expect(noteFiles).toHaveLength(60);
  } finally {
    vi.restoreAllMocks();
    await rm(outputDir, { recursive: true, force: true });
  }
});
