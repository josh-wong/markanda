import { describe, expect, test } from 'vitest';
import { parseYamlFrontmatter, splitFrontmatter } from './frontmatter';

describe('splitFrontmatter', () => {
  test('a YAML fence at the start gives its source and the remaining body', () => {
    expect(splitFrontmatter('---\ntitle: A\n---\nBody\n')).toEqual({
      kind: 'yaml',
      yamlSource: 'title: A',
      body: 'Body\n',
    });
  });

  test('an empty YAML fence gives an empty source', () => {
    expect(splitFrontmatter('---\n---\nBody')).toMatchObject({ kind: 'yaml', yamlSource: '', body: 'Body' });
  });

  test('a fence that never closes is body text', () => {
    expect(splitFrontmatter('---\ntitle: A\nBody')).toEqual({ kind: 'none', body: '---\ntitle: A\nBody' });
  });

  test('a fence that does not start at the first character is body text', () => {
    expect(splitFrontmatter('\n---\ntitle: A\n---\n').kind).toBe('none');
  });

  test('a +++ fence is unsupported TOML and is removed from the body', () => {
    expect(splitFrontmatter('+++\ntitle = "A"\n+++\nBody')).toEqual({
      kind: 'unsupported',
      format: 'toml',
      body: 'Body',
    });
  });

  test('a leading JSON object is unsupported JSON, even with braces inside strings', () => {
    expect(splitFrontmatter('{"title": "a } b"}\nBody')).toEqual({
      kind: 'unsupported',
      format: 'json',
      body: '\nBody',
    });
  });

  test('a leading brace that is not valid JSON is body text', () => {
    expect(splitFrontmatter('{not json} and text').kind).toBe('none');
  });
});

describe('parseYamlFrontmatter', () => {
  test('a mapping comes back as an object, with dates left as strings', () => {
    expect(parseYamlFrontmatter('title: A\ncreated: 2026-01-02')).toEqual({
      fm: { title: 'A', created: '2026-01-02' },
    });
  });

  test('empty source gives an empty object, not null', () => {
    expect(parseYamlFrontmatter('')).toEqual({ fm: {} });
  });

  test('a list at the top level is rejected with a message', () => {
    expect(parseYamlFrontmatter('- a\n- b')).toEqual({
      fm: null,
      error: 'Frontmatter must be a mapping of keys to values',
    });
  });

  test('a syntax error gives null and a one-line message', () => {
    const { fm, error } = parseYamlFrontmatter('tags: [unclosed\nstatus: ok');

    expect(fm).toBeNull();
    expect(error).not.toContain('\n');
    expect(error).not.toBe('');
  });
});
