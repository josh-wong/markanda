import { afterEach, describe, expect, test, vi } from 'vitest';
import { isBraveBrowser } from './braveHint';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('isBraveBrowser', () => {
  test('is true when Brave reports itself', async () => {
    vi.stubGlobal('navigator', { brave: { isBrave: () => Promise.resolve(true) } });

    expect(await isBraveBrowser()).toBe(true);
  });

  test('is false when the browser has no brave object', async () => {
    vi.stubGlobal('navigator', {});

    expect(await isBraveBrowser()).toBe(false);
  });

  test('is false when isBrave rejects', async () => {
    vi.stubGlobal('navigator', { brave: { isBrave: () => Promise.reject(new Error('blocked')) } });

    expect(await isBraveBrowser()).toBe(false);
  });
});
