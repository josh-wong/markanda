import { describe, expect, test } from 'vitest';
import { parseNoteText, type ParseOptions } from './parseNote';

const OPTIONS: ParseOptions = { dialect: 'plain', tagKeys: ['tags'], createdDateKey: '', modifiedDateKey: '' };

const parseMdx = (text: string, path = 'docs/page.mdx') => parseNoteText(text, { path, size: text.length, lastModified: 0 }, OPTIONS);
const wordsOf = (text: string) => [...parseMdx(text).termCounts.keys()].sort();

describe('MDX files', () => {
  test('imports, exports, expressions and MDX comments are not words', () => {
    const text = `import Tabs from '@theme/Tabs';\nexport const meta = { owner: 'docs' };\n\nalpha {props.beta} gamma\n\n{/* delta */}\n`;

    expect(wordsOf(text)).toEqual(['alpha', 'gamma']);
  });

  test('text between component tags counts even without blank lines, and tags and attributes do not', () => {
    const text = `<Tabs groupId="edition">\n<TabItem value="cluster" label="Cluster">\nalpha beta\n</TabItem>\n</Tabs>\n`;

    expect(wordsOf(text)).toEqual(['alpha', 'beta']);
  });

  test('HTML comments and heading IDs are accepted and not counted', () => {
    const note = parseMdx(`import X from './x';\n\n# Title {#custom-id}\n\n<!-- hidden\nwords -->\n\n<Note>alpha</Note>\n`);

    expect(note.title).toBe('Title');
    expect([...note.termCounts.keys()].sort()).toEqual(['alpha', 'title']);
  });

  test.each([
    ['escaped', '# Title \\{#cid}\n', 'Title'],
    ['escaped at both braces', '# Title \\{#cid\\}\n', 'Title'],
    ['under a setext heading', 'Title {#cid}\n===\n', 'Title'],
    ['escaped under a setext level-two heading', 'Title \\{#cid}\n---\n', 'page'],
  ])('a heading ID that is %s is not part of the title, words or tags', (_, heading, title) => {
    const note = parseMdx(`import X from './x';\n\n${heading}\nalpha\n`);

    expect(note.title).toBe(title);
    expect([...note.termCounts.keys()].sort()).toEqual(['alpha', 'title']);
    expect(note.tags).toEqual([]);
  });

  test.each([
    ['fenced block', '```html\n<!--\n```\n\nalpha <Note>beta</Note>\n\n<!-- gamma -->\n'],
    ['line starting with a triple-backtick span', '```<!--``` opens a comment\n\nalpha <Note>beta</Note>\n\n<!-- gamma -->\n'],
    ['fence opened on a list line', '- ```bash\n  a\n\n  b\n  ```\n\nalpha <Note>beta</Note>\n\n<!-- gamma -->\n'],
    ['fence opened on a numbered list line in a quote', '> 1. ~~~\n>    a\n>    ~~~\n\nalpha <Note>beta</Note>\n\n<!-- gamma -->\n'],
    ['code span', 'Type `<!--` alpha <Note>beta</Note>\n\n<!-- gamma -->\n'],
  ])('code in a %s does not hide the text after it', (_, text) => {
    const words = wordsOf(`import X from './x';\n\n${text}`);

    expect(words).toContain('alpha');
    expect(words).toContain('beta');
    expect(words).not.toContain('gamma');
    expect(words).not.toContain('import');
  });

  test.each([
    ['an escaped backtick', 'press the \\` key\n<!-- gamma -->\nand `x` here\n'],
    ['a lone backtick on the line before', 'press the ` key\n<!-- gamma -->\nand `x` here\n'],
    ['a lone backtick in an earlier list item', '- press ` key\n- <!-- gamma --> and `x`\n'],
    ['a lone backtick in a heading', '# the ` key\nalpha <!-- gamma --> and `x`\n'],
  ])('a comment after %s is still blanked', (_, text) => {
    const words = wordsOf(`import X from './x';\n\n${text}`);

    expect(words).toContain('key');
    expect(words).not.toContain('gamma');
    expect(words).not.toContain('import');
  });

  test.each([
    ['an attribute string', '<Code value="<!--" />'],
    ['a later attribute string', '<Code lang="html" value=\'<!--\' />'],
    ['a string expression', '<Code value={"<!--"} />'],
    ['an MDX comment', '{/* <!-- delta */}'],
  ])('a comment opener in %s does not break the file', (_, syntax) => {
    const words = wordsOf(`import X from './x';\n\n${syntax}\n\nalpha\n\n<!-- gamma -->\n`);

    expect(words).toEqual(['alpha']);
  });

  test('headings, links, tags and code inside components are still counted', () => {
    const note = parseMdx(`<Box>\n\n## Setup\n\nSee [guide](./guide.mdx) #howto\n\n\`\`\`sql\nSELECT 1;\n\`\`\`\n\n</Box>\n`);

    expect(note.headings).toEqual([0, 1, 0, 0, 0, 0]);
    expect(note.links).toEqual([{ target: './guide.mdx', kind: 'md' }]);
    expect(note.tags).toEqual(['howto']);
    expect(note.codeLangs).toEqual(['sql']);
  });

  test('invalid MDX is parsed as plain Markdown', () => {
    const note = parseMdx('# Broken\n\nalpha <br> beta\n');

    expect(note.title).toBe('Broken');
    expect(note.termCounts.has('alpha')).toBe(true);
    expect(note.termCounts.has('beta')).toBe(true);
  });

  test('a file without a title is named without the .mdx extension', () => {
    expect(parseMdx('alpha', 'docs/Getting Started.MDX').title).toBe('Getting Started');
  });

  test('a .md file is not parsed as MDX', () => {
    expect([...parseMdx('alpha {beta}', 'page.md').termCounts.keys()]).toContain('beta');
  });
});
