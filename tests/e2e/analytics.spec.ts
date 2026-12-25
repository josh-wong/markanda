import AxeBuilder from '@axe-core/playwright';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { openFixtureThroughFolderInput } from './openFolder';
import { decodeLinkedFavicon } from './favicon';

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

/** Stores a choice on the first load of the tab only, since an init script runs again on every reload. */
async function storeConsent(page: Page, choice: 'allowed' | 'declined', ageMs: number): Promise<void> {
  await page.addInitScript(
    ({ key, value }) => {
      if (sessionStorage.getItem('consentStored') === null) {
        sessionStorage.setItem('consentStored', 'yes');
        localStorage.setItem(key, value);
      }
    },
    { key: CONSENT_STORAGE_KEY, value: JSON.stringify({ choice, decidedAtMs: Date.now() - ageMs }) },
  );
}

async function sendOptOutSignal(page: Page, signal: 'Global Privacy Control' | 'Do Not Track'): Promise<void> {
  await page.addInitScript((signalName) => {
    if (signalName === 'Global Privacy Control') {
      Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', { get: () => true });
    } else {
      Object.defineProperty(Navigator.prototype, 'doNotTrack', { get: () => '1' });
    }
  }, signal);
}

/** Opens the marker folder and uses every control that reports an event. */
async function useTrackedControls(page: Page): Promise<void> {
  await openFixtureThroughFolderInput(page, FIXTURE_NAME);
  await expect(page.getByRole('status').filter({ hasText: /^2 of 2 notes match$/ })).toBeVisible();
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
  // The app has replaced the marker hash with its own link of the filter, so the page really carries one while Google is checked.
  await expect.poll(() => new URL(page.url()).hash).toMatch(/^#v1\./);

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
    expect(request.url, 'no hash in the request').not.toContain('v1.');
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
  ['a Global Privacy Control signal', (page) => sendOptOutSignal(page, 'Global Privacy Control')],
  ['a Do Not Track signal', (page) => sendOptOutSignal(page, 'Do Not Track')],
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

function consentPanel(page: Page) {
  return page.getByRole('region', { name: 'Help improve Markanda?' });
}

/** Opens the Settings drawer from the app's header and returns it. */
async function openSettings(page: Page) {
  await page.getByRole('banner').getByRole('button', { name: 'Settings', exact: true }).click();
  return page.getByRole('dialog', { name: 'Settings' });
}

/** The announcement of the banner's choice, which outlives the banner. */
function bannerStatus(page: Page) {
  return page.getByRole('status').filter({ hasText: /^Analytics is/ });
}

function gtagScripts(page: Page) {
  return page.locator('script[src*="googletagmanager"]');
}

const ASKING_CASES: [string, (page: Page) => Promise<void>][] = [
  ['no stored choice', async () => {}],
  ['an allow 12 months old', (page) => storeConsent(page, 'allowed', CONSENT_LIFETIME_MS)],
];

for (const [situation, arrange] of ASKING_CASES) {
  test(`with ${situation}, the first-run screen asks with Allow and Decline and links the privacy notice`, async ({ page, context }) => {
    await recordGoogleRequests(context);
    await arrange(page);

    await page.goto('/');

    const panel = consentPanel(page);
    await expect(panel.getByRole('button', { name: 'Allow analytics' })).toHaveAttribute('aria-pressed', 'false');
    await expect(panel.getByRole('button', { name: 'Decline' })).toHaveAttribute('aria-pressed', 'false');
    await expect(panel.getByRole('link', { name: 'Privacy notice' })).toHaveAttribute('href', 'privacy.html');
    await expect(page.getByRole('contentinfo').getByRole('link', { name: 'Privacy notice' })).toHaveAttribute('href', 'privacy.html');
  });
}

for (const signal of ['Global Privacy Control', 'Do Not Track'] as const) {
  test(`with a ${signal} signal, the first-run screen does not ask`, async ({ page, context }) => {
    await recordGoogleRequests(context);
    await sendOptOutSignal(page, signal);

    await page.goto('/');

    await expect(page.getByRole('heading', { name: 'Open a folder of Markdown notes' })).toBeVisible();
    await expect(consentPanel(page)).toHaveCount(0);
  });
}

test('choosing Allow loads gtag.js and sends a page view without a reload', async ({ page, context }) => {
  const requests = await recordGoogleRequests(context);
  await page.goto('/');
  let reloaded = false;
  page.on('framenavigated', () => (reloaded = true));

  await consentPanel(page).getByRole('button', { name: 'Allow analytics' }).click();

  await expect(consentPanel(page)).toHaveCount(0);
  await expect(bannerStatus(page)).toHaveText('Analytics is allowed.');
  await expect(gtagScripts(page)).toHaveCount(1);
  await expect.poll(() => sentHits(requests).some((hit) => hit.includes('en=page_view')), { timeout: 20_000 }).toBe(true);
  expect(reloaded).toBe(false);
});

test('choosing Decline loads nothing from Google', async ({ page, context }) => {
  const requests = await recordGoogleRequests(context);
  await page.goto('/');

  await consentPanel(page).getByRole('button', { name: 'Decline' }).click();
  await page.waitForTimeout(6000);

  await expect(consentPanel(page)).toHaveCount(0);
  await expect(bannerStatus(page)).toHaveText('Analytics is off.');
  expect(requests.map((request) => request.url)).toEqual([]);
  await expect(gtagScripts(page)).toHaveCount(0);
});

for (const button of ['Allow analytics', 'Decline']) {
  test(`answering the banner with ${button} from the keyboard moves focus to the first screen’s heading`, async ({ page, context }) => {
    await recordGoogleRequests(context);
    await page.goto('/');

    await consentPanel(page).getByRole('button', { name: button, exact: true }).press('Enter');

    await expect(consentPanel(page)).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Open a folder of Markdown notes' })).toBeFocused();
  });
}

test('when the browser blocks storage, answering the banner says on screen that the choice is for this visit', async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('Access is denied.', 'SecurityError');
    };
  });
  await page.goto('/');

  await consentPanel(page).getByRole('button', { name: 'Decline' }).click();

  await expect(bannerStatus(page)).toHaveText('Analytics is off for this visit only, because your browser blocks storage.');
  // toBeVisible would pass for text hidden from sight but not from screen readers, so check its size too.
  expect((await bannerStatus(page).boundingBox())!.width).toBeGreaterThan(100);
});

