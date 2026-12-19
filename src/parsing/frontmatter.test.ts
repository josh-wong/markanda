import { describe, expect, test } from 'vitest';
import { parseJsonFrontmatter, parseTomlFrontmatter, parseYamlFrontmatter, splitFrontmatter } from './frontmatter';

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

  test('a +++ fence gives its TOML source and the remaining body', () => {
    expect(splitFrontmatter('+++\ntitle = "A"\n+++\nBody')).toEqual({
      kind: 'toml',
      tomlSource: 'title = "A"',
      body: 'Body',
    });
  });

  test('an empty +++ fence gives an empty TOML source', () => {
    expect(splitFrontmatter('+++\n+++\nBody')).toMatchObject({ kind: 'toml', tomlSource: '', body: 'Body' });
  });

  test('a leading JSON object gives its source and the body, even with braces inside strings', () => {
    expect(splitFrontmatter('{"title": "a } b"}\nBody')).toEqual({
      kind: 'json',
      jsonSource: '{"title": "a } b"}',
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

describe('parseTomlFrontmatter', () => {
  test('keys, lists and tables come back as an object', () => {
    expect(parseTomlFrontmatter('title = "A"\ntags = ["x", "y"]\ndraft = false\n[params]\nweight = 3')).toEqual({
      fm: { title: 'A', tags: ['x', 'y'], draft: false, params: { weight: 3 } },
    });
  });

  test('dates and date times become ISO strings, like YAML dates', () => {
    expect(parseTomlFrontmatter('day = 2026-02-20\nmoment = 2026-01-15T09:30:00Z\n[params]\nlisted = [2026-03-01]')).toEqual({
      fm: { day: '2026-02-20', moment: '2026-01-15T09:30:00Z', params: { listed: ['2026-03-01'] } },
    });
  });

  test('an integer that cannot be held exactly gives null and a message', () => {
    const { fm, error } = parseTomlFrontmatter('id = 9007199254740993');

    expect(fm).toBeNull();
    expect(error).toContain('losslessly');
  });

  test('empty source gives an empty object, not null', () => {
    expect(parseTomlFrontmatter('')).toEqual({ fm: {} });
  });

  test('a syntax error gives null and a one-line message', () => {
    const { fm, error } = parseTomlFrontmatter('title = "unclosed\ndraft = true');

    expect(fm).toBeNull();
    expect(error).not.toContain('\n');
    expect(error).not.toBe('');
  });
});

describe('parseJsonFrontmatter', () => {
  test('an object comes back with its nested values', () => {
    expect(parseJsonFrontmatter('{"title": "A", "tags": ["x"], "meta": {"n": 1}}')).toEqual({
      fm: { title: 'A', tags: ['x'], meta: { n: 1 } },
    });
  });

  test('an empty object gives an empty object', () => {
    expect(parseJsonFrontmatter('{}')).toEqual({ fm: {} });
  });
});
