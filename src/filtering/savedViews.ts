import type { SettingsStorage } from '../ingestion/browserStorage';
import type { FilterState } from './filterState';
import { readFilterState } from './filterStateJson';

export interface SavedView {
  name: string;
  filter: FilterState;
}

export const SAVED_VIEWS_STORAGE_KEY = 'markanda.savedViews';

/** What the store needs from storage: saved views are kept per folder name in one entry. */
export type SavedViewStorage = SettingsStorage;

/**
 * The views saved under the folder name, in the order they were saved. Empty when there
 * are none, storage is blocked, or the entry is damaged. A damaged view is skipped and
 * the rest still load.
 */
export function loadSavedViews(storage: SavedViewStorage | undefined, folderName: string): SavedView[] {
  const viewsByFolder = readAllViews(storage);
  return Object.hasOwn(viewsByFolder, folderName) ? readViews(viewsByFolder[folderName]) : [];
}

/**
 * The views in storage, then any shown views that storage does not hold. Those are views saved
 * while storage was blocked or full, which would be lost if the list came from storage alone.
 */
function storedViewsAndShownViews(
  storage: SavedViewStorage | undefined,
  folderName: string,
  shownViews: SavedView[],
): SavedView[] {
  const stored = loadSavedViews(storage, folderName);
  const unstored = shownViews.filter((shown) => !stored.some((saved) => saved.name === shown.name));
  return [...stored, ...unstored];
}

/**
 * Saves the filter under the name, replacing a view of that name in the same folder. Returns
 * the folder's views, and whether they were stored: storage can be blocked or full, and the
 * views then last for this visit only. Pass the views on screen as `shownViews` so those
 * kept for this visit only survive the save.
 */
export function saveSavedView(
  storage: SavedViewStorage | undefined,
  folderName: string,
  view: SavedView,
  shownViews: SavedView[] = [],
): { views: SavedView[]; isStored: boolean } {
  const existing = storedViewsAndShownViews(storage, folderName, shownViews);
  const isReplacement = existing.some((saved) => saved.name === view.name);
  const views = isReplacement ? existing.map((saved) => (saved.name === view.name ? view : saved)) : [...existing, view];
  return { views, isStored: writeFolderViews(storage, folderName, views) };
}

/** Removes the view of that name. Does nothing for a name that is not saved. `shownViews` is as for `saveSavedView`. */
export function deleteSavedView(
  storage: SavedViewStorage | undefined,
  folderName: string,
  name: string,
  shownViews: SavedView[] = [],
): { views: SavedView[]; isStored: boolean } {
  const views = storedViewsAndShownViews(storage, folderName, shownViews).filter((saved) => saved.name !== name);
  return { views, isStored: writeFolderViews(storage, folderName, views) };
}

function readAllViews(storage: SavedViewStorage | undefined): Record<string, unknown> {
  try {
    const stored = storage?.getItem(SAVED_VIEWS_STORAGE_KEY);
    const parsed: unknown = stored ? JSON.parse(stored) : null;
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function readViews(value: unknown): SavedView[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const views: SavedView[] = [];
  for (const entry of value as unknown[]) {
    const record = typeof entry === 'object' && entry !== null ? (entry as Record<string, unknown>) : {};
    const filter = readFilterState(record.filter);
    if (typeof record.name === 'string' && filter) {
      views.push({ name: record.name, filter });
    }
  }
  return views;
}

/** False when storage is missing, blocked or full. An emptied folder is removed, so the entry does not collect empty lists. */
function writeFolderViews(storage: SavedViewStorage | undefined, folderName: string, views: SavedView[]): boolean {
  const entries = Object.entries(readAllViews(storage)).filter(([name]) => name !== folderName);
  if (views.length > 0) {
    entries.push([folderName, views]);
  }
  try {
    storage?.setItem(SAVED_VIEWS_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
    return storage !== undefined;
  } catch {
    return false;
  }
}