test('when storage is blocked and the banner is answered from the end of the page, the notice comes into view', async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('Access is denied.', 'SecurityError');
    };
  });
  await page.setViewportSize({ width: 390, height: 600 });
  await page.goto('/');
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));

  await consentPanel(page).getByRole('button', { name: 'Decline' }).click();

  await expect(bannerStatus(page)).toBeInViewport({ ratio: 1 });
});

test('when the choice is stored, its announcement stays off screen', async ({ page }) => {
  await page.goto('/');

  await consentPanel(page).getByRole('button', { name: 'Decline' }).click();

  await expect(bannerStatus(page)).toHaveClass('visually-hidden');
});

test('answering from the keyboard after scrolling to the banner brings the heading into view', async ({ page }) => {
  await openFirstScreenAt(page, { width: 390, height: 450, rootFontSize: '200%' });

  await consentPanel(page).getByRole('button', { name: 'Decline' }).press('Enter');

  await expect(page.getByRole('heading', { name: 'Open a folder of Markdown notes' })).toBeInViewport({ ratio: 1 });
});

test('a choice made in another tab moves focus from the closing banner to the heading', async ({ page, context }) => {
  await recordGoogleRequests(context);
  await page.goto('/');
  await consentPanel(page).getByRole('button', { name: 'Allow analytics' }).focus();

  await chooseOnNotice(await openNoticeInAnotherTab(context), 'Decline');

  await expect(consentPanel(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Open a folder of Markdown notes' })).toBeFocused();
});

test('a choice made in Settings closes the banner', async ({ page, context }) => {
  await recordGoogleRequests(context);
  await page.goto('/');

  await chooseInSettings(page, 'Allow analytics');

  await expect(consentPanel(page)).toHaveCount(0);
});

test('a folder opens without answering the banner, and Google stays unloaded', async ({ page, context }) => {
  const requests = await recordGoogleRequests(context);
  await page.goto('/');

  await openMarkerFolder(page);

  await expect(page.getByRole('navigation', { name: 'Views' })).toBeVisible();
  await expect(consentPanel(page)).toHaveCount(0);
  await expect(gtagScripts(page)).toHaveCount(0);
  expect(requests.map((request) => request.url)).toEqual([]);
});

test('keyboard users reach the banner before the folder controls', async ({ page }) => {
  await page.goto('/');
  const controlNames: string[] = [];

  for (let pressCount = 0; pressCount < 15 && !controlNames.includes('Choose folder'); pressCount += 1) {
    await page.keyboard.press('Tab');
    controlNames.push(await page.evaluate(() => document.activeElement?.textContent?.trim() ?? ''));
  }

  expect(controlNames).toContain('Allow analytics');
  expect(controlNames.indexOf('Allow analytics')).toBeLessThan(controlNames.indexOf('Choose folder'));
});

const BANNER_WINDOWS = [
  { width: 1280, height: 600, rootFontSize: '100%' },
  { width: 390, height: 600, rootFontSize: '100%' },
  { width: 390, height: 450, rootFontSize: '100%' },
  { width: 1280, height: 500, rootFontSize: '200%' },
  { width: 390, height: 600, rootFontSize: '200%' },
];

async function openFirstScreenAt(page: Page, { width, height, rootFontSize }: (typeof BANNER_WINDOWS)[number]) {
  await page.setViewportSize({ width, height });
  await page.goto('/');
  await page.evaluate((fontSize) => (document.documentElement.style.fontSize = fontSize), rootFontSize);
  // The banner measures itself again a frame after the text resizes.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

/** True when the focused control is inside the window and the banner does not cover any of it. */
function isFocusedControlUncovered(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const control = document.activeElement!.getBoundingClientRect();
    const banner = document.querySelector('.consent-banner')!;
    const bannerBox = banner.getBoundingClientRect();
    const isOverlapped = !banner.contains(document.activeElement) && control.bottom > bannerBox.top && control.top < bannerBox.bottom;
    return !isOverlapped && control.top >= 0 && control.bottom <= window.innerHeight;
  });
}

for (const size of BANNER_WINDOWS) {
  const name = `${size.width} by ${size.height} px with ${size.rootFontSize} text`;

  test(`at ${name}, the banner shows without scrolling`, async ({ page }) => {
    await openFirstScreenAt(page, size);

    // A banner too tall to pin starts under the header, where large text shows only its start.
    await expect(consentPanel(page).getByRole('heading')).toBeInViewport({ ratio: 1 });
  });

  test(`at ${name}, the banner never covers the focused control`, async ({ page }) => {
    await openFirstScreenAt(page, size);
    const controlCount = await page.locator('button:visible, a[href]:visible').count();

    for (let pressCount = 0; pressCount < controlCount; pressCount += 1) {
      await page.keyboard.press('Tab');
      const controlName = await page.evaluate(() => document.activeElement?.textContent?.trim());
      expect.soft(await isFocusedControlUncovered(page), `${controlName} is covered`).toBe(true);
    }
  });

  test(`at ${name}, scrolling to the end leaves the footer clear of the banner`, async ({ page }) => {
    await openFirstScreenAt(page, size);

    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));

    const footerBox = (await page.getByRole('contentinfo').boundingBox())!;
    const bannerBox = (await consentPanel(page).boundingBox())!;
    // Rounded, because two boxes that only touch can differ by a fraction of a pixel.
    const overlapHeightPx =
      Math.min(bannerBox.y + bannerBox.height, footerBox.y + footerBox.height) - Math.max(bannerBox.y, footerBox.y);
    expect(Math.round(overlapHeightPx)).toBeLessThanOrEqual(0);
  });
}

