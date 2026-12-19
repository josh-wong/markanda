import { describe, expect, test } from 'vitest';
import { FIXTURE_MODIFIED_TIME, parseFixture, parseText } from '../../fixtures/fixtureNotes';

const utcDay = (isoDate: string) => Date.parse(isoDate);

describe('Obsidian fixture', () => {
  test('Welcome.md takes frontmatter and inline tags, with nested tags kept whole', () => {
    const note = parseFixture('obsidian', 'Welcome.md');

    expect(note.tags).toEqual(['meta', 'onboarding', 'getting-started', 'projects/garden']);
    expect(note.title).toBe('Welcome');
    expect(note.created).toBe(utcDay('2026-01-02'));
    expect(note.createdSource).toBe('frontmatter');
  });

  test('Garden.md skips tags inside %%comments%%, wikilink headings and aliases, and colour codes', () => {
    const note = parseFixture('obsidian', 'Projects/Garden.md');

    expect(note.tags).toEqual(['projects', 'outdoors']);
  });

  test('Garden.md counts headings, tasks and the modified date from frontmatter', () => {
    const note = parseFixture('obsidian', 'Projects/Garden.md');

    expect(note.headings).toEqual([1, 1, 0, 0, 0, 0]);
    expect({ open: note.tasksOpen, done: note.tasksDone }).toEqual({ open: 1, done: 1 });
    expect(note.modified).toBe(utcDay('2026-03-01'));
  });

  test('Garden.md leaves callout markers and hidden comment text out of the word counts', () => {
    const note = parseFixture('obsidian', 'Projects/Garden.md');

    expect(note.termCounts.has('hidden')).toBe(false);
    expect(note.termCounts.has('!note')).toBe(false);
    expect(note.termCounts.get('callout')).toBe(1);
  });

  test('a note without frontmatter takes its created date from the file name', () => {
    const note = parseFixture('obsidian', 'Daily/2026-01-05.md');

    expect(note.created).toBe(utcDay('2026-01-05'));
    expect(note.createdSource).toBe('filename');
    expect(note.fm).toBeNull();
    expect(note.modified).toBe(FIXTURE_MODIFIED_TIME);
  });
});

describe('Logseq fixture', () => {
  test('a page reads its properties as frontmatter, keeps them out of the body and merges property tags with inline tags', () => {
    const note = parseFixture('logseq', 'pages/Reading.md');

    expect(note.fm).toEqual({ title: 'Reading', tags: ['books', 'notes'], status: 'active' });
    expect(note.fmError).toBeUndefined();
    expect(note.tags).toEqual(['books', 'notes', 'databases']);
    expect(note.termCounts.has('status')).toBe(false);
    expect(note.termCounts.get('currently')).toBe(1);
  });

  test('a journal without properties has no frontmatter', () => {
    const note = parseFixture('logseq', 'journals/2026_01_05.md');

    expect(note.fm).toBeNull();
  });
});

describe('Hugo fixture', () => {
  test('TOML frontmatter is read, drives the dates and tags, and is not counted as body text', () => {
    const note = parseFixture('hugo', 'content/posts/first-post.md');

    expect(note.fm).toMatchObject({ title: 'First post', draft: false, tags: ['hugo', 'intro'], categories: ['news'] });
    expect(note.fmError).toBeUndefined();
    expect(note.title).toBe('First post');
    expect(note.created).toBe(Date.UTC(2026, 0, 15, 9, 30));
    expect(note.createdSource).toBe('frontmatter');
    expect(note.tags).toEqual(['hugo', 'intro']);
    expect(note.termCounts.has('draft')).toBe(false);
    expect(note.termCounts.get('first')).toBe(1);
  });

  test('YAML frontmatter in a Hugo folder is read normally', () => {
    const note = parseFixture('hugo', 'content/about.md');

    expect(note.fm).toEqual({ title: 'About', date: '2026-01-01' });
    expect(note.created).toBe(utcDay('2026-01-01'));
  });
});

describe('malformed TOML frontmatter', () => {
  const note = parseText('+++\ntitle = "unclosed\n+++\nBody words here\n');

  test('stores a one-line error and no frontmatter', () => {
    expect(note.fm).toBeNull();
    expect(note.fmError).toBeTruthy();
    expect(note.fmError).not.toContain('\n');
  });

  test('still counts the body, so the scan continues', () => {
    expect(note.termCounts.get('words')).toBe(1);
    expect(note.termCounts.has('unclosed')).toBe(false);
  });
});

