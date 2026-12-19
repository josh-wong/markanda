import { beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { createIdleScan, useAppStore } from '../appStore';
import { createMemoryCacheBackend } from '../caching/cacheBackend';
import { NoteCache } from '../caching/noteCache';
import { EMPTY_FILTER } from '../filtering/filterState';
import { asPickerHandle } from '../ingestion/fakeFolders';
import { createPickerSource } from '../ingestion/pickerSource';
import { createInProcessBatchParser } from '../parsing/workerPool';
import { AddFilterDialog } from './AddFilterDialog';
import { ViewPanel } from './ViewPanel';

const TAGGED_TREE = {
  'Plans.md': '---\ntags: [project]\n---\nPlans for the launch. The launch date moves, so check the launch date before the launch date.',
  'Ideas.md': 'Ideas for later',
};

const FAILED_MESSAGE = /The phrase filter could not be applied/;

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

test('a view waiting for the phrase filter says so instead of showing no notes', async () => {
  useAppStore.getState().setFilter({ ...EMPTY_FILTER, phrases: ['launch date'] }, 'chart');
  useAppStore.setState((state) => ({ scan: { ...state.scan, phrases: { status: 'building', filesParsed: 0, filesTotal: 2 } } }));
  const screen = await render(<ViewPanel tab="Words" />);

  await expect.element(screen.getByText(/Reading notes for the phrase filter/)).toBeVisible();
  await expect.element(screen.getByText('No notes match the filter.')).not.toBeInTheDocument();
});

test('a view whose phrase filter failed says so, and shows the matching notes once the phrases are built', async () => {
  failPhraseBuildForFilter();
  const screen = await render(<ViewPanel tab="Words" />);
  await expect.element(screen.getByText(FAILED_MESSAGE)).toBeVisible();
  await expect.element(screen.getByText('No notes match the filter.')).not.toBeInTheDocument();

  useAppStore.setState({ createBatchParser: createInProcessBatchParser });
  useAppStore.getState().retryPhraseBuild();

  await expect.element(screen.getByText(/Across the 1 notes in the current filter/)).toBeVisible();
  await expect.element(screen.getByText(FAILED_MESSAGE)).not.toBeInTheDocument();
});

test('the add filter dialog lists no folder choices while the phrase filter failed, but keeps the date range', async () => {
  failPhraseBuildForFilter();
  const screen = await render(<AddFilterDialog />);
  await screen.getByRole('button', { name: '+ Add filter' }).click();

  await expect.element(screen.getByText(FAILED_MESSAGE)).toBeVisible();
  await expect.element(screen.getByRole('combobox', { name: 'Search folders' })).not.toBeInTheDocument();

  await screen.getByRole('combobox', { name: 'Filter by' }).selectOptions('Date range');

  await expect.element(screen.getByText(FAILED_MESSAGE)).not.toBeInTheDocument();
  await expect.element(screen.getByRole('button', { name: 'Apply' })).toBeVisible();
});