test('when the banner is too tall to pin, a message about the opened link still shows above it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 600 });
  await page.goto('/#v1.AAAA');
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  await expect(consentPanel(page)).not.toHaveClass(/consent-banner-pinned/);

  const notice = page.getByRole('status').filter({ hasText: 'That link could not be read' });

  // Only part of it has to fit, because the header is tall at this text size.
  await expect(notice).toBeInViewport();
  expect((await notice.boundingBox())!.y).toBeLessThan((await consentPanel(page).boundingBox())!.y);
});

test('at 390 px with large text, a message about the opened link does not scroll the page sideways', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 600 });
  await page.goto('/#v1.AAAA');
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  await expect(page.getByRole('button', { name: 'Dismiss' })).toBeVisible();

  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('on a tall window the banner sits at the bottom of the first screen', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1400 });
  await page.goto('/');

  const bannerBox = (await consentPanel(page).boundingBox())!;

  expect(Math.round(bannerBox.y + bannerBox.height)).toBe(1400);
});

test('answering the banner does not change the width of the first screen or footer', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  const widths = async () => [(await page.getByRole('main').boundingBox())!.width, (await page.getByRole('contentinfo').boundingBox())!.width];
  const widthsWhileAsking = await widths();

  await consentPanel(page).getByRole('button', { name: 'Decline' }).click();
  await expect(consentPanel(page)).toHaveCount(0);

  expect(await widths()).toEqual(widthsWhileAsking);
});

test('declining from Settings after an allow deletes both Google cookies and reloads without gtag.js', async ({ page, context }) => {
  await recordGoogleRequests(context);
  await storeConsent(page, 'allowed', 0);
  await page.goto('/');
  await expect.poll(async () => (await context.cookies()).map((cookie) => cookie.name).sort()).toEqual(['_ga', '_ga_E2ETEST0']);

  const settings = await openSettings(page);
  await expect(settings.getByRole('button', { name: 'Allow analytics' })).toHaveAttribute('aria-pressed', 'true');
  await Promise.all([page.waitForEvent('load'), settings.getByRole('button', { name: 'Decline' }).click()]);

  expect(await context.cookies()).toEqual([]);
  await expect(gtagScripts(page)).toHaveCount(0);
  await expect(consentPanel(page)).toHaveCount(0);
});

test('declining from Settings with a folder open asks before the reload closes it', async ({ page, context }) => {
  await recordGoogleRequests(context);
  await storeConsent(page, 'allowed', 0);
  await page.goto('/');
  await openFixtureThroughFolderInput(page, FIXTURE_NAME);
  await expect(page.getByRole('status').filter({ hasText: /^2 of 2 notes match$/ })).toBeVisible();
  let reloaded = false;
  page.on('framenavigated', () => (reloaded = true));

  const settings = await openSettings(page);
  await settings.getByRole('button', { name: 'Decline', exact: true }).click();
  await expect(settings.getByRole('alert')).toContainText('open your folder again');
  await settings.getByRole('region', { name: 'Privacy and analytics' }).getByRole('button', { name: 'Keep analytics on' }).click();

  await expect(settings.getByRole('alert')).toHaveCount(0);
  await expect(settings.getByRole('button', { name: 'Allow analytics' })).toHaveAttribute('aria-pressed', 'true');
  expect(reloaded).toBe(false);
  await expect(page.getByRole('status').filter({ hasText: /^2 of 2 notes match$/ })).toBeVisible();

  await settings.getByRole('button', { name: 'Decline', exact: true }).click();
  await Promise.all([page.waitForEvent('load'), settings.getByRole('button', { name: 'Decline and reload' }).click()]);

  await expect(gtagScripts(page)).toHaveCount(0);
  expect(await context.cookies()).toEqual([]);
});

test('the reload confirmation in Settings scrolls clear of the pinned actions', async ({ page, context }) => {
  await recordGoogleRequests(context);
  await storeConsent(page, 'allowed', 0);
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto('/');
  await openMarkerFolder(page);
  const settings = await openSettings(page);

  await settings.getByRole('button', { name: 'Decline', exact: true }).click();

  // toBeInViewport would pass for a button behind the action bar, so compare the two boxes.
  const actionBar = settings.locator('.dialog-actions');
  const confirmButton = settings.getByRole('button', { name: 'Decline and reload' });
  await expect
    .poll(async () => (await actionBar.boundingBox())!.y - (await confirmButton.boundingBox())!.y - (await confirmButton.boundingBox())!.height)
    .toBeGreaterThanOrEqual(0);
});

test('focusing a pinned button while the reload confirmation is up does not scroll the Settings drawer', async ({ page, context }) => {
  await recordGoogleRequests(context);
  await storeConsent(page, 'allowed', 0);
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto('/');
  await openMarkerFolder(page);
  const settings = await openSettings(page);
  await settings.getByRole('button', { name: 'Decline', exact: true }).click();
  await expect(settings.getByRole('alert')).toBeVisible();
  const scrollTop = () => settings.evaluate((dialog) => dialog.scrollTop);
  const confirmationScrollTop = await scrollTop();

  for (const name of ['Cancel', 'Save and rescan', 'Close']) {
    await settings.getByRole('button', { name, exact: true }).focus();
    expect(await scrollTop(), name).toBe(confirmationScrollTop);
  }
});

