import { describe, expect, test } from 'vitest';
import { EMPTY_FILTER } from './filterState';
import { deleteSavedView, loadSavedViews, saveSavedView, SAVED_VIEWS_STORAGE_KEY } from './savedViews';

function createStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  };
}

const DRAFTS = { ...EMPTY_FILTER, tags: { mode: 'any' as const, values: ['draft'] } };
const SHORT = { ...EMPTY_FILTER, words: { max: 30 } };

describe('saved views', () => {
  test('a saved view is read back from storage under its folder name', () => {
    const storage = createStorage();
    saveSavedView(storage, 'Notes', { name: 'Drafts', filter: DRAFTS });

    expect(loadSavedViews(storage, 'Notes')).toEqual([{ name: 'Drafts', filter: DRAFTS }]);
  });

  test('another folder name sees none of them', () => {
    const storage = createStorage();
    saveSavedView(storage, 'Notes', { name: 'Drafts', filter: DRAFTS });

    expect(loadSavedViews(storage, 'Journal')).toEqual([]);
  });

  test('saving under an existing name replaces that view in place', () => {
    const storage = createStorage();
    saveSavedView(storage, 'Notes', { name: 'Drafts', filter: DRAFTS });
    saveSavedView(storage, 'Notes', { name: 'Short', filter: SHORT });

    const { views } = saveSavedView(storage, 'Notes', { name: 'Drafts', filter: SHORT });

    expect(views).toEqual([
      { name: 'Drafts', filter: SHORT },
      { name: 'Short', filter: SHORT },
    ]);
  });

  test('deleting leaves the folder\'s other views and other folders alone', () => {
    const storage = createStorage();
    saveSavedView(storage, 'Notes', { name: 'Drafts', filter: DRAFTS });
    saveSavedView(storage, 'Notes', { name: 'Short', filter: SHORT });
    saveSavedView(storage, 'Journal', { name: 'Drafts', filter: DRAFTS });

    deleteSavedView(storage, 'Notes', 'Drafts');

    expect(loadSavedViews(storage, 'Notes')).toEqual([{ name: 'Short', filter: SHORT }]);
    expect(loadSavedViews(storage, 'Journal')).toHaveLength(1);
  });

  test('deleting the last view removes the folder from the entry', () => {
    const storage = createStorage();
    saveSavedView(storage, 'Notes', { name: 'Drafts', filter: DRAFTS });

    deleteSavedView(storage, 'Notes', 'Drafts');

    expect(storage.getItem(SAVED_VIEWS_STORAGE_KEY)).toBe('{}');
  });

  test('a folder named like an object property still saves and loads', () => {
    const storage = createStorage();
    saveSavedView(storage, '__proto__', { name: 'Drafts', filter: DRAFTS });

    expect(loadSavedViews(storage, '__proto__')).toEqual([{ name: 'Drafts', filter: DRAFTS }]);
    expect(loadSavedViews(storage, 'constructor')).toEqual([]);
  });

  test('a damaged view is skipped and the others load', () => {
    const storage = createStorage({
      [SAVED_VIEWS_STORAGE_KEY]: JSON.stringify({ Notes: [{ name: 'Bad', filter: { folders: 3 } }, { name: 'Good', filter: SHORT }] }),
    });

    expect(loadSavedViews(storage, 'Notes')).toEqual([{ name: 'Good', filter: SHORT }]);
  });

  test.each([['not JSON', '{oops'], ['an array', '[]'], ['null', 'null']])('an entry that is %s reads as no views', (_description, stored) => {
    expect(loadSavedViews(createStorage({ [SAVED_VIEWS_STORAGE_KEY]: stored }), 'Notes')).toEqual([]);
  });

  test('blocked storage keeps the view for this visit and says it was not stored', () => {
    const blockedStorageSave = saveSavedView(undefined, 'Notes', { name: 'Drafts', filter: DRAFTS });

    expect(blockedStorageSave).toEqual({ views: [{ name: 'Drafts', filter: DRAFTS }], isStored: false });
  });

  test('a view kept for this visit only survives the next save', () => {
    const drafts = { name: 'Drafts', filter: DRAFTS };

    const saveWithDraftsKept = saveSavedView(undefined, 'Notes', { name: 'Short', filter: SHORT }, [drafts]);

    expect(saveWithDraftsKept.views).toEqual([drafts, { name: 'Short', filter: SHORT }]);
  });

  test('a view kept for this visit only survives deleting another view', () => {
    const drafts = { name: 'Drafts', filter: DRAFTS };
    const short = { name: 'Short', filter: SHORT };

    expect(deleteSavedView(undefined, 'Notes', 'Short', [drafts, short]).views).toEqual([drafts]);
  });

  test('a shown view that storage also holds is listed once', () => {
    const storage = createStorage();
    saveSavedView(storage, 'Notes', { name: 'Drafts', filter: DRAFTS });

    const saveWithDraftsShown = saveSavedView(storage, 'Notes', { name: 'Short', filter: SHORT }, [{ name: 'Drafts', filter: DRAFTS }]);

    expect(saveWithDraftsShown.views.map((view) => view.name)).toEqual(['Drafts', 'Short']);
  });

  test('full storage says the view was not stored', () => {
    const fullStorage = {
      getItem: () => null,
      setItem: () => {
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      },
    };

    expect(saveSavedView(fullStorage, 'Notes', { name: 'Drafts', filter: DRAFTS }).isStored).toBe(false);
  });
});
