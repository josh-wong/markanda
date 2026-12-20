import { expect, test } from 'vitest';
import { render } from 'vitest-browser-react';
import { ScanProgress } from './App';
import { createIdleScan, type ScanState } from './appStore';

function scanOfOneNote(overrides: Partial<ScanState>): ScanState {
  return { ...createIdleScan(), filesTotal: 1, ...overrides };
}

test('a scan in progress over one note says "1 note"', async () => {
  const screen = await render(<ScanProgress scan={scanOfOneNote({ status: 'scanning', filesParsed: 0 })} />);

  await expect.element(screen.getByText('Parsed 0 of 1 note…')).toBeVisible();
});

test('a finished scan that reused one cached note says "it came from the cache"', async () => {
  const screen = await render(<ScanProgress scan={scanOfOneNote({ status: 'done', filesParsed: 1, reusedCount: 1 })} />);

  await expect
    .element(screen.getByText('Parsed 1 note. 1 was unchanged since the last scan, so it came from the cache.'))
    .toBeVisible();
});

test('a finished scan that read every note fresh keeps its summary for screen readers only', async () => {
  const screen = await render(<ScanProgress scan={scanOfOneNote({ status: 'done', filesParsed: 1 })} />);

  await expect.element(screen.getByText('Parsed 1 note.')).toHaveClass('visually-hidden');
});