test('keeping analytics on in Settings returns focus to Decline', async ({ page, context }) => {
  await openAllowedPage(page, context);
  const settings = await openSettings(page);
  await settings.getByRole('textbox', { name: 'Folders to ignore' }).fill('zqmarkdrafts');
  await settings.getByRole('button', { name: 'Decline', exact: true }).click();

  await settings.getByRole('button', { name: 'Keep analytics on' }).press('Enter');

  await expect(settings.getByRole('button', { name: 'Decline', exact: true })).toBeFocused();
});

test('declining from Settings with unsaved changes and no folder open asks before the reload discards them', async ({ page, context }) => {
  await openAllowedPage(page, context);
  const settings = await openSettings(page);
  const ignoreList = settings.getByRole('textbox', { name: 'Folders to ignore' });
  await ignoreList.fill('zqmarkdrafts');

  await settings.getByRole('button', { name: 'Decline', exact: true }).click();

  await expect(settings.getByRole('alert')).toContainText('Unsaved changes in Settings will be lost.');
  await expect(settings.getByRole('alert')).not.toContainText('folder again');
  await settings.getByRole('button', { name: 'Keep analytics on' }).click();
  await expect(ignoreList).toHaveValue('zqmarkdrafts');
});

test('with unsaved changes, the privacy link in Settings opens a new tab so they are kept', async ({ page, context }) => {
  await openAllowedPage(page, context);
  const settings = await openSettings(page);
  await settings.getByRole('textbox', { name: 'Folders to ignore' }).fill('zqmarkdrafts');

  await expect(settings.getByRole('link', { name: 'Privacy notice (opens in new tab)' })).toHaveAttribute('target', '_blank');
});

test('declining after an allow when storage is full does not start analytics again after the reload', async ({ page, context }) => {
  await recordGoogleRequests(context);
  await storeConsent(page, 'allowed', 0);
  // Added after storeConsent, so the stored allow is written first and every later write of the choice fails.
  await page.addInitScript((key) => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (itemKey: string, value: string) {
      if (itemKey === key) {
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      }
      setItem.call(this, itemKey, value);
    };
  }, CONSENT_STORAGE_KEY);
  await page.goto('/');
  await expect(gtagScripts(page)).toHaveCount(1);

  const settings = await openSettings(page);
  await Promise.all([page.waitForEvent('load'), settings.getByRole('button', { name: 'Decline' }).click()]);

  await expect(consentPanel(page)).toBeVisible();
  await expect(gtagScripts(page)).toHaveCount(0);
  expect(await context.cookies()).toEqual([]);
});

test('a visitor sending Global Privacy Control finds Decline pressed in Settings and can still opt in', async ({ page, context }) => {
  const requests = await recordGoogleRequests(context);
  await sendOptOutSignal(page, 'Global Privacy Control');
  await page.goto('/');

  const settings = await openSettings(page);
  await expect(settings.getByRole('button', { name: 'Decline' })).toHaveAttribute('aria-pressed', 'true');
  await settings.getByRole('button', { name: 'Allow analytics' }).click();

  await expect(gtagScripts(page)).toHaveCount(1);
  await expect.poll(() => sentHits(requests).some((hit) => hit.includes('en=page_view')), { timeout: 20_000 }).toBe(true);

  // The explicit opt-in outlasts the reload, though the signal is still sent.
  await page.reload();
  await expect(gtagScripts(page)).toHaveCount(1);
});

function matchedNotes(page: Page) {
  return page.getByRole('status').filter({ hasText: /^2 of 2 notes match$/ });
}

async function openMarkerFolder(page: Page): Promise<void> {
  await openFixtureThroughFolderInput(page, FIXTURE_NAME);
  await expect(matchedNotes(page)).toBeVisible();
}

async function chooseInSettings(page: Page, button: 'Allow analytics' | 'Decline'): Promise<void> {
  const settings = await openSettings(page);
  await settings.getByRole('button', { name: button }).click();
  await settings.getByRole('button', { name: 'Close' }).click();
}

/** The privacy notice has no Settings drawer, so it offers the choice from a footer button. */
async function chooseOnNotice(page: Page, button: 'Allow analytics' | 'Decline'): Promise<void> {
  await page.getByRole('contentinfo').getByRole('button', { name: 'Analytics settings' }).click();
  const dialog = page.getByRole('dialog', { name: 'Analytics settings' });
  await dialog.getByRole('button', { name: button }).click();
  await dialog.getByRole('button', { name: 'Close' }).click();
}

/** The privacy notice in a second tab of the same browser, where a visitor can change their choice. */
async function openNoticeInAnotherTab(context: BrowserContext): Promise<Page> {
  const otherTab = await context.newPage();
  await otherTab.goto('/privacy.html');
  return otherTab;
}

function eventNames(requests: GoogleRequest[]): (string | null)[] {
  return sentHits(requests).map((hit) => new URLSearchParams(hit.slice(hit.indexOf('en='))).get('en'));
}

