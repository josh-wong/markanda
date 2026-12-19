import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { ViewErrorBoundary } from './ViewErrorBoundary';

function FailsUntilFixed({ fixed }: { fixed: { value: boolean } }) {
  if (!fixed.value) throw new Error('Failed to fetch dynamically imported module');
  return <p>View loaded</p>;
}

test('a view that fails to load shows a message and a retry that renders the view once it loads', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const fixed = { value: false };
  const onRetry = vi.fn(() => {
    fixed.value = true;
  });
  const screen = await render(
    <ViewErrorBoundary onRetry={onRetry}>
      <FailsUntilFixed fixed={fixed} />
    </ViewErrorBoundary>,
  );
  await expect.element(screen.getByRole('alert')).toBeVisible();

  await screen.getByRole('button', { name: 'Retry' }).click();

  expect(onRetry).toHaveBeenCalledOnce();
  await expect.element(screen.getByText('View loaded')).toBeVisible();
});