describe('Logseq properties', () => {
  const logseq = { dialect: 'logseq' } as const;

  test('a YYYY_MM_DD file name is the created date, from the file name', () => {
    const note = parseText('- Body', logseq, '2026_01_05.md');

    expect(note.created).toBe(utcDay('2026-01-05'));
    expect(note.createdSource).toBe('filename');
  });

  test('a YYYY-MM-DD file name is the created date in a Logseq folder', () => {
    const note = parseText('- Body', logseq, '2026-01-05.md');

    expect(note.created).toBe(utcDay('2026-01-05'));
    expect(note.createdSource).toBe('filename');
  });

  test('a file name that mixes - and _ is not a date', () => {
    const note = parseText('- Body', logseq, '2026-01_05 standup.md');

    expect(note.createdSource).toBe('mtime');
  });

  test('a YYYY_MM_DD file name that is not a real date falls back to the file date', () => {
    const note = parseText('- Body', logseq, '2026_02_31.md');

    expect(note.createdSource).toBe('mtime');
  });

  test('a YYYY_MM_DD file name is not a date outside a Logseq folder', () => {
    const note = parseText('Body', { dialect: 'plain' }, '2026_01_05.md');

    expect(note.createdSource).toBe('mtime');
  });

  test('are read only in a Logseq folder', () => {
    expect(parseText('title:: A\n\n- Body', { dialect: 'plain' }).fm).toBeNull();
  });

  test('an empty value is an empty string and a value keeps its own colons', () => {
    expect(parseText('status::\nlink:: https://example.com/a\n\n- Body', logseq).fm).toEqual({
      status: '',
      link: 'https://example.com/a',
    });
  });

  test('a first bullet that holds the properties is read, and the next bullet stays body text', () => {
    const note = parseText('- title:: A\n- Body words\n', logseq);

    expect(note.fm).toEqual({ title: 'A' });
    expect(note.title).toBe('A');
    expect(note.termCounts.get('words')).toBe(1);
  });

  test('wikilink brackets are dropped from tags and aliases, which split on commas', () => {
    const note = parseText('tags:: [[Books]], notes\nalias:: Reads, Reading\n\n- Body', logseq);

    expect(note.fm).toEqual({ tags: ['Books', 'notes'], alias: ['Reads', 'Reading'] });
    expect(note.tags).toEqual(['Books', 'notes']);
  });

  test('a second bullet of properties stays body text', () => {
    const note = parseText('- project:: Alpha\n- project:: Beta\n- Meeting notes\n', logseq);

    expect(note.fm).toEqual({ project: 'Alpha' });
    expect(note.termCounts.get('beta')).toBe(1);
  });

  test('indented properties continue the first bullet', () => {
    const note = parseText('- title:: A\n  status:: done\n- Body', logseq);

    expect(note.fm).toEqual({ title: 'A', status: 'done' });
  });

  test('a comma inside a wikilink stays in the tag name', () => {
    const note = parseText('tags:: [[Smith, John]], books\n', logseq);

    expect(note.fm).toEqual({ tags: ['Smith, John', 'books'] });
  });

  test('a property line after the first block is body text', () => {
    const note = parseText('- First block\n- key:: value\n', logseq);

    expect(note.fm).toBeNull();
  });

  test('a page of properties only has no body words', () => {
    const note = parseText('title:: A\n', logseq);

    expect(note.fm).toEqual({ title: 'A' });
    expect(note.words).toBe(0);
  });
});

describe('plain fixture', () => {
  test('the first H1 becomes the title when frontmatter has none', () => {
    expect(parseFixture('plain', 'notes/todo.md').title).toBe('To do');
  });

  test('task items count as open or done', () => {
    const note = parseFixture('plain', 'notes/todo.md');

    expect({ open: note.tasksOpen, done: note.tasksDone }).toEqual({ open: 1, done: 1 });
  });
});

describe('edge-case fixtures', () => {
  test('bom.md has its byte order mark stripped so frontmatter still parses', () => {
    const note = parseFixture('edge-cases', 'bom.md');

    expect(note.fm).toEqual({ title: 'Byte order mark', tags: ['bom'] });
    expect(note.fmError).toBeUndefined();
  });

  test('crlf.md parses the same as it would with LF line endings', () => {
    const note = parseFixture('edge-cases', 'crlf.md');

    expect(note.fm).toEqual({ title: 'Windows line endings', tags: ['crlf'] });
    expect(note.termCounts.get('line')).toBe(2);
  });

  test('invalid-yaml.md stores the error, keeps the filename title, and still counts the body', () => {
    const note = parseFixture('edge-cases', 'invalid-yaml.md');

    expect(note.fmError).toMatch(/flow sequence/i);
    expect(note.fm).toBeNull();
    expect(note.title).toBe('invalid-yaml');
    expect(note.words).toBeGreaterThan(5);
    expect(note.tags).toEqual([]);
  });

  test('json-frontmatter.md is read as frontmatter and its keys stay out of the body', () => {
    const note = parseFixture('edge-cases', 'json-frontmatter.md');

    expect(note.fm).toEqual({ title: 'JSON frontmatter', tags: ['json'] });
    expect(note.title).toBe('JSON frontmatter');
    expect(note.tags).toEqual(['json']);
    expect(note.termCounts.has('tags')).toBe(false);
  });

  test('japanese-emoji.md segments Japanese into several terms and counts characters apart from words', () => {
    const note = parseFixture('edge-cases', 'japanese-emoji.md');

    expect(note.termCounts.has('日本語')).toBe(true);
    expect(note.termCounts.get('の')).toBeGreaterThan(1);
    expect(note.chars).toBeGreaterThan(note.words);
  });

  test('duplicate-titles notes each keep the shared frontmatter title and their own folder', () => {
    const first = parseFixture('edge-cases', 'duplicate-titles/a/Meeting.md');
    const second = parseFixture('edge-cases', 'duplicate-titles/b/Meeting.md');

    expect([first.title, second.title]).toEqual(['Meeting notes', 'Meeting notes']);
    expect([first.folder, second.folder]).toEqual(['duplicate-titles/a', 'duplicate-titles/b']);
  });

  test('broken-links.md produces no tags from wikilinks, embeds or heading links', () => {
    expect(parseFixture('edge-cases', 'broken-links.md').tags).toEqual([]);
  });
});

