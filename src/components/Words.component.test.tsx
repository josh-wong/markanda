import { beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { createIdleScan, useAppStore } from '../appStore';
import { createMemoryCacheBackend } from '../caching/cacheBackend';
import { NoteCache } from '../caching/noteCache';
import { EMPTY_FILTER } from '../filtering/filterState';
import { asPickerHandle } from '../ingestion/fakeFolders';
import { createPickerSource } from '../ingestion/pickerSource';
import { createInProcessBatchParser } from '../parsing/workerPool';
import { Words } from './Words';

const TAGGED_TREE = {
  'Plans.md': '---\ntags: [project]\n---\nPlans for the launch. The launch date moves, so check the launch date before the launch date.',
  'Ideas.md': 'Ideas for later',
};

beforeEach(async () => {
  useAppStore.setState({
    filter: EMPTY_FILTER,
    openedFolder: null,
    showPhrases: false,
    scan: createIdleScan(),
    createBatchParser: createInProcessBatchParser,
    noteCache: new NoteCache(createMemoryCacheBackend()),
  });
  await useAppStore.getState().openSource(createPickerSource(asPickerHandle('Vault', TAGGED_TREE)));
  await vi.waitFor(() => expect(useAppStore.getState().scan.status).toBe('done'));
});

function failPhraseBuildForFilter() {
  useAppStore.setState({
    createBatchParser: () => {
      throw new Error('Could not start a worker');
    },
  });
  useAppStore.getState().setFilter({ ...EMPTY_FILTER, phrases: ['launch date'] }, 'chart');
}

test('the Words view Try again builds the phrases without switching on the phrase list', async () => {
  failPhraseBuildForFilter();
  const screen = await render(<Words />);
  await expect.element(screen.getByRole('alert')).toBeVisible();

  useAppStore.setState({ createBatchParser: createInProcessBatchParser });
  await screen.getByRole('button', { name: 'Try again' }).click();

  await vi.waitFor(() => expect(useAppStore.getState().scan.phrases.status).toBe('ready'));
  expect(useAppStore.getState().showPhrases).toBe(false);
  await expect.element(screen.getByRole('checkbox', { name: 'Show 2 and 3 word phrases' })).not.toBeChecked();
});
