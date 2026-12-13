import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { openFixtureThroughFolderInput } from './openFolder';

// Runs against the hosted build (see playwright.config.ts) with the real gtag.js, which is
// fetched from Google. Every request to a Google Analytics collection endpoint is answered
// here and never reaches Google, so the checks see exactly what gtag.js would send.

const FIXTURE_NAME = 'analytics-markers';
// The marker in every name and word of the fixture, and in the page's query and hash.
const NOTE_DERIVED_TEXT = new RegExp(`zqmark|${FIXTURE_NAME}`, 'i');
const PAGE_WITH_QUERY_AND_HASH = '/?zqmarkquery=1#zqmarkhash';

// Mirrors CONSENT_STORAGE_KEY and CONSENT_LIFETIME_MS in src/analytics.ts, which this
// Node-side test cannot import: it reads a build-time constant only Vite defines.
const CONSENT_STORAGE_KEY = 'markanda.analyticsConsent';
const CONSENT_LIFETIME_MS = 365 * 24 * 60 * 60 * 1000;

const GOOGLE_HOST = /(^|\.)(google|googletagmanager|google-analytics|doubleclick)\.[a-z.]+$/;
const COLLECTION_HOST = /(^|\.)(google-analytics\.com|analytics\.google\.com)$/;

interface GoogleRequest {
  url: string;
  body: string;
  headers: Record<string, string>;
}

/** Records every request to a Google host. Collection hits are answered locally; only gtag.js itself is fetched. */
async function recordGoogleRequests(context: BrowserContext): Promise<GoogleRequest[]> {
  const requests: GoogleRequest[] = [];
  await context.route(
    (url) => GOOGLE_HOST.test(url.hostname),
    async (route) => {
      const request = route.request();
      requests.push({ url: request.url(), body: request.postData() ?? '', headers: await request.allHeaders() });
      const { hostname, pathname } = new URL(request.url());
      if (hostname === 'www.googletagmanager.com' && pathname === '/gtag/js') {
        await route.continue();
      } else if (COLLECTION_HOST.test(hostname)) {
        await route.fulfill({ status: 204 });
      } else {
        await route.abort();
      }
    },
  );
  return requests;
}

async function storeConsent(page: Page, choice: 'allowed' | 'declined', ageMs: number): Promise<void> {
  await page.addInitScript(
    ({ key, value }) => localStorage.setItem(key, value),
    { key: CONSENT_STORAGE_KEY, value: JSON.stringify({ choice, decidedAtMs: Date.now() - ageMs }) },
  );
}

/** Opens the marker folder and uses every control that reports an event. */
async function useTrackedControls(page: Page): Promise<void> {
  await openFixtureThroughFolderInput(page, FIXTURE_NAME);
  await expect(page.getByText('Parsed 2 notes.')).toBeVisible();
  await page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'Tags' }).click();
  await page.getByRole('button', { name: '+ Add filter' }).click();
  await page.getByRole('combobox', { name: 'Search folders' }).press('Enter');
  await page.getByLabel('Search words in notes').fill('zqmarksearch');
  await page.getByRole('button', { name: /^Theme:/ }).click();
}

/** Every sent hit, one entry per event, as `en=...&ep....` text. gtag.js batches events into the body, one per line. */
function sentHits(requests: GoogleRequest[]): string[] {
  return requests
    .filter((request) => COLLECTION_HOST.test(new URL(request.url).hostname))
    .flatMap((request) => [request.url, ...request.body.split('\n')].filter((hit) => hit.includes('en=')));
}

test('with analytics allowed, Google receives only fixed labels and the fixed page location', async ({ page, context }) => {
  const requests = await recordGoogleRequests(context);
  await storeConsent(page, 'allowed', 0);
  // Chromium reports each violation as a console error, so a policy blocking gtag.js shows here.
  const policyViolations: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' && message.text().includes('Content Security Policy')) {
      policyViolations.push(message.text());
    }
  });

  await page.goto(PAGE_WITH_QUERY_AND_HASH);
  await useTrackedControls(page);

  // gtag.js batches events and sends them about five seconds after the first one.
  await expect
    .poll(() => sentHits(requests).map((hit) => new URLSearchParams(hit.slice(hit.indexOf('en='))).get('en')), { timeout: 20_000 })
    .toEqual(expect.arrayContaining(['page_view', 'folder_opened', 'tab_viewed', 'filter_added', 'feature_used']));

  for (const request of requests) {
    const sent = decodeURIComponent(`${request.url}\n${request.body}\n${JSON.stringify(request.headers)}`);
    expect(sent, request.url).not.toMatch(NOTE_DERIVED_TEXT);
  }
  for (const request of requests.filter((candidate) => COLLECTION_HOST.test(new URL(candidate.url).hostname))) {
    const query = new URL(request.url).searchParams;
    expect(query.get('dl'), 'page location').toBe('https://markanda.080f53.com/');
    expect(query.get('dt'), 'page title').toBe('Markanda');
  }
  expect(policyViolations).toEqual([]);
});

test('with analytics allowed, Google cookies are set on the pinned subdomain only', async ({ page, context }) => {
  await recordGoogleRequests(context);
  await storeConsent(page, 'allowed', 0);

  await page.goto('/');

  await expect.poll(async () => (await context.cookies()).map((cookie) => cookie.name).sort()).toEqual(['_ga', '_ga_E2ETEST0']);
  for (const cookie of await context.cookies()) expect(cookie.domain).toBe('.markanda.080f53.com');
});

const UNLOADED_CASES: [string, (page: Page) => Promise<void>][] = [
  ['no stored choice', async () => {}],
  ['a stored decline', (page) => storeConsent(page, 'declined', 0)],
  ['an allow 12 months old', (page) => storeConsent(page, 'allowed', CONSENT_LIFETIME_MS)],
];

for (const [situation, arrange] of UNLOADED_CASES) {
  test(`with ${situation}, no script or request goes to Google`, async ({ page, context }) => {
    const requests = await recordGoogleRequests(context);
    await arrange(page);

    await page.goto(PAGE_WITH_QUERY_AND_HASH);
    await useTrackedControls(page);
    // Long enough for a batch gtag.js would have sent.
    await page.waitForTimeout(6000);

    expect(requests.map((request) => request.url)).toEqual([]);
    await expect(page.locator('script[src*="google"]')).toHaveCount(0);
  });
}