test('with a folder open, the privacy link in Settings opens a new tab, says so and keeps the folder', async ({ page, context }) => {
  await recordGoogleRequests(context);
  await page.goto('/');
  await openMarkerFolder(page);
  await page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'Tags' }).click();
  const settings = await openSettings(page);

  const [noticeTab] = await Promise.all([
    context.waitForEvent('page'),
    settings.getByRole('link', { name: 'Privacy notice (opens in new tab)' }).click(),
  ]);

  await expect(noticeTab.getByRole('heading', { name: 'Privacy notice', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Tags', level: 1 })).toBeVisible();
  await expect(matchedNotes(page)).toHaveCount(1);
});

test('the first screen footer holds only the privacy notice link', async ({ page }) => {
  await page.goto('/');

  const footer = page.getByRole('contentinfo');
  await expect(footer.getByRole('link', { name: 'Privacy notice' })).toBeVisible();
  await expect(footer.getByRole('link')).toHaveCount(1);
  await expect(footer.getByRole('button')).toHaveCount(0);
});

test('the folder view has no footer', async ({ page }) => {
  await page.goto('/');

  await openMarkerFolder(page);

  await expect(page.getByRole('contentinfo')).toHaveCount(0);
});

test('Settings has a privacy and analytics section with the choice and the privacy notice link', async ({ page, context }) => {
  await recordGoogleRequests(context);
  await page.goto('/');

  const section = (await openSettings(page)).getByRole('region', { name: 'Privacy and analytics' });

  await expect(section.getByRole('button', { name: 'Allow analytics' })).toBeVisible();
  await expect(section.getByRole('button', { name: 'Decline' })).toBeVisible();
  await expect(section.getByRole('link', { name: 'Privacy notice' })).toHaveAttribute('href', 'privacy.html');
  await expect(section).toContainText('Allow and Decline apply at once and are not undone by Cancel.');
});

test('the first-run panel says the choice can be changed in Settings', async ({ page }) => {
  await page.goto('/');

  await expect(consentPanel(page)).toContainText('You can change this any time in Settings.');
});

test('declining in another tab stops hits and deletes the cookies without closing the folder', async ({ page, context }) => {
  const requests = await recordGoogleRequests(context);
  await page.goto('/');
  // Allowed by a click in this tab, so this tab holds its own earlier choice as well as the stored one.
  await consentPanel(page).getByRole('button', { name: 'Allow analytics' }).click();
  await openMarkerFolder(page);
  await expect.poll(() => eventNames(requests), { timeout: 20_000 }).toContain('folder_opened');
  let reloaded = false;
  page.on('framenavigated', () => (reloaded = true));
  const noticeTab = await openNoticeInAnotherTab(context);

  await chooseOnNotice(noticeTab, 'Decline');

  await expect.poll(async () => await context.cookies()).toEqual([]);
  const hitCountAtDecline = sentHits(requests).length;
  await page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'Tags' }).click();
  await page.getByRole('button', { name: /^Theme:/ }).click();
  // Long enough for a batch gtag.js would have sent.
  await page.waitForTimeout(6000);
  expect(sentHits(requests).slice(hitCountAtDecline)).toEqual([]);
  expect(await context.cookies()).toEqual([]);
  expect(reloaded).toBe(false);
  await expect(matchedNotes(page)).toHaveCount(1);
  const settings = await openSettings(page);
  await expect(settings.getByRole('button', { name: 'Decline' })).toHaveAttribute('aria-pressed', 'true');
});

test('allowing again in another tab resumes hits from the tab with the folder open', async ({ page, context }) => {
  const requests = await recordGoogleRequests(context);
  await storeConsent(page, 'allowed', 0);
  await page.goto('/');
  await openMarkerFolder(page);
  const noticeTab = await openNoticeInAnotherTab(context);
  await chooseOnNotice(noticeTab, 'Decline');
  await expect.poll(async () => await context.cookies()).toEqual([]);

  await chooseOnNotice(noticeTab, 'Allow analytics');
  await page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'Words' }).click();

  await expect.poll(() => eventNames(requests), { timeout: 20_000 }).toContain('tab_viewed');
});

test('a first allow in another tab starts analytics in the tab with the folder open', async ({ page, context }) => {
  const requests = await recordGoogleRequests(context);
  await page.goto('/');
  await openMarkerFolder(page);
  const noticeTab = await openNoticeInAnotherTab(context);

  await chooseOnNotice(noticeTab, 'Allow analytics');

  await expect(gtagScripts(page)).toHaveCount(1);
  await expect.poll(() => eventNames(requests), { timeout: 20_000 }).toContain('page_view');
  await expect(gtagScripts(noticeTab)).toHaveCount(0);
  await expect(matchedNotes(page)).toHaveCount(1);
});

test('declining in another tab reloads a tab with no folder open, so no Google code stays in memory', async ({ page, context }) => {
  await recordGoogleRequests(context);
  await storeConsent(page, 'allowed', 0);
  await page.goto('/');
  await expect(gtagScripts(page)).toHaveCount(1);
  const noticeTab = await openNoticeInAnotherTab(context);

  await Promise.all([page.waitForEvent('load'), chooseOnNotice(noticeTab, 'Decline')]);

  await expect(gtagScripts(page)).toHaveCount(0);
  await expect.poll(async () => await context.cookies()).toEqual([]);
});

/**
 * The folder the picker offers stays in the reading state until the test calls finishReading or failReading.
 * Call before the page loads: the app looks for the directory picker when it first renders.
 */
async function offerSlowFolder(page: Page): Promise<void> {
  await page.addInitScript(() => {
    let finishReading = () => {};
    let failReading = () => {};
    const listing = new Promise<void>((resolve, reject) => {
      finishReading = resolve;
      failReading = () => reject(new Error('The drive was unplugged.'));
    });
    const entries = { [Symbol.asyncIterator]: () => ({ next: () => listing.then(() => ({ done: true })) }) };
    const folderHandle = { kind: 'directory', name: 'slow', entries: () => entries };
    Object.assign(window, { showDirectoryPicker: async () => folderHandle, finishReading, failReading });
  });
}

