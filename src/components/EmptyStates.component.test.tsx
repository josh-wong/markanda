import { beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { createIdleScan, useAppStore } from '../appStore';
import { createMemoryCacheBackend } from '../caching/cacheBackend';
import { NoteCache } from '../caching/noteCache';
import { EMPTY_FILTER } from '../filtering/filterState';
import { asPickerHandle } from '../ingestion/fakeFolders';
import { createPickerSource } from '../ingestion/pickerSource';
import { createInProcessBatchParser } from '../parsing/workerPool';
import { Content } from './Content';
import { Hygiene } from './Hygiene';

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
