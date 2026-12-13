// The hosted and offline policies come from this one function so they cannot drift.
// GitHub Pages cannot send headers, so the policy ships as a meta tag in index.html.

const GOOGLE_TAG_MANAGER = 'https://*.googletagmanager.com';
const GOOGLE_ANALYTICS = 'https://*.google-analytics.com';
const GOOGLE_ANALYTICS_REGIONAL = 'https://*.analytics.google.com';

/** Matches a GA4 measurement ID such as `G-ABC123XYZ`. */
const MEASUREMENT_ID_PATTERN = /^G-[A-Z0-9]+$/;

export type BuildMode = 'hosted' | 'offline';

/**
 * Picks the build mode from `GA_MEASUREMENT_ID`. Unset or empty means offline.
 * Throws when the value is set but is not a GA4 measurement ID, so a typo cannot
 * quietly produce a hosted policy for an ID that will never work.
 */
export function buildModeFor(measurementId: string | undefined): BuildMode {
  if (!measurementId) return 'offline';
  if (!MEASUREMENT_ID_PATTERN.test(measurementId)) {
    throw new Error(`GA_MEASUREMENT_ID must look like G-ABC123, got "${measurementId}"`);
  }
  return 'hosted';
}

/**
 * Returns the Content Security Policy for a build, as one meta-tag value.
 *
 * A directive such as `script-src` replaces the `default-src` fallback rather than
 * extending it, so every directive that lists Google also lists `'self'`; without it
 * the app's own bundle would be blocked. Inline styles are allowed because Observable Plot writes a `<style>`
 * element into each chart and React sets style attributes. Inline scripts stay banned.
 * `worker-src` allows only blob: workers, which inherit this policy. A worker loaded
 * from a file would take its policy from that file's response, which static hosts send
 * without one, so leaving out `'self'` makes such a worker fail instead of run unchecked.
 */
export function contentSecurityPolicy(mode: BuildMode): string {
  const analyticsDirectives =
    mode === 'hosted'
      ? [
          `script-src 'self' ${GOOGLE_TAG_MANAGER}`,
          `img-src 'self' ${GOOGLE_ANALYTICS} ${GOOGLE_TAG_MANAGER}`,
          `connect-src 'self' ${GOOGLE_ANALYTICS} ${GOOGLE_ANALYTICS_REGIONAL} ${GOOGLE_TAG_MANAGER}`,
        ]
      : [`connect-src 'none'`];

  return [
    `default-src 'self'`,
    `worker-src blob:`,
    ...analyticsDirectives,
    `style-src 'self' 'unsafe-inline'`,
    `form-action 'none'`,
    `base-uri 'none'`,
    `object-src 'none'`,
  ].join('; ');
}