describe('body structure', () => {
  test('an escaped hash does not start a tag', () => {
    expect(parseText('use \\#hashtag or &#35;other, and #real').tags).toEqual(['real']);
  });

  test('text in code blocks, inline code, HTML comments and math never becomes words or tags', () => {
    const note = parseText(
      [
        'visible',
        '',
        '```ts',
        'const hiddencode = "#codetag";',
        '```',
        '',
        'inline `hiddeninline #inlinetag` end',
        '',
        '<!-- hiddencomment #commenttag -->',
        '',
        '$$',
        'hiddenmath',
        '$$',
      ].join('\n'),
    );

    expect([...note.termCounts.keys()].sort()).toEqual(['end', 'inline', 'visible']);
    expect(note.tags).toEqual([]);
  });

  test('code fences are counted by language, lowercased, and fences without a language are not', () => {
    const note = parseText('```TS\na\n```\n\n```\nb\n```\n\n```python title="x"\nc\n```\n');

    expect(note.codeLangs).toEqual(['ts', 'python']);
  });

  test('images and tables are counted', () => {
    const note = parseText('![one](a.png) ![two](b.png)\n\n| a | b |\n| - | - |\n| 1 | 2 |\n');

    expect({ images: note.images, tables: note.tables }).toEqual({ images: 2, tables: 1 });
  });

  test('every heading level is counted, ATX and setext', () => {
    const note = parseText('# One\n\n## Two\n\n###### Six\n\nSetext one\n===\n\nSetext two\n---\n');

    expect(note.headings).toEqual([2, 2, 0, 0, 0, 1]);
    expect(note.title).toBe('One');
  });

  test('a dollar amount is not math in a plain folder, but $x$ is excluded in an Obsidian vault', () => {
    const text = 'Costs $5 and later $10 apply.\n\nInline $hiddenmath$ here.';

    expect(parseText(text, { dialect: 'plain' }).termCounts.has('later')).toBe(true);
    expect(parseText(text, { dialect: 'obsidian' }).termCounts.has('hiddenmath')).toBe(false);
  });

  test.each([
    ['a frontmatter title wins over an H1', '---\ntitle: From fm\n---\n# From H1', 'From fm', 'frontmatter'],
    ['an H1 is used when there is no frontmatter title', '# From H1', 'From H1', 'h1'],
    ['an H1 equal to the file name still counts as an H1', '# Note', 'Note', 'h1'],
    ['the file name is used when there is no title or H1', 'Just text.', 'Note', 'filename'],
  ])('%s', (_scenario, text, title, titleSource) => {
    expect(parseText(text, {}, 'Note.md')).toMatchObject({ title, titleSource });
  });

  test('an empty file gives a record of zeros and the file name as its title', () => {
    const note = parseText('', {}, 'folder/Empty note.md');

    expect(note).toMatchObject({
      title: 'Empty note',
      folder: 'folder',
      words: 0,
      chars: 0,
      tags: [],
      headings: [0, 0, 0, 0, 0, 0],
    });
    expect(note.termCounts.size).toBe(0);
  });

  test('terms are lowercased and counted per note', () => {
    const note = parseText('Apple apple APPLE pear');

    expect(note.termCounts.get('apple')).toBe(3);
    expect(note.words).toBe(4);
  });

  test('a frontmatter title wins over the first H1', () => {
    expect(parseText('---\ntitle: From frontmatter\n---\n# From heading\n').title).toBe('From frontmatter');
  });
});

