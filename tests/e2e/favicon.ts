import type { Page } from '@playwright/test';

/**
 * Decodes the page's linked favicon as an image inside the page, so its Content Security Policy applies.
 * Rejects if the policy blocks the icon or the link does not lead to an image, and times out without a link.
 */
export async function decodeLinkedFavicon(page: Page): Promise<void> {
  await page.locator('link[rel="icon"]').evaluate(async (link: HTMLLinkElement) => {
    const icon = new Image();
    icon.src = link.href;
    await icon.decode();
  });
}