type ReadOutcome = 'finishReading' | 'failReading';

async function settleReading(page: Page, outcome: ReadOutcome): Promise<void> {
  await page.evaluate((settle) => (window as unknown as Record<ReadOutcome, () => void>)[settle](), outcome);
}

async function pickFolder(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Choose folder', exact: true }).click();
  await expect(page.getByText('Reading the folder…').first()).toBeVisible();
}

test('declining in another tab while a folder is still being read does not reload the tab', async ({ page, context }) => {
  await recordGoogleRequests(context);
  await storeConsent(page, 'allowed', 0);
  await offerSlowFolder(page);
  await page.goto('/');
  await expect(gtagScripts(page)).toHaveCount(1);
  await pickFolder(page);
  let reloaded = false;
  page.on('framenavigated', () => (reloaded = true));
  const noticeTab = await openNoticeInAnotherTab(context);

  await chooseOnNotice(noticeTab, 'Decline');

  await expect.poll(async () => await context.cookies()).toEqual([]);
  // A reload would follow the cookie deletion at once, so give it time to show.
  await page.waitForTimeout(1000);
  expect(reloaded).toBe(false);
  await expect(page.getByText('Reading the folder…').first()).toBeVisible();
});

test('while a folder is still being read, both first-screen privacy links open a new tab', async ({ page, context }) => {
  await recordGoogleRequests(context);
  await offerSlowFolder(page);
  await page.goto('/');

  await pickFolder(page);

  const newTabLink = { name: 'Privacy notice (opens in new tab)' };
  await expect(consentPanel(page).getByRole('link', newTabLink)).toBeVisible();
  await expect(page.getByRole('contentinfo').getByRole('link', newTabLink)).toBeVisible();
});

test('while a folder is still being read, the first-run source link opens a new tab and says so', async ({ page, context }) => {
  await recordGoogleRequests(context);
  await offerSlowFolder(page);
  await page.goto('/');

  await pickFolder(page);

  await expect(page.getByRole('link', { name: 'View source (opens in new tab)' })).toHaveAttribute('target', '_blank');
});

/**
 * Brings the banner back with analytics loaded and a folder still being read. The banner only
 * returns after an allow when the stored choice disappears, such as another tab clearing storage.
 */
async function openBannerWithFolderReading(page: Page, context: BrowserContext): Promise<void> {
  await recordGoogleRequests(context);
  await offerSlowFolder(page);
  await page.goto('/');
  await consentPanel(page).getByRole('button', { name: 'Allow analytics' }).click();
  await pickFolder(page);
  const otherTab = await openNoticeInAnotherTab(context);
  await otherTab.evaluate(() => localStorage.clear());
  await expect(consentPanel(page)).toBeVisible();
}

async function pressDeclineWhileReading(page: Page, context: BrowserContext): Promise<void> {
  await openBannerWithFolderReading(page, context);
  await consentPanel(page).getByRole('button', { name: 'Decline', exact: true }).click();
  await expect(consentPanel(page).getByRole('alert')).toBeVisible();
}

test('declining in the banner while a folder is still being read asks before the reload', async ({ page, context }) => {
  await pressDeclineWhileReading(page, context);

  await expect(consentPanel(page).getByRole('alert')).toContainText('open your folder again');
});

test('on a short window, the banner’s reload confirmation stays in view', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 600 });

  await pressDeclineWhileReading(page, context);

  await expect(consentPanel(page).getByRole('button', { name: 'Decline and reload' })).toBeInViewport({ ratio: 1 });
});

test('the banner’s reload confirmation stays in view when it makes a scrolled banner too tall to pin', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 600 });
  await openBannerWithFolderReading(page, context);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));

  await consentPanel(page).getByRole('button', { name: 'Decline', exact: true }).click();

  await expect(consentPanel(page)).not.toHaveClass(/consent-banner-pinned/);
  await expect(consentPanel(page).getByRole('button', { name: 'Decline and reload' })).toBeInViewport({ ratio: 1 });
});

test('a reload confirmation on the first-run screen stays when the folder finishes opening', async ({ page, context }) => {
  await pressDeclineWhileReading(page, context);

  await settleReading(page, 'finishReading');

  await expect(page.getByText('Reading the folder…')).toHaveCount(0);
  await expect(consentPanel(page).getByRole('button', { name: 'Decline and reload' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'View source (opens in new tab)' })).toBeVisible();
  await consentPanel(page).getByRole('button', { name: 'Don’t reload' }).click();
  await expect(page.getByRole('navigation', { name: 'Views' })).toBeVisible();
});

test('with analytics already off, the reload confirmation does not offer to keep it on', async ({ page, context }) => {
  await pressDeclineWhileReading(page, context);

  await expect(consentPanel(page).getByRole('button', { name: 'Keep analytics on' })).toHaveCount(0);
  await consentPanel(page).getByRole('button', { name: 'Don’t reload' }).press('Enter');

  await expect(consentPanel(page).getByRole('alert')).toHaveCount(0);
  await expect(consentPanel(page).getByRole('button', { name: 'Decline', exact: true })).toBeFocused();
});

test('while a reload confirmation holds the first-run screen, the header leaves out the folder', async ({ page, context }) => {
  await pressDeclineWhileReading(page, context);
  const header = page.getByRole('banner');
  const folderButtons = header.getByRole('button', { name: /^(Rescan|Open another folder)$/ });

  await settleReading(page, 'finishReading');

  await expect(page.getByText('Reading the folder…')).toHaveCount(0);
  await expect(header.getByText('slow', { exact: true })).toHaveCount(0);
  await expect(folderButtons).toHaveCount(0);
  await consentPanel(page).getByRole('button', { name: 'Don’t reload' }).click();
  await expect(header.getByText('slow', { exact: true })).toBeVisible();
  await expect(folderButtons).toHaveCount(2);
});

