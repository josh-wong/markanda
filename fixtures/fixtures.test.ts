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

  test('invalid-yaml.md keeps its unclosed flow sequence so the frontmatter cannot parse', () => {
    const text = readFixture('edge-cases/invalid-yaml.md').toString('utf8');

    expect(text).toContain('tags: [unclosed\n');
    expect(text).toContain('status: : bad');
  });

  test('json-frontmatter.md opens with a JSON object instead of a YAML fence', () => {
    const text = readFixture('edge-cases/json-frontmatter.md').toString('utf8');

    expect(text.startsWith('{')).toBe(true);
    expect(text).not.toMatch(/^---/);
  });

  test('broken-links.md points only at targets that do not exist in the fixtures', () => {
    const text = readFixture('edge-cases/broken-links.md').toString('utf8');
    const fileNames = readdirSync(path.join(FIXTURES_DIR, 'edge-cases'), { recursive: true }).map(String);

    expect(text).toContain('[[Does not exist]]');
    expect(text).toContain('![[missing-image.png]]');
    expect(text).toContain('[gone](./gone.md)');
    expect(text).toContain('[[Welcome#No such heading]]');
    expect(fileNames).not.toContain('Does not exist.md');
    expect(fileNames).not.toContain('missing-image.png');
    expect(fileNames).not.toContain('gone.md');
  });

  test('japanese-emoji.md keeps Japanese text and multi-codepoint emoji for word segmentation tests', () => {
    const text = readFixture('edge-cases/japanese-emoji.md').toString('utf8');

    expect(text).toContain('日本語');
    expect(text).toContain('\u200d'); // zero-width joiner in the family emoji
    expect(text).toContain('🇯🇵');
    expect(text).toContain('\u20e3'); // combining keycap
  });
});
