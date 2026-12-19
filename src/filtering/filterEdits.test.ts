import { describe, expect, test } from 'vitest';
import {
  addFolder,
  addFrontmatterPresence,
  addFrontmatterValue,
  addPhrase,
  addTag,
  addTagPair,
  addTextWord,
  withDateRange,
  withWordRange,
} from './filterEdits';
import { EMPTY_FILTER } from './filterState';

test('addFolder ignores a folder already in the filter', () => {
  const once = addFolder(EMPTY_FILTER, 'Daily');

  expect(addFolder(once, 'Daily').folders).toEqual(['Daily']);
});

describe('addTag', () => {
  test('ignores a tag already in the filter, whatever its letter case', () => {
    const once = addTag(EMPTY_FILTER, 'Project', 'any');

    expect(addTag(once, 'project', 'any').tags.values).toEqual(['Project']);
  });

  test('takes the mode of the latest choice', () => {
    expect(addTag(addTag(EMPTY_FILTER, 'a', 'any'), 'b', 'all').tags).toEqual({ mode: 'all', values: ['a', 'b'] });
  });
});

describe('addFrontmatterValue', () => {
  test('adds an equality condition for a key with none', () => {
    expect(addFrontmatterValue(EMPTY_FILTER, 'status', 'draft').fm).toEqual([{ key: 'status', op: 'eq', value: 'draft' }]);
  });

  test('turns a second value of the same key into an either-or condition', () => {
    const filter = addFrontmatterValue(addFrontmatterValue(EMPTY_FILTER, 'status', 'draft'), 'status', 'done');

    expect(filter.fm).toEqual([{ key: 'status', op: 'in', value: ['draft', 'done'] }]);
  });

  test('ignores a value already chosen, telling the string "1" from the number 1', () => {
    const filter = addFrontmatterValue(EMPTY_FILTER, 'rank', 1);

    expect(addFrontmatterValue(filter, 'rank', 1)).toBe(filter);
    expect(addFrontmatterValue(filter, 'rank', '1').fm).toEqual([{ key: 'rank', op: 'in', value: [1, '1'] }]);
  });

  test('keeps conditions on other keys apart', () => {
    const filter = addFrontmatterValue(addFrontmatterValue(EMPTY_FILTER, 'a', 'x'), 'b', 'y');

    expect(filter.fm).toHaveLength(2);
  });
});

test('addFrontmatterPresence adds a presence condition once', () => {
  const once = addFrontmatterPresence(EMPTY_FILTER, 'status', 'missing');

  expect(addFrontmatterPresence(once, 'status', 'missing').fm).toEqual([{ key: 'status', op: 'missing' }]);
});

test('addFrontmatterPresence returns the same filter when the condition is already there', () => {
  const once = addFrontmatterPresence(EMPTY_FILTER, 'status', 'missing');

  expect(addFrontmatterPresence(once, 'status', 'missing')).toBe(once);
});

test('addFrontmatterPresence replaces the opposite presence condition on the same key', () => {
  const missing = addFrontmatterPresence(EMPTY_FILTER, 'status', 'missing');

  expect(addFrontmatterPresence(missing, 'status', 'exists').fm).toEqual([{ key: 'status', op: 'exists' }]);
});

describe('addTextWord', () => {
  test('adds a word repeated inside a phrase once', () => {
    expect(addTextWord(EMPTY_FILTER, 'data Data lake').text).toBe('data lake');
  });

  test('sets the text of a filter with none', () => {
    expect(addTextWord(EMPTY_FILTER, 'onboarding').text).toBe('onboarding');
  });

  test('appends to the words already searched, so a note needs both', () => {
    expect(addTextWord({ ...EMPTY_FILTER, text: ' plan ' }, 'budget').text).toBe('plan budget');
  });

  test('returns the same filter when the text already has the word, whatever its letter case', () => {
    const filter = { ...EMPTY_FILTER, text: 'Budget plan' };

    expect(addTextWord(filter, 'budget')).toBe(filter);
  });

  test('adds each word of a phrase as its own word', () => {
    expect(addTextWord({ ...EMPTY_FILTER, text: 'plan' }, 'graph database').text).toBe('plan graph database');
  });

  test('adds only the words of a phrase that the text lacks', () => {
    expect(addTextWord({ ...EMPTY_FILTER, text: 'Graph' }, 'graph database').text).toBe('Graph database');
  });

  test('returns the same filter when the text already has every word of the phrase', () => {
    const filter = { ...EMPTY_FILTER, text: 'graph database' };

    expect(addTextWord(filter, 'graph database')).toBe(filter);
  });

  test('returns the same filter for a blank addition', () => {
    expect(addTextWord(EMPTY_FILTER, '  ')).toBe(EMPTY_FILTER);
  });
});

