import { describe, expect, it } from 'vitest';
import type { NoteLink } from '../parsing/links';
import { buildLinkGraph, type LinkSource } from './linkGraph';

function note(path: string, ...links: NoteLink[]): LinkSource {
  return { path, links };
}
const wiki = (target: string): NoteLink => ({ target, kind: 'wiki' });
const embed = (target: string): NoteLink => ({ target, kind: 'embed' });
const md = (target: string): NoteLink => ({ target, kind: 'md' });

describe('wikilinks', () => {
  it('resolve by note name ignoring case and the extension', () => {
    const graph = buildLinkGraph([note('a.md', wiki('garden'), wiki('Garden.md')), note('Projects/Garden.md')]);

    expect(graph.outgoing).toEqual([[1], []]);
    expect(graph.incoming).toEqual([[], [0]]);
  });

  it('resolve by the shortest path that is unique', () => {
    const graph = buildLinkGraph([
      note('a.md', wiki('Projects/Garden'), wiki('Archive/Garden')),
      note('Projects/Garden.md'),
      note('Archive/Garden.md'),
    ]);

    expect(graph.outgoing[0]).toEqual([1, 2]);
  });

  it('prefer a note in the same folder, then the shortest path, when a name is shared', () => {
    const graph = buildLinkGraph([
      note('Projects/a.md', wiki('Garden')),
      note('Garden.md'),
      note('Projects/Garden.md'),
      note('x.md', wiki('Garden')),
    ]);

    expect(graph.outgoing[0]).toEqual([2]);
    expect(graph.outgoing[3]).toEqual([1]);
  });

  it('are unresolved when no note has the name', () => {
    const graph = buildLinkGraph([note('a.md', wiki('Nowhere'), embed('Nowhere too'))]);

    expect(graph.unresolved[0]).toEqual([
      { target: 'Nowhere', kind: 'wiki' },
      { target: 'Nowhere too', kind: 'embed' },
    ]);
  });

  it('Markdown links resolve to a note whose name looks like a file, and a missing one is not called broken', () => {
    const graph = buildLinkGraph([note('a.md', md('Node.js'), md('deploy.yaml')), note('Node.js.md')]);

    expect(graph.outgoing[0]).toEqual([1]);
    expect(graph.unresolved[0]).toEqual([]);
  });

  it('skip attachments, which are not notes, instead of calling them broken', () => {
    const graph = buildLinkGraph([note('a.md', embed('diagram.PNG'), wiki('Notes v1.2'))]);

    expect(graph.unresolved[0]).toEqual([{ target: 'Notes v1.2', kind: 'wiki' }]);
  });
});

describe('wikilink names that look like something else', () => {
  it('link to a note named with digits or a file extension', () => {
    const graph = buildLinkGraph([note('a.md', wiki('2024'), wiki('Node.js')), note('2024.md'), note('Node.js.md')]);

    expect(graph.outgoing[0]).toEqual([1, 2]);
  });

  it('are not broken when a number or a non-note file matches no note', () => {
    const graph = buildLinkGraph([note('a.md', wiki('1'), wiki('deploy.yaml'), embed('page.html'), wiki('Ghost'))]);

    expect(graph.unresolved[0]).toEqual([wiki('Ghost')]);
  });

  it('find a note whose name contains # before trying the name ahead of it', () => {
    const graph = buildLinkGraph([note('a.md', wiki('C# notes'), wiki('Garden#Tasks')), note('C# notes.md'), note('Garden.md')]);

    expect(graph.outgoing[0]).toEqual([1, 2]);
  });

  it('list a missing link with its whole text, so a name containing # or ^ stays readable', () => {
    const graph = buildLinkGraph([note('a.md', wiki('C# notes'), wiki('C^2'), wiki('C# notes'))]);

    expect(graph.unresolved[0]).toEqual([wiki('C# notes'), wiki('C^2')]);
  });
});

