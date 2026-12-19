import { expect, test } from 'vitest';
import { render } from 'vitest-browser-react';
import { ViewPanel } from './ViewPanel';

test('a view loads on demand and replaces its loading message', async () => {
  const screen = await render(<ViewPanel tab="Overview" />);

  await expect.element(screen.getByRole('heading', { level: 2 }).first()).toBeVisible();
  await expect.element(screen.getByText(/Loading the Overview view/)).not.toBeInTheDocument();
});