describe('withDateRange', () => {
  test('leaves a blank bound open', () => {
    expect(withDateRange(EMPTY_FILTER, 'modified', '2025-01-01', '').date).toEqual({ field: 'modified', from: '2025-01-01' });
  });

  test('swaps bounds given in the wrong order', () => {
    expect(withDateRange(EMPTY_FILTER, 'modified', '2025-12-31', '2025-01-01').date).toEqual({
      field: 'modified',
      from: '2025-01-01',
      to: '2025-12-31',
    });
  });

  test('removes the date filter when both bounds are blank', () => {
    const filter = withDateRange(EMPTY_FILTER, 'created', '2025-01-01', '2025-02-01');

    expect(withDateRange(filter, 'created', '', '').date).toBeUndefined();
  });
});

describe('withWordRange', () => {
  test('parses both bounds', () => {
    expect(withWordRange(EMPTY_FILTER, '10', '200').words).toEqual({ min: 10, max: 200 });
  });

  test('treats blank and non-numeric bounds as open', () => {
    expect(withWordRange(EMPTY_FILTER, '', 'abc').words).toBeUndefined();
    expect(withWordRange(EMPTY_FILTER, '5', '').words).toEqual({ min: 5 });
  });

  test('swaps bounds given in the wrong order', () => {
    expect(withWordRange(EMPTY_FILTER, '200', '10').words).toEqual({ min: 10, max: 200 });
  });

  test('treats negative and fractional bounds as open', () => {
    expect(withWordRange(EMPTY_FILTER, '-5', '2.5').words).toBeUndefined();
  });

  test('keeps a bound of zero', () => {
    expect(withWordRange(EMPTY_FILTER, '0', '').words).toEqual({ min: 0 });
  });
});

describe('addTagPair', () => {
  test('requires both tags when the filter has no tags yet', () => {
    expect(addTagPair(EMPTY_FILTER, 'x', 'y').tags).toEqual({ mode: 'all', values: ['x', 'y'] });
  });

  test('requires both tags when the filter has one tag in the default "any of" mode', () => {
    const filter = addTag(EMPTY_FILTER, 'a', 'any');

    expect(addTagPair(filter, 'x', 'y').tags).toEqual({ mode: 'all', values: ['a', 'x', 'y'] });
  });

  test('keeps the "any of" mode of a filter that already has two tags', () => {
    const filter = addTag(addTag(EMPTY_FILTER, 'a', 'any'), 'b', 'any');

    expect(addTagPair(filter, 'x', 'y').tags).toEqual({ mode: 'any', values: ['a', 'b', 'x', 'y'] });
  });
});

describe('addPhrase', () => {
  test('adds the phrase to a filter with none', () => {
    expect(addPhrase(EMPTY_FILTER, 'graph database').phrases).toEqual(['graph database']);
  });

  test('keeps the phrases already chosen, so a note needs every one', () => {
    const filter = addPhrase(EMPTY_FILTER, 'graph database');

    expect(addPhrase(filter, 'open question').phrases).toEqual(['graph database', 'open question']);
  });

  test('returns the same filter when it has the phrase, whatever its letter case or spacing', () => {
    const filter = addPhrase(EMPTY_FILTER, 'graph database');

    expect(addPhrase(filter, ' Graph   Database ')).toBe(filter);
  });

  test('returns the same filter for a blank phrase', () => {
    expect(addPhrase(EMPTY_FILTER, '  ')).toBe(EMPTY_FILTER);
  });

  test('leaves the text search alone', () => {
    const filter = { ...EMPTY_FILTER, text: 'graph' };

    expect(addPhrase(filter, 'graph database').text).toBe('graph');
  });
});