test('a failed read keeps its error message and the reload confirmation, which no longer mentions the folder', async ({ page, context }) => {
  await pressDeclineWhileReading(page, context);

  await settleReading(page, 'failReading');

  const failedRead = page.getByRole('alert').filter({ hasText: 'The drive was unplugged.' });
  await expect(failedRead).toBeVisible();
  await expect(consentPanel(page).getByRole('alert')).not.toContainText('folder');
  // A reload would follow the failure at once, so give it time to show.
  await page.waitForTimeout(1000);
  await expect(failedRead).toBeVisible();
  await expect(gtagScripts(page)).toHaveCount(1);
  await Promise.all([page.waitForEvent('load'), consentPanel(page).getByRole('button', { name: 'Decline and reload' }).click()]);
  await expect(gtagScripts(page)).toHaveCount(0);
});

const ALLOW_PLACES = [
  ['another tab', async (_page: Page, context: BrowserContext) => chooseOnNotice(await openNoticeInAnotherTab(context), 'Allow analytics')],
  ['Settings', (page: Page) => chooseInSettings(page, 'Allow analytics')],
] as const;

for (const [place, allowAnalytics] of ALLOW_PLACES) {
  test(`allowing from ${place} drops a Decline still waiting for its answer`, async ({ page, context }) => {
    await pressDeclineWhileReading(page, context);

    await allowAnalytics(page, context);

    await expect(consentPanel(page).getByRole('alert')).toHaveCount(0);
    await settleReading(page, 'failReading');
    // A reload would follow the failure at once, so give it time to show.
    await page.waitForTimeout(1000);
    await expect(gtagScripts(page)).toHaveCount(1);
  });
}

test('closing Settings drops its unanswered reload confirmation', async ({ page, context }) => {
  await recordGoogleRequests(context);
  await storeConsent(page, 'allowed', 0);
  await offerSlowFolder(page);
  await page.goto('/');
  await pickFolder(page);
  const settings = await openSettings(page);
  await settings.getByRole('button', { name: 'Decline', exact: true }).click();
  await expect(settings.getByRole('alert')).toBeVisible();

  await settings.getByRole('button', { name: 'Close' }).click();
  // The dialog reports its close a frame later, so wait for the confirmation to leave the closed dialog too.
  await expect(page.getByRole('button', { name: 'Decline and reload', includeHidden: true })).toHaveCount(0);
  await settleReading(page, 'failReading');

  await expect(page.getByRole('alert').filter({ hasText: 'The drive was unplugged.' })).toBeVisible();
  // A reload would follow the failure at once, so give it time to show.
  await page.waitForTimeout(1000);
  await expect(gtagScripts(page)).toHaveCount(1);
});

test('after another tab declines, selecting Decline in the tab with a folder open does not ask to reload', async ({ page, context }) => {
  await recordGoogleRequests(context);
  await storeConsent(page, 'allowed', 0);
  await page.goto('/');
  await openMarkerFolder(page);
  const noticeTab = await openNoticeInAnotherTab(context);
  await chooseOnNotice(noticeTab, 'Decline');
  await expect.poll(async () => await context.cookies()).toEqual([]);

  const settings = await openSettings(page);
  await settings.getByRole('button', { name: 'Decline', exact: true }).click();

  await expect(settings.getByRole('alert')).toHaveCount(0);
  await expect(matchedNotes(page)).toHaveCount(1);
});

test('a decline in another tab dismisses a reload confirmation already on screen', async ({ page, context }) => {
  await recordGoogleRequests(context);
  await storeConsent(page, 'allowed', 0);
  await page.goto('/');
  await openMarkerFolder(page);
  const settings = await openSettings(page);
  await settings.getByRole('button', { name: 'Decline', exact: true }).click();
  await expect(settings.getByRole('alert')).toBeVisible();
  const noticeTab = await openNoticeInAnotherTab(context);

  await chooseOnNotice(noticeTab, 'Decline');

  await expect(settings.getByRole('alert')).toHaveCount(0);
  await expect(settings.getByRole('button', { name: 'Decline and reload' })).toHaveCount(0);
});

/** Returns whether the page has navigated after another tab's decline has reached it and had time to reload it. */
async function reloadsAfterDeclineElsewhere(page: Page, context: BrowserContext): Promise<boolean> {
  let reloaded = false;
  page.on('framenavigated', () => (reloaded = true));
  const noticeTab = await openNoticeInAnotherTab(context);
  await chooseOnNotice(noticeTab, 'Decline');
  await expect.poll(async () => await context.cookies()).toEqual([]);
  // A reload would follow the cookie deletion at once, so give it time to show.
  await page.waitForTimeout(1000);
  return reloaded;
}

/** Holds the file dialog open: with nothing listening for it, headless Chromium cancels it at once. */
async function openFolderInputDialog(page: Page): Promise<void> {
  await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Choose folder', exact: true }).click()]);
}

async function openAllowedPage(page: Page, context: BrowserContext): Promise<void> {
  await recordGoogleRequests(context);
  await storeConsent(page, 'allowed', 0);
  await page.goto('/');
  await expect(gtagScripts(page)).toHaveCount(1);
}

/** The picker never settles. Call before the page loads: the app looks for it when it first renders. */
async function offerPickerThatStaysOpen(page: Page): Promise<void> {
  await page.addInitScript(() => Object.assign(window, { showDirectoryPicker: () => new Promise(() => {}) }));
}

