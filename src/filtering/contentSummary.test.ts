import { describe, expect, it } from 'vitest';
import { parseText } from '../../fixtures/fixtureNotes';
import { NoteIndex } from '../indexing/noteIndex';
import { Vocabulary } from '../indexing/vocabulary';
import { summarizeContent } from './contentSummary';
import { fullIdSet } from './idSet';

function summaryOf(markdownByPath: Record<string, string>) {
  const index = new NoteIndex(new Vocabulary());
  index.addBatch(Object.entries(markdownByPath).map(([path, markdown]) => parseText(markdown, {}, path)));
  index.reassignIdsByPath();
  return summarizeContent(index, fullIdSet(index.noteCount));
}

describe('summarizeContent', () => {
  const summary = summaryOf({
    'a.md': '# One\n\n## Two\n\n- [ ] open\n- [x] done\n- [x] done too\n\n```ts\nlet a;\n```\n\n```ts\nlet b;\n```\n\n![pic](pic.png)\n',
    'b.md': '# Three\n\n```python\nx = 1\n```\n\n```\nno language\n```\n\n| a | b |\n| - | - |\n| 1 | 2 |\n',
  });

  it('counts open and done tasks over all notes', () => {
    expect([summary.openTaskCount, summary.doneTaskCount, summary.noteWithTaskCount]).toEqual([1, 2, 1]);
  });

  it('counts code blocks by language, most blocks first, and skips blocks with no language', () => {
    expect(summary.codeLanguages).toEqual([
      { language: 'ts', blockCount: 2, noteCount: 1 },
      { language: 'python', blockCount: 1, noteCount: 1 },
    ]);
    expect(summary.codeBlockCount).toBe(3);
  });

  it('counts images, tables and headings by level', () => {
    expect([summary.imageCount, summary.noteWithImageCount]).toEqual([1, 1]);
    expect([summary.tableCount, summary.noteWithTableCount]).toEqual([1, 1]);
    expect(summary.headingCounts).toEqual([2, 1, 0, 0, 0, 0]);
  });

  it('gives zeros for no notes', () => {
    const empty = summaryOf({});
    expect([empty.openTaskCount, empty.codeBlockCount, empty.imageCount, empty.tableCount]).toEqual([0, 0, 0, 0]);
    expect(empty.codeLanguages).toEqual([]);
  });
});
