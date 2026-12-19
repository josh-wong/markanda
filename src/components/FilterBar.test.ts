import { describe, expect, test } from 'vitest';
import { matchCountDisplay } from './FilterBar';

describe('matchCountDisplay', () => {
  test('shows the count when the filter has no phrase, whatever the phrase build is doing', () => {
    expect(matchCountDisplay(false, 'done', 'building')).toBe('count');
    expect(matchCountDisplay(false, 'done', 'failed')).toBe('count');
  });

  test('waits while a phrase filter waits for the scan or for its phrases', () => {
    expect(matchCountDisplay(true, 'scanning', 'off')).toBe('waiting');
    expect(matchCountDisplay(true, 'done', 'building')).toBe('waiting');
  });

  test('shows the count once the phrases of a phrase filter are ready', () => {
    expect(matchCountDisplay(true, 'done', 'ready')).toBe('count');
  });

  test('reports the failure when the phrase build of a phrase filter failed', () => {
    expect(matchCountDisplay(true, 'done', 'failed')).toBe('failed');
  });

  test('shows the count instead of waiting for good when the scan failed and no phrases will come', () => {
    expect(matchCountDisplay(true, 'failed', 'off')).toBe('count');
  });
});