describe('Markdown links', () => {
  it('skip links to a parent or current folder', () => {
    const graph = buildLinkGraph([note('docs/a.md', md('..'), md('.'), md('../'), md('../up/..'))]);

    expect(graph.unresolved[0]).toEqual([]);
  });

  it('skip links to source and config files, which are not notes', () => {
    const graph = buildLinkGraph([note('docs/guide.md', md('../src/app.ts'), md('deploy.yaml'), md('page.html'), md('missing.md'))]);

    expect(graph.unresolved[0]).toEqual([{ target: 'missing.md', kind: 'md' }]);
  });

  it('skip a folder link that has no index note, and follow one that has', () => {
    const graph = buildLinkGraph([note('a.md', md('empty/'), md('guide/')), note('guide/index.md')]);

    expect(graph.outgoing[0]).toEqual([1]);
    expect(graph.unresolved[0]).toEqual([]);
  });

  it('keep a name that merely ends in a version number as a note link', () => {
    const graph = buildLinkGraph([note('a.md', md('release 1.2'))]);

    expect(graph.unresolved[0]).toEqual([{ target: 'release 1.2', kind: 'md' }]);
  });

  it('resolve relative to the linking note', () => {
    const graph = buildLinkGraph([
      note('docs/a.md', md('b.md'), md('../top.md'), md('./sub/c'), md('missing.md')),
      note('docs/b.md'),
      note('top.md'),
      note('docs/sub/c.md'),
    ]);

    expect(graph.outgoing[0]).toEqual([1, 2, 3]);
    expect(graph.unresolved[0]).toEqual([{ target: 'missing.md', kind: 'md' }]);
  });

  it('do not resolve a path that climbs above the folder root', () => {
    const graph = buildLinkGraph([note('a.md', md('../a.md')), note('b.md')]);

    expect(graph.unresolved[0]).toEqual([{ target: '../a.md', kind: 'md' }]);
  });

  it('resolve a site-style address to a folder index or a note under the content folder', () => {
    const graph = buildLinkGraph([
      note('content/posts/first.md', md('/posts/second/'), md('/about/')),
      note('content/posts/second.md'),
      note('content/about/_index.md'),
    ]);

    expect(graph.outgoing[0]).toEqual([1, 2]);
  });

  it('prefer a note at the exact root path over a deeper note with the same ending', () => {
    const graph = buildLinkGraph([note('docs/a.md', md('/guide')), note('archive/old/guide.md'), note('guide.md')]);

    expect(graph.outgoing[0]).toEqual([2]);
  });
});

describe('graph shape', () => {
  it('lists each target once and leaves out a note linking itself', () => {
    const graph = buildLinkGraph([note('a.md', wiki('b'), md('b.md'), wiki('a')), note('b.md')]);

    expect(graph.outgoing[0]).toEqual([1]);
    expect(graph.incoming[0]).toEqual([]);
  });

  it('keeps backlinks in ascending id order', () => {
    const graph = buildLinkGraph([note('a.md', wiki('t')), note('b.md', wiki('t')), note('t.md')]);

    expect(graph.incoming[2]).toEqual([0, 1]);
  });

  it('is empty for no notes', () => {
    expect(buildLinkGraph([])).toEqual({ outgoing: [], incoming: [], unresolved: [] });
  });

  it.each([
    ['Markdown link', md('./guide.mdx')],
    ['wikilink', wiki('guide.mdx')],
    ['wikilink to a heading', wiki('Guide.MDX#Setup')],
  ])('a %s that names .mdx opens that file, not the .md of the same name', (_, link) => {
    const graph = buildLinkGraph([note('guide.md'), note('guide.mdx'), note('z.md', link)]);

    expect(graph.outgoing[2]).toEqual([1]);
  });

  it('a link that names an extension no note has still finds the note of that name', () => {
    const graph = buildLinkGraph([note('guide.md'), note('z.md', md('./guide.mdx'))]);

    expect(graph.outgoing[1]).toEqual([0]);
  });

  it('links to and from .mdx notes resolve with or without the extension', () => {
    const graph = buildLinkGraph([
      note('a.md', md('guide.mdx'), md('setup'), wiki('other.mdx')),
      note('guide.mdx'),
      note('other.mdx'),
      note('setup/index.mdx'),
    ]);

    expect(graph.outgoing[0]).toEqual([1, 2, 3]);
    expect(graph.unresolved[0]).toEqual([]);
  });
});