describe('dates', () => {
  test('the mapped frontmatter key beats the default keys', () => {
    const note = parseText('---\ncreated: 2020-01-01\nMade On: 2021-06-15\n---\n', { createdDateKey: 'made on' });

    expect(note.created).toBe(utcDay('2021-06-15'));
  });

  test('an unparseable frontmatter date falls through to the file name', () => {
    const note = parseText('---\ncreated: not a date\n---\n', {}, '2024-02-29 leap.md');

    expect(note.created).toBe(utcDay('2024-02-29'));
    expect(note.createdSource).toBe('filename');
  });

  test.each(['Draft 3', 'Chapter 7', 'January 5, 2026', '2026-13-05', '2026-02-31', '2026-04-31'])(
    'the frontmatter value "%s" is not a date, so the file time stands in, marked mtime',
    (value) => {
      const note = parseText(`---\ncreated: ${value}\n---\n`);

      expect(note.createdSource).toBe('mtime');
    },
  );

  test('the frontmatter date-time "2026-02-31 10:00" is not a date, so the file time stands in, marked mtime', () => {
    const note = parseText('---\ncreated: "2026-02-31 10:00"\n---\n');

    expect(note.createdSource).toBe('mtime');
  });

  test.each([
    ['2026-01-02 10:00', '2026-01-02T10:00:00Z'],
    ['2026-01-02T10:00:30', '2026-01-02T10:00:30Z'],
    ['2026-01-02T10:00:00+02:00', '2026-01-02T08:00:00Z'],
    ['2026-01-05 10:00:00 +0100', '2026-01-05T09:00:00Z'],
    ['2026-01-05 10:00:00 -05:30', '2026-01-05T15:30:00Z'],
    ['2026-01-05 10:00 +01', '2026-01-05T09:00:00Z'],
    ['2026-01-05 10:00:00Z', '2026-01-05T10:00:00Z'],
  ])('the frontmatter date-time %s is read as %s, whatever the viewer time zone', (value, utcEquivalent) => {
    const note = parseText(`---\ncreated: "${value}"\n---\n`);

    expect(note.created).toBe(utcDay(utcEquivalent));
    expect(note.createdSource).toBe('frontmatter');
  });

  test('a look-alike date in the file name is ignored and the file time stands in, marked mtime', () => {
    const note = parseText('text', {}, '2026-02-31 not real.md');

    expect(note.created).toBe(FIXTURE_MODIFIED_TIME);
    expect(note.createdSource).toBe('mtime');
  });

  test.each(['2026-13-05 month.md', '2026-00-10 month.md', '0050-01-01 year.md'])(
    'the file name %s has no real date, so it is not trusted as created',
    (fileName) => {
      const note = parseText('text', {}, fileName);

      expect(note.createdSource).toBe('mtime');
    },
  );

  test('modified comes from the updated key, and from the file time when no key is set', () => {
    expect(parseText('---\nupdated: 2026-01-02\n---\n').modified).toBe(utcDay('2026-01-02'));
    expect(parseText('---\ntitle: x\n---\n').modified).toBe(FIXTURE_MODIFIED_TIME);
  });
});

describe('syntax that is not prose', () => {
  test('link destinations, titles, reference labels and definitions add no words', () => {
    const note = parseText(
      'See [shown](http://hiddendest.example "hiddentitle") and [other][hiddenref].\n\n[hiddenref]: http://hiddendef.example "hiddendeftitle"\n',
    );

    expect([...note.termCounts.keys()].sort()).toEqual(['and', 'other', 'see', 'shown']);
  });
});

describe('phrases', () => {
  test('are counted from the prose only when the parse asks for them', () => {
    const markdown = '# Notes\n\nGraph database design.\n\n```\nsecret code block\n```\n';

    expect(parseText(markdown).phraseCounts).toBeUndefined();
    expect([...(parseText(markdown, { collectPhrases: true }).phraseCounts ?? [])]).toEqual([
      ['graph database', 1],
      ['database design', 1],
      ['graph database design', 1],
    ]);
  });

  test('still reads a tag and a wikilink that sit next to links', () => {
    const note = parseText('see [a](u)#tag and [a](u) [[Other]] x');

    expect(note.tags).toEqual(['tag']);
    expect(note.links).toContainEqual({ target: 'Other', kind: 'wiki' });
  });

  test('run across a link whose address holds parentheses', () => {
    const phraseCounts = parseText('see [open source](https://en.wikipedia.org/wiki/Foo_(bar)) tools', { collectPhrases: true }).phraseCounts;

    expect(phraseCounts?.get('source tools')).toBe(1);
  });

  test('run across a link in the middle of a sentence', () => {
    const phraseCounts = parseText('see [open source](https://example.com) tools', { collectPhrases: true }).phraseCounts;

    expect([...(phraseCounts ?? [])]).toEqual([
      ['see open', 1],
      ['open source', 1],
      ['see open source', 1],
      ['source tools', 1],
      ['open source tools', 1],
    ]);
  });
});
