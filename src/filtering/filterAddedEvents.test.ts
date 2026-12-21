import { describe, expect, test } from 'vitest';
import { filterAddedEvents } from './filterAddedEvents';
import { addFolder, addFrontmatterValue, addPhrase, addTag, removeFrontmatterValue, withDateRange, withWordRange } from './filterEdits';
import { EMPTY_FILTER, type FilterState } from './filterState';

const ONE_FOLDER: FilterState = addFolder(EMPTY_FILTER, 'Daily');

describe('filterAddedEvents', () => {
  test.each([
    ['folder', addFolder(EMPTY_FILTER, 'Projects')],
    ['tag', addTag(EMPTY_FILTER, 'reading', 'any')],
    ['frontmatter', addFrontmatterValue(EMPTY_FILTER, 'status', 'draft')],
    ['date', withDateRange(EMPTY_FILTER, 'modified', '2026-01-01', '')],
    ['length', withWordRange(EMPTY_FILTER, '100', '')],
    ['text', { ...EMPTY_FILTER, text: 'garden' }],
    ['hygiene', { ...EMPTY_FILTER, hygiene: 'stub' as const }],
    ['phrase', addPhrase(EMPTY_FILTER, 'graph database')],
  ])('adding a %s filter reports one event of that type', (type, after) => {
    expect(filterAddedEvents(EMPTY_FILTER, after, 'bar')).toEqual([{ name: 'filter_added', type, source: 'bar', active: '1' }]);
  });

  test('reports the source it is given', () => {
    expect(filterAddedEvents(EMPTY_FILTER, ONE_FOLDER, 'chart')[0]?.source).toBe('chart');
  });

  test('counts the filters applied after the change, the text search included', () => {
    const before = { ...addTag(ONE_FOLDER, 'a', 'any'), text: 'garden' };

    const [event] = filterAddedEvents(before, addTag(before, 'b', 'any'), 'bar');

    expect(event).toMatchObject({ type: 'tag', active: '4' });
  });

  test('reports nothing when one of two either-or frontmatter values is taken out', () => {
    const before = addFrontmatterValue(addFrontmatterValue(EMPTY_FILTER, 'status', 'draft'), 'status', 'done');

    expect(filterAddedEvents(before, removeFrontmatterValue(before, 'status', 'done'), 'chart')).toEqual([]);
  });

  test('reports nothing when an either-or value is taken out of a key that contains a colon', () => {
    const before = addFrontmatterValue(addFrontmatterValue(EMPTY_FILTER, 'a:b', 'x'), 'a:b', 'y');

    expect(filterAddedEvents(before, removeFrontmatterValue(before, 'a:b', 'y'), 'chart')).toEqual([]);
  });

  test('reports a frontmatter event when a second value joins the first', () => {
    const before = addFrontmatterValue(EMPTY_FILTER, 'status', 'draft');

    expect(filterAddedEvents(before, addFrontmatterValue(before, 'status', 'done'), 'chart')).toMatchObject([{ type: 'frontmatter' }]);
  });

  test('reports nothing when a filter is removed', () => {
    expect(filterAddedEvents(ONE_FOLDER, EMPTY_FILTER, 'bar')).toEqual([]);
  });

  test('reports nothing when a date range is replaced by another', () => {
    const before = withDateRange(EMPTY_FILTER, 'modified', '2026-01-01', '');

    expect(filterAddedEvents(before, withDateRange(before, 'modified', '2025-01-01', ''), 'bar')).toEqual([]);
  });

  test('reports text once, when the search goes from blank to filled, not on each keystroke', () => {
    const typed = ['g', 'ga', 'gar'].map((text) => ({ ...EMPTY_FILTER, text }));

    const events = [filterAddedEvents(EMPTY_FILTER, typed[0]!, 'bar'), filterAddedEvents(typed[0]!, typed[1]!, 'bar'), filterAddedEvents(typed[1]!, typed[2]!, 'bar')];

    expect(events.map((batch) => batch.length)).toEqual([1, 0, 0]);
  });

  test('reports nothing for search text that is only spaces', () => {
    expect(filterAddedEvents(EMPTY_FILTER, { ...EMPTY_FILTER, text: '   ' }, 'bar')).toEqual([]);
  });

  test('never carries the folder, tag, value or text that was added', () => {
    const after = { ...addFrontmatterValue(addTag(ONE_FOLDER, 'zqmarktag', 'any'), 'zqmarkkey', 'zqmarkvalue'), text: 'zqmarktext' };

    expect(JSON.stringify(filterAddedEvents(EMPTY_FILTER, after, 'bar'))).not.toMatch(/zqmark|Daily/);
  });
});
