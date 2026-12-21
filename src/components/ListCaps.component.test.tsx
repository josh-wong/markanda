import { beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { createIdleScan, useAppStore } from '../appStore';
import { createMemoryCacheBackend } from '../caching/cacheBackend';
import { NoteCache } from '../caching/noteCache';
import { EMPTY_FILTER } from '../filtering/filterState';
import { asPickerHandle } from '../ingestion/fakeFolders';
import { createPickerSource } from '../ingestion/pickerSource';
import { createInProcessBatchParser } from '../parsing/workerPool';
import { Links } from './Links';
import { Overview } from './Overview';
import { Tags } from './Tags';

const FOLDER_COUNT = 12;
const TAG_COUNT = 22;

function numberedNames(count: number): string[] {
  return Array.from({ length: count }, (_, position) => String(position + 1).padStart(2, '0'));
}

/** One note per top-level folder, and one note per tag, so every list is as long as its count. */
function folderAndTagTree(): Record<string, string> {
  const tree: Record<string, string> = {};
  for (const name of numberedNames(FOLDER_COUNT)) {
    tree[`folder${name}/Note.md`] = 'A note in a folder';
  }
  for (const name of numberedNames(TAG_COUNT)) {
    tree[`Tagged${name}.md`] = `---\ntags: [tag${name}]\n---\nA tagged note`;
  }
  return tree;
}

async function openTree(tree: Record<string, string>) {
  useAppStore.setState({
    filter: EMPTY_FILTER,
    openedFolder: null,
    scan: createIdleScan(),
    createBatchParser: createInProcessBatchParser,
    noteCache: new NoteCache(createMemoryCacheBackend()),
  });
  await useAppStore.getState().openSource(createPickerSource(asPickerHandle('Vault', tree)));
  await vi.waitFor(() => expect(useAppStore.getState().scan.status).toBe('done'));
}

beforeEach(async () => {
  await openTree(folderAndTagTree());
});

test('the Overview folder tree lists 10 folders and keeps the rest behind a Show control', async () => {
  const screen = await render(<Overview />);
  const lastFolder = screen.getByRole('button', { name: 'Add folder folder12 to the filter' });

  await expect.element(screen.getByRole('button', { name: 'Add folder folder10 to the filter' }).last()).toBeVisible();
  await expect.element(lastFolder).not.toBeInTheDocument();

  await screen.getByText('Show the other 2 top-level folders').click();

  await expect.element(lastFolder.last()).toBeVisible();
});

test('the Overview folder tree shows the largest folders first, not the first by name', async () => {
  const tree = folderAndTagTree();
  tree['folder12/Second.md'] = 'A second note in the last folder';
  tree['folder12/Third.md'] = 'A third note in the last folder';
  await openTree(tree);
  const screen = await render(<Overview />);

  const folderTreePanel = screen.getByRole('heading', { name: 'Folder tree' }).element().parentElement!;

  expect(folderTreePanel.querySelector('button')?.getAttribute('aria-label')).toBe('Add folder folder12 to the filter');
});

test('the Tags tab keeps tags past the top 20 behind a Show control', async () => {
  const screen = await render(<Tags />);
  const lastTag = screen.getByRole('region', { name: 'Most used tags' }).getByRole('button', { name: 'Add tag tag22 to the filter' });

  await expect.element(lastTag).not.toBeInTheDocument();

  await screen.getByText('Show the other 2 tags').click();

  await expect.element(lastTag).toBeVisible();
});

test('a Links jump button focuses its list heading and leaves the URL hash for the filter', async () => {
  const hashBefore = window.location.hash;
  const screen = await render(<Links />);

  // The fixture has no links, so every note is an orphan.
  await screen.getByRole('button', { name: `Orphans (${FOLDER_COUNT + TAG_COUNT})` }).click();

  await expect.element(screen.getByRole('heading', { name: 'Orphans' })).toHaveFocus();
  expect(window.location.hash).toBe(hashBefore);
});
