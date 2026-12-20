import { expect, test } from '@playwright/test';
import { TAB_NAMES } from '../../src/tabs';
import { openFixtureThroughFolderInput } from './openFolder';

// The e2e server runs `vite build` without GA_MEASUREMENT_ID, so these run under the
// offline policy that a clone or self-hosted copy ships with.

test('the app opens a folder and shows every tab without a policy violation', async ({ page }) => {
  // Chromium reports each violation, in the page or a worker, as a console error.
  const violations: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' && message.text().includes('Content Security Policy')) {
      violations.push(message.text());
    }
  });

  await page.goto('/');
  await openFixtureThroughFolderInput(page, 'obsidian');
  for (const tabName of TAB_NAMES) {
    await page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: tabName }).click();
    await expect(page.getByRole('heading', { level: 1, name: tabName })).toBeVisible();
  }

  expect(violations).toEqual([]);
});

test('the policy blocks a request to another origin', async ({ page }) => {
  await page.goto('/');

  const outcome = await page.evaluate(() =>
    fetch('https://example.com/').then(
      () => 'sent',
      () => 'blocked',
    ),
  );

  expect(outcome).toBe('blocked');
});

// A worker loaded from its own file takes its policy from that file's response, which
// static hosts send without one, so only a blob: worker runs under the page's policy.
test('every parser worker starts from a blob: URL', async ({ page }) => {
  const workerUrls: string[] = [];
  page.on('worker', (worker) => workerUrls.push(worker.url()));

  await page.goto('/');
  await openFixtureThroughFolderInput(page, 'obsidian');
  await expect(page.getByRole('status').filter({ hasText: /^4 of 4 notes match$/ })).toBeVisible();

  expect(workerUrls.length).toBeGreaterThan(0);
  for (const url of workerUrls) {
    expect(url).toMatch(/^blob:/);
  }
});

test('the policy blocks a request to another origin from a blob: worker', async ({ page, context }) => {
  let requestsReceived = 0;
  // Answered here, so a leak shows as "sent" without depending on the network.
  await context.route('https://example.com/**', (route) => {
    requestsReceived++;
    return route.fulfill({ status: 200, body: '' });
  });
  await page.goto('/');

  const outcome = await page.evaluate(() => {
    const probe = `fetch('https://example.com/').then(() => postMessage('sent'), () => postMessage('blocked'));`;
    const worker = new Worker(URL.createObjectURL(new Blob([probe], { type: 'text/javascript' })));
    return new Promise<string>((resolve) => {
      worker.onmessage = (event: MessageEvent<string>) => resolve(event.data);
      worker.onerror = () => resolve('worker failed to start');
    });
  });

  expect(outcome).toBe('blocked');
  expect(requestsReceived).toBe(0);
});
