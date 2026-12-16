import { describe, expect, it } from 'vitest';
import { parseFixture, parseText } from '../../fixtures/fixtureNotes';
import { extractWikilinks, linkFromDestination } from './links';

describe('extractWikilinks', () => {
  it('drops the alias but keeps the heading and block parts for resolution to judge', () => {
    expect(extractWikilinks('See [[Welcome|the start]], [[Garden#Tasks]] and [[Plan^abc123]].')).toEqual([
      { target: 'Welcome', kind: 'wiki' },
      { target: 'Garden#Tasks', kind: 'wiki' },
      { target: 'Plan^abc123', kind: 'wiki' },
    ]);
  });

  it('marks an embed and skips a link to a heading in the same note', () => {
    expect(extractWikilinks('![[diagram.png]] and [[#Tasks]]')).toEqual([{ target: 'diagram.png', kind: 'embed' }]);
  });

  it('keeps a target made only of digits, since a note can be named 2024', () => {
    expect(extractWikilinks('see [[2024]]')).toEqual([{ target: '2024', kind: 'wiki' }]);
  });

  it('returns nothing for text without wikilinks', () => {
    expect(extractWikilinks('plain [text] with (parens)')).toEqual([]);
  });
});

describe('linkFromDestination', () => {
  it.each([
    ['https://example.org/a?b=1#c', { target: 'https://example.org/a?b=1#c', kind: 'url' }],
    ['www.example.org', { target: 'www.example.org', kind: 'url' }],
    ['./gone.md#top', { target: './gone.md', kind: 'md' }],
    ['<my%20file.md>', { target: 'my file.md', kind: 'md' }],
    ['100%.md', { target: '100%.md', kind: 'md' }],
  ])('reads %s', (destination, expected) => {
    expect(linkFromDestination(destination)).toEqual(expected);
  });

  it.each(['#anchor', '', 'mailto:a@b.c', '//cdn.example.org/x.js'])('ignores %j', (destination) => {
    expect(linkFromDestination(destination)).toBeUndefined();
  });
});

describe('links in a parsed note', () => {
  it('collects wikilinks, Markdown links, reference definitions and autolinks once each', () => {
    const note = parseText(
      [
        '[a](a.md) and [a again](a.md#part) and [ref][r] and <https://example.org/x>.',
        'Bare https://bare.example.org/y and [[Other]] twice [[Other]].',
        '',
        '[r]: refs/target.md "Title"',
      ].join('\n'),
    );
    expect(note.links).toEqual([
      { target: 'Other', kind: 'wiki' },
      { target: 'a.md', kind: 'md' },
      { target: 'https://example.org/x', kind: 'url' },
      { target: 'https://bare.example.org/y', kind: 'url' },
      { target: 'refs/target.md', kind: 'md' },
    ]);
  });

  it('does not count a definition that only images use, but counts one a link also uses', () => {
    const links = parseText(
      [
        '![logo][cdn] and ![Photo][] and ![shot]',
        'A [page][site], and ![site][site] too.',
        '',
        '[cdn]: https://cdn.example.org/logo.png',
        '[photo]: https://img.example.org/p.png',
        '[SHOT]: https://img.example.org/s.png',
        '[site]: https://site.example.org/',
        '[spare]: https://spare.example.org/',
      ].join('\n'),
    ).links;

    expect(links).toEqual([
      { target: 'https://site.example.org/', kind: 'url' },
      { target: 'https://spare.example.org/', kind: 'url' },
    ]);
  });

  it('ignores images, code and links hidden in code spans', () => {
    const note = parseText('![alt [x]](pic.png) `[[Code]]` and [real](real.md)\n\n```\n[[Fenced]] [f](f.md)\n```');
    expect(note.links).toEqual([{ target: 'real.md', kind: 'md' }]);
  });

  it('ignores a wikilink inside an Obsidian comment', () => {
    const note = parseText('%%[[Hidden]]%% [[Shown]]', { dialect: 'obsidian' });
    expect(note.links).toEqual([{ target: 'Shown', kind: 'wiki' }]);
  });

  it('ignores a Markdown link inside an Obsidian comment', () => {
    const note = parseText('%%[hidden](a.md)%% [shown](b.md)', { dialect: 'obsidian' });
    expect(note.links).toEqual([{ target: 'b.md', kind: 'md' }]);
  });

  it('keeps links between a %% in code and a later comment in an Obsidian note', () => {
    const markdown = "```js\nprintf('%%');\n```\n\n[spec](spec.md)\n\nUse `%%` here.\n\n%% todo %%";
    expect(parseText(markdown, { dialect: 'obsidian' }).links).toEqual([{ target: 'spec.md', kind: 'md' }]);
  });

  it('keeps a Markdown link inside %% text in a plain folder', () => {
    const note = parseText('%%[kept](a.md)%%', { dialect: 'plain' });
    expect(note.links).toEqual([{ target: 'a.md', kind: 'md' }]);
  });

  it('reads every kind from the broken-links fixture', () => {
    expect(parseFixture('edge-cases', 'broken-links.md').links).toEqual([
      { target: 'Does not exist', kind: 'wiki' },
      { target: 'missing-image.png', kind: 'embed' },
      { target: 'Welcome#No such heading', kind: 'wiki' },
      { target: './gone.md', kind: 'md' },
      { target: 'https://example.org', kind: 'url' },
    ]);
  });
});
