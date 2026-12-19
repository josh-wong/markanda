import { beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { createIdleScan, useAppStore } from '../appStore';
import { createMemoryCacheBackend } from '../caching/cacheBackend';
import { NoteCache } from '../caching/noteCache';
import { EMPTY_FILTER } from '../filtering/filterState';
import { asPickerHandle } from '../ingestion/fakeFolders';
import { createPickerSource } from '../ingestion/pickerSource';
import { createInProcessBatchParser } from '../parsing/workerPool';
import { FilterBar } from './FilterBar';

const TAGGED_TREE = {
  'Plans.md': '---\ntags: [project]\n---\nPlans for the launch',
  'Ideas.md': 'Ideas for later',
};

beforeEach(async () => {
  useAppStore.setState({
    filter: EMPTY_FILTER,
    openedFolder: null,
    scan: createIdleScan(),
    createBatchParser: createInProcessBatchParser,
    noteCache: new NoteCache(createMemoryCacheBackend()),
  });
  await useAppStore.getState().openSource(createPickerSource(asPickerHandle('Vault', TAGGED_TREE)));
  await vi.waitFor(() => expect(useAppStore.getState().scan.status).toBe('done'));
});

test('removing a chip clears its filter and counts every note again', async () => {
  useAppStore.getState().setFilter({ ...EMPTY_FILTER, tags: { mode: 'any', values: ['project'] } }, 'bar');
  const screen = await render(<FilterBar />);
  await expect.element(screen.getByText(/notes match/)).toHaveTextContent('1 of 2 notes match');

  await screen.getByRole('button', { name: 'Remove filter: Tag: project' }).click();

  await expect.element(screen.getByText(/notes match/)).toHaveTextContent('2 of 2 notes match');
  expect(useAppStore.getState().filter.tags.values).toEqual([]);
});

test('typing in the search counts only the notes that use the word', async () => {
  const screen = await render(<FilterBar />);

  await screen.getByRole('searchbox', { name: 'Search words in notes' }).fill('launch');

  await expect.element(screen.getByText(/notes match/)).toHaveTextContent('1 of 2 notes match');
});
