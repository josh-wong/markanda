import { expect, test } from 'vitest';
import { render } from 'vitest-browser-react';
import { SiteFooter } from './SiteFooter';

// These tests run in the offline build, where there is no measurement id and so no analytics or privacy notice.

test('the offline build renders no footer on the app screens', async () => {
  const screen = await render(<SiteFooter />);

  expect(screen.container.querySelector('footer')).toBeNull();
});

test('the privacy notice page carries the source link, because it has no header', async () => {
  const screen = await render(<SiteFooter isOnPrivacyNotice />);

  await expect.element(screen.getByRole('link', { name: 'Source on GitHub' })).toBeVisible();
});
