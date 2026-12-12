import { beforeEach, expect, test } from 'vitest';
import { useAppStore } from './appStore';
import { asPickerHandle, SAMPLE_TREE } from './ingestion/fakeFolders';
import { createPickerSource } from './ingestion/pickerSource';
import { DEFAULT_SCAN_SETTINGS } from './ingestion/scanSettings';

beforeEach(() => {
  useAppStore.setState({
    activeTab: 'Overview',
    scanSettings: DEFAULT_SCAN_SETTINGS,
    openedFolder: null,
    openFolderError: null,
  });
});

test('starts on the Overview tab', () => {
  expect(useAppStore.getState().activeTab).toBe('Overview');
});

test('selectTab switches the active tab', () => {
  useAppStore.getState().selectTab('Frontmatter');

  expect(useAppStore.getState().activeTab).toBe('Frontmatter');
});

test('openSource keeps only the files the ignore rules allow', async () => {
  await useAppStore.getState().openSource(createPickerSource(asPickerHandle('Vault', SAMPLE_TREE)));

  expect(useAppStore.getState().openedFolder?.files).toHaveLength(3);
});

test('openSource reports an error and stays closed when listing fails', async () => {
  const unreadableSource = {
    rootName: 'Vault',
    kind: 'picker' as const,
    list: () => {
      throw new Error('permission denied');
    },
    probe: () => Promise.resolve([]),
  };

  await useAppStore.getState().openSource(unreadableSource);

  expect(useAppStore.getState().openedFolder).toBeNull();
  expect(useAppStore.getState().openFolderError).toBe('Could not read that folder: permission denied');
});

test('updateScanSettings lists the open folder again under the new rules', async () => {
  await useAppStore.getState().openSource(createPickerSource(asPickerHandle('Vault', SAMPLE_TREE)));

  await useAppStore.getState().updateScanSettings({ ...DEFAULT_SCAN_SETTINGS, ignoredFolders: ['Daily'] });

  expect(useAppStore.getState().openedFolder?.files.map((file) => file.path)).toEqual(['Welcome.md']);
});

test('openSource ignores a listing that finishes after a newer one started', async () => {
  let releaseSlowListing = () => {};
  const slowSource = {
    rootName: 'Slow',
    kind: 'picker' as const,
    async *list() {
      await new Promise<void>((resolve) => {
        releaseSlowListing = resolve;
      });
      yield { path: 'Old.md', size: 0, lastModified: 0, file: () => Promise.resolve(new File([], 'Old.md')) };
    },
    probe: () => Promise.resolve([]),
  };
  const slowOpen = useAppStore.getState().openSource(slowSource);

  await useAppStore.getState().openSource(createPickerSource(asPickerHandle('Fast', SAMPLE_TREE)));
  releaseSlowListing();
  await slowOpen;

  expect(useAppStore.getState().openedFolder?.source.rootName).toBe('Fast');
});

test('openSource ignores the error of a listing that a newer one replaced', async () => {
  let failSlowListing = () => {};
  const slowFailingSource = {
    rootName: 'Slow',
    kind: 'picker' as const,
    // eslint-disable-next-line require-yield -- never yields: it only rejects
    async *list() {
      await new Promise<void>((_resolve, reject) => {
        failSlowListing = () => reject(new Error('permission denied'));
      });
    },
    probe: () => Promise.resolve([]),
  };
  const slowOpen = useAppStore.getState().openSource(slowFailingSource);

  await useAppStore.getState().openSource(createPickerSource(asPickerHandle('Fast', SAMPLE_TREE)));
  failSlowListing();
  await slowOpen;

  expect(useAppStore.getState().openFolderError).toBeNull();
});
