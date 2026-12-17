import type { NoteIndex } from '../indexing/noteIndex';
import { compareStrings } from './filterState';
import type { IdSet } from './idSet';

/** How many languages the code block list keeps; the total stays in `languageCount`. */
export const SHOWN_CODE_LANGUAGES = 20;

export interface CodeLanguageCount {
  language: string;
  blockCount: number;
  noteCount: number;
}

export interface ContentSummary {
  openTaskCount: number;
  doneTaskCount: number;
  /** Matching notes with at least one task. */
  noteWithTaskCount: number;
  /** Fenced blocks that name a language. Blocks with no language are not counted. */
  codeBlockCount: number;
  languageCount: number;
  /** Most blocks first, then by language. Capped at `SHOWN_CODE_LANGUAGES`. */
  codeLanguages: CodeLanguageCount[];
  imageCount: number;
  noteWithImageCount: number;
  tableCount: number;
  noteWithTableCount: number;
  /** Headings per level, h1 to h6. */
  headingCounts: number[];
}

/** Totals of what the matching notes contain. An empty `ids` gives zeros and empty lists. */
export function summarizeContent(index: NoteIndex, ids: IdSet): ContentSummary {
  const summary: ContentSummary = {
    openTaskCount: 0,
    doneTaskCount: 0,
    noteWithTaskCount: 0,
    codeBlockCount: 0,
    languageCount: 0,
    codeLanguages: [],
    imageCount: 0,
    noteWithImageCount: 0,
    tableCount: 0,
    noteWithTableCount: 0,
    headingCounts: [0, 0, 0, 0, 0, 0],
  };
  const countsByLanguage = new Map<string, CodeLanguageCount>();
  ids.forEach((id) => {
    const note = index.notes[id];
    if (!note) {
      return;
    }
    summary.openTaskCount += note.tasksOpen;
    summary.doneTaskCount += note.tasksDone;
    summary.noteWithTaskCount += note.tasksOpen + note.tasksDone > 0 ? 1 : 0;
    summary.imageCount += note.images;
    summary.noteWithImageCount += note.images > 0 ? 1 : 0;
    summary.tableCount += note.tables;
    summary.noteWithTableCount += note.tables > 0 ? 1 : 0;
    note.headings.forEach((count, levelIndex) => {
      summary.headingCounts[levelIndex] = (summary.headingCounts[levelIndex] ?? 0) + count;
    });
    summary.codeBlockCount += note.codeLangs.length;
    for (const language of new Set(note.codeLangs)) {
      const entry = countsByLanguage.get(language) ?? { language, blockCount: 0, noteCount: 0 };
      entry.noteCount++;
      countsByLanguage.set(language, entry);
    }
    for (const language of note.codeLangs) {
      countsByLanguage.get(language)!.blockCount++;
    }
  });
  summary.languageCount = countsByLanguage.size;
  summary.codeLanguages = [...countsByLanguage.values()]
    .sort((first, second) => second.blockCount - first.blockCount || compareStrings(first.language, second.language))
    .slice(0, SHOWN_CODE_LANGUAGES);
  return summary;
}