test('declining while a folder is still being chosen asks before the reload', async ({ page, context }) => {
  await offerPickerThatStaysOpen(page);
  await openAllowedPage(page, context);
  await page.getByRole('button', { name: 'Choose folder', exact: true }).click();
  await expect(page.getByRole('contentinfo').getByRole('link', { name: 'Privacy notice (opens in new tab)' })).toBeVisible();

  const settings = await openSettings(page);
  await settings.getByRole('button', { name: 'Decline', exact: true }).click();

  await expect(settings.getByRole('alert')).toContainText('open your folder again');
  await expect(gtagScripts(page)).toHaveCount(1);
});

test('declining in another tab while the directory picker is open does not reload the tab', async ({ page, context }) => {
  await offerPickerThatStaysOpen(page);
  await openAllowedPage(page, context);
  await page.getByRole('button', { name: 'Choose folder', exact: true }).click();

  expect(await reloadsAfterDeclineElsewhere(page, context)).toBe(false);
});

test('declining in another tab while the folder input dialog is open does not reload the tab', async ({ page, context }) => {
  await openAllowedPage(page, context);
  await openFolderInputDialog(page);

  expect(await reloadsAfterDeclineElsewhere(page, context)).toBe(false);
});

test('after the folder input dialog is cancelled, a decline in another tab reloads the tab', async ({ page, context }) => {
  await openAllowedPage(page, context);
  await openFolderInputDialog(page);

  // Playwright cannot press the dialog's Cancel button, so send the event the browser would.
  await page.getByLabel('Folder input').dispatchEvent('cancel');

  expect(await reloadsAfterDeclineElsewhere(page, context)).toBe(true);
});

test('a page restored from the back/forward cache applies a decline made while it was away', async ({ page, context }) => {
  await recordGoogleRequests(context);
  await storeConsent(page, 'allowed', 0);
  await page.goto('/');
  await openMarkerFolder(page);
  await expect.poll(async () => (await context.cookies()).length).toBe(2);

  // Playwright turns the back/forward cache off, so the restore is staged: a write from this page fires
  // no storage event here, which is also true of any write made while a page is in that cache.
  await page.evaluate((key) => {
    localStorage.setItem(key, JSON.stringify({ choice: 'declined', decidedAtMs: Date.now() }));
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  }, CONSENT_STORAGE_KEY);

  await expect.poll(async () => await context.cookies()).toEqual([]);
  await expect(matchedNotes(page)).toHaveCount(1);
});

test('the privacy notice loads no Google code, even with analytics allowed, and offers only Analytics settings in its footer', async ({ page, context }) => {
  const requests = await recordGoogleRequests(context);
  await storeConsent(page, 'allowed', 0);

  await page.goto('/privacy.html');

  await expect(page.getByRole('heading', { name: 'Privacy notice', level: 1 })).toBeVisible();
  await expect(page.getByRole('contentinfo').getByRole('button', { name: 'Analytics settings' })).toBeVisible();
  await expect(page.getByRole('contentinfo').getByRole('link', { name: 'Privacy notice' })).toHaveCount(0);
  await page.waitForTimeout(2000);
  expect(requests.map((request) => request.url)).toEqual([]);
  await expect(gtagScripts(page)).toHaveCount(0);
});

test('the privacy notice opened beside a folder says to close its tab instead of linking back', async ({ page, context }) => {
  await recordGoogleRequests(context);
  await page.goto('/');
  await openMarkerFolder(page);

  const settings = await openSettings(page);

  const [noticeTab] = await Promise.all([
    context.waitForEvent('page'),
    settings.getByRole('link', { name: 'Privacy notice (opens in new tab)' }).click(),
  ]);

  await expect(noticeTab.getByText('Close this tab to return.')).toBeVisible();
  await expect(noticeTab.getByRole('link', { name: 'Back to Markanda' })).toHaveCount(0);
});

test('the privacy notice visited on its own links back to Markanda', async ({ page }) => {
  await page.goto('/privacy.html');

  await expect(page.getByRole('link', { name: 'Back to Markanda' })).toBeVisible();
});

test('the privacy notice passes axe in every color theme and scheme', async ({ page }) => {
  await page.goto('/privacy.html');
  await expect(page.getByRole('heading', { name: 'Privacy notice', level: 1 })).toBeVisible();

  for (const palette of ['petrol', 'slate', 'paper', 'classic']) {
    for (const scheme of ['light', 'dark']) {
      await page.evaluate(
        ([paletteName, schemeName]) => {
          document.documentElement.dataset.palette = paletteName;
          document.documentElement.dataset.theme = schemeName;
        },
        [palette, scheme],
      );
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations, `${palette} ${scheme}`).toEqual([]);

      // Axe files light-dark() colours under "incomplete", so it cannot see a title drawn in its own background colour.
      const { titleColor, headerBackground } = await page.evaluate(() => {
        const title = document.querySelector('.app-title');
        const header = title?.closest('header');
        if (!title || !header) throw new Error('The privacy notice has no header title.');
        return { titleColor: getComputedStyle(title).color, headerBackground: getComputedStyle(header).backgroundColor };
      });
      expect(titleColor, `${palette} ${scheme}`).not.toBe(headerBackground);
    }
  }
});

test('the privacy notice keeps the mark beside its title at 360 px', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 844 });

  await page.goto('/privacy.html');

  await expect(page.getByRole('banner').locator('.app-mark')).toBeVisible();
});

test('the favicon linked from the privacy notice loads under its policy', async ({ page }) => {
  await page.goto('/privacy.html');

  await decodeLinkedFavicon(page);
});
