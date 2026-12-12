import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

const FIXTURES_DIR = import.meta.dirname;

function readFixture(relativePath: string): Buffer {
  return readFileSync(path.join(FIXTURES_DIR, relativePath));
}

describe('dialect fixtures', () => {
  test.each(['obsidian', 'logseq', 'hugo', 'plain'])('%s folder exists and holds notes', (dialect) => {
    const entries = readdirSync(path.join(FIXTURES_DIR, dialect), { recursive: true });

    expect(entries.some((entry) => String(entry).endsWith('.md'))).toBe(true);
  });

  test('Obsidian and Logseq folders carry the markers dialect detection looks for', () => {
    expect(readdirSync(path.join(FIXTURES_DIR, 'obsidian'))).toContain('.obsidian');
    expect(readdirSync(path.join(FIXTURES_DIR, 'logseq'))).toContain('logseq');
  });
});

describe('edge-case fixtures', () => {
  test('bom.md starts with a UTF-8 byte order mark', () => {
    expect([...readFixture('edge-cases/bom.md').subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  });

  test('crlf.md uses Windows line endings throughout', () => {
    const text = readFixture('edge-cases/crlf.md').toString('utf8');

    expect(text).toContain('\r\n');
    expect(text).not.toMatch(/(?<!\r)\n/);
  });

  test('duplicate-titles holds two notes with the same file name', () => {
    const first = readFixture('edge-cases/duplicate-titles/a/Meeting.md').toString('utf8');
    const second = readFixture('edge-cases/duplicate-titles/b/Meeting.md').toString('utf8');

    expect(first).toContain('title: Meeting notes');
    expect(second).toContain('title: Meeting notes');
  });
});
