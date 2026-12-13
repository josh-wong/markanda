import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { detectDialect } from '../src/parsing/dialect';
import type { ParseOptions } from '../src/parsing/parseNote';
import { parseNoteText } from '../src/parsing/parseNote';
import type { ParsedNote } from '../src/parsing/parsedNote';

const FIXTURES_DIR = import.meta.dirname;
export const FIXTURE_MODIFIED_TIME = Date.UTC(2023, 10, 14);

export const PLAIN_OPTIONS: ParseOptions = {
  dialect: 'plain',
  tagKeys: ['tags', 'tag'],
  createdDateKey: '',
  modifiedDateKey: '',
};

/** Parses one fixture file the way a scan of its folder would, with the dialect that folder's top level implies. */
export function parseFixture(folderName: string, relativePath: string): ParsedNote {
  const folderPath = path.join(FIXTURES_DIR, folderName);
  const filePath = path.join(folderPath, relativePath);
  const options = { ...PLAIN_OPTIONS, dialect: detectDialect(readdirSync(folderPath)) };
  const file = { path: relativePath, size: statSync(filePath).size, lastModified: FIXTURE_MODIFIED_TIME };
  return parseNoteText(readFileSync(filePath, 'utf8'), file, options);
}

export function parseText(markdown: string, options: Partial<ParseOptions> = {}, notePath = 'note.md'): ParsedNote {
  const file = { path: notePath, size: markdown.length, lastModified: FIXTURE_MODIFIED_TIME };
  return parseNoteText(markdown, file, { ...PLAIN_OPTIONS, ...options });
}
