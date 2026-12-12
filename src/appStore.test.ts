import { beforeEach, expect, test } from 'vitest';
import { useAppStore } from './appStore';

beforeEach(() => {
  useAppStore.setState({ activeTab: 'Overview' });
});

test('starts on the Overview tab', () => {
  expect(useAppStore.getState().activeTab).toBe('Overview');
});

test('selectTab switches the active tab', () => {
  useAppStore.getState().selectTab('Frontmatter');

  expect(useAppStore.getState().activeTab).toBe('Frontmatter');
});
