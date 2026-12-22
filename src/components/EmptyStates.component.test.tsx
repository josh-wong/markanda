import { beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { createIdleScan, useAppStore } from '../appStore';
import { createMemoryCacheBackend } from '../caching/cacheBackend';
import { NoteCache } from '../caching/noteCache';
import { EMPTY_FILTER } from '../filtering/filterState';
import { asPickerHandle } from '../ingestion/fakeFolders';
import { createPickerSource } from '../ingestion/pickerSource';
import { createInProcessBatchParser } from '../parsing/workerPool';
import { Content } from './Content';
import { Hygiene } from './Hygiene';
import { Overview } from './Overview';
import { Time } from './Time';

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

const LONG_BODY = 'word '.repeat(300);

beforeEach(async () => {
  // Long notes and no stubs: only Bare.md has a problem, a missing frontmatter block.
  await openTree({
    'Bare.md': LONG_BODY,
    'Framed.md': `---\ntitle: Framed\n---\n${LONG_BODY}`,
  });
});

test('Hygiene shows a panel only for a problem that has notes and lists the clean ones in one line', async () => {
  const screen = await render(<Hygiene />);

  await expect.element(screen.getByRole('heading', { name: /Notes without frontmatter \(1\)/ })).toBeVisible();
  await expect.element(screen.getByRole('heading', { name: /Empty or stub notes/ })).not.toBeInTheDocument();
  await expect.element(screen.getByText(/No matching note has these problems:.*Empty or stub notes/)).toBeVisible();
});

test('Content leaves out the image, table and heading rows that are zero', async () => {
  const screen = await render(<Content />);

  await expect.element(screen.getByRole('rowheader', { name: 'Images' })).not.toBeInTheDocument();
  await expect.element(screen.getByRole('rowheader', { name: 'Tables' })).not.toBeInTheDocument();
  await expect.element(screen.getByText('No matching note has an image, a table or a heading.')).toBeVisible();
});

test('Content puts the empty code language message in a panel with a heading', async () => {
  const screen = await render(<Content />);

  await expect.element(screen.getByRole('heading', { name: 'Code blocks by language' })).toBeVisible();
  await expect.element(screen.getByText('No matching note has a code block with a language.')).toBeVisible();
});

test('Hygiene says no note has any of the problems when every group is clean', async () => {
  await openTree({ 'Framed.md': `---\ntitle: Framed\n---\n${LONG_BODY}` });
  const screen = await render(<Hygiene />);

  await expect.element(screen.getByText(/No matching note has any of these problems:/)).toBeVisible();
});

test('Content keeps the image row and leaves out the table row when a note has only an image', async () => {
  await openTree({ 'Pictured.md': `---\ntitle: Pictured\n---\n![alt](a.png)\n${LONG_BODY}` });
  const screen = await render(<Content />);

  await expect.element(screen.getByRole('rowheader', { name: 'Images' })).toBeVisible();
  await expect.element(screen.getByRole('rowheader', { name: 'Tables' })).not.toBeInTheDocument();
});

test('Time keeps the last modified chart and its clear button while a modified date filter holds one month', async () => {
  useAppStore.setState({ filter: { ...EMPTY_FILTER, date: { field: 'modified', from: '2000-01-01', to: '2100-12-31' } } });
  const screen = await render(<Time />);

  await expect.element(screen.getByRole('button', { name: 'Clear modified date filter' })).toBeVisible();
});

test('Overview draws no folder chart or table toggle when every note sits in the root', async () => {
  const screen = await render(<Overview />);

  const chart = screen.getByRole('figure', { name: 'Notes per top-level folder' });
  await expect.element(chart.getByText('No matching note sits in a folder. Notes in the root are not counted.')).toBeVisible();
  await expect.element(screen.getByRole('group', { name: 'Notes per top-level folder' })).not.toBeInTheDocument();
  await expect.element(screen.getByText('Show data table')).not.toBeInTheDocument();
});

test('Overview draws no folder chart when the filter matches no notes', async () => {
  await openTree({ 'folder/Note.md': LONG_BODY });
  useAppStore.setState({ filter: { ...EMPTY_FILTER, date: { field: 'modified', from: '1900-01-01', to: '1900-12-31' } } });
  const screen = await render(<Overview />);

  const chart = screen.getByRole('figure', { name: 'Notes per top-level folder' });
  await expect.element(chart.getByText('No notes match the filter.')).toBeVisible();
  await expect.element(screen.getByText('Show data table')).not.toBeInTheDocument();
});

const MATCHES_NOTHING = { field: 'modified', from: '1900-01-01', to: '1900-12-31' } as const;

test('Overview keeps the folder clear button when a held folder filter matches no notes', async () => {
  await openTree({ 'folder/Note.md': LONG_BODY });
  useAppStore.setState({ filter: { ...EMPTY_FILTER, folders: ['folder'], date: MATCHES_NOTHING } });
  const screen = await render(<Overview />);

  await screen.getByRole('button', { name: 'Clear folder filter' }).click();

  await expect.element(screen.getByRole('button', { name: 'Clear folder filter' })).not.toBeInTheDocument();
  expect(useAppStore.getState().filter.folders).toEqual([]);
});

test('Overview keeps the folder data table open and redraws the chart after a filter that matches no notes', async () => {
  await openTree({ 'folder/Note.md': LONG_BODY });
  const screen = await render(<Overview />);
  await screen.getByText('Show data table').click();

  useAppStore.setState({ filter: { ...EMPTY_FILTER, date: MATCHES_NOTHING } });
  await expect.element(screen.getByText('Show chart')).not.toBeInTheDocument();
  useAppStore.setState({ filter: EMPTY_FILTER });
  await screen.getByText('Show chart').click();

  await expect.element(screen.getByRole('figure', { name: 'Notes per top-level folder' }).getByRole('button', { name: 'Add folder folder to the filter' })).toBeVisible();
});

test('Overview focuses a folder bar after the clear button redraws a chart that mounted empty', async () => {
  await openTree({ 'a/Note.md': LONG_BODY, 'b/Tagged.md': `---\ntags: [only-b]\n---\n${LONG_BODY}` });
  useAppStore.setState({ filter: { ...EMPTY_FILTER, folders: ['a'], tags: { mode: 'any', values: ['only-b'] } } });
  const screen = await render(<Overview />);

  await screen.getByRole('button', { name: 'Clear folder filter' }).click();

  const chart = screen.getByRole('figure', { name: 'Notes per top-level folder' });
  await expect.element(chart.getByRole('button', { name: 'Add folder b to the filter' })).toHaveFocus();
});

test('Overview focuses the empty message when choosing the last bar empties the folder chart', async () => {
  await openTree({ 'a/Tagged.md': `---\ntags: [only-a]\n---\n${LONG_BODY}`, 'c/Note.md': LONG_BODY });
  useAppStore.setState({ filter: { ...EMPTY_FILTER, folders: ['a', 'c'], tags: { mode: 'any', values: ['only-a'] } } });
  const screen = await render(<Overview />);
  const chart = screen.getByRole('figure', { name: 'Notes per top-level folder' });
  const bar = chart.getByRole('button', { name: 'Add folder a to the filter' });
  await expect.element(bar).toBeVisible();

  (bar.element() as SVGElement).focus();
  await userEvent.keyboard('{Enter}');

  await expect.element(chart.getByText('No notes match the filter.')).toHaveFocus();
});
