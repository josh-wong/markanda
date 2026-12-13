import { browserLocalStorage, type SettingsStorage } from './ingestion/browserStorage';

// The only module that talks to Google. It loads nothing until the visitor has allowed
// analytics, and an offline build, where GA_MEASUREMENT_ID is '', compiles none of the
// Google code in: `hostedAnalytics` below folds to null and the rest is dead code.

/**
 * Every value an event parameter may take. The `AnalyticsEvent` type is derived from this
 * table, and `isAllowedEvent` checks against it at run time, so a cast cannot slip note
 * text through. Never add a parameter that takes free text.
 */
export const EVENT_LABELS = {
  folder_opened: {
    method: ['picker', 'input', 'drop'],
    notes: ['<100', '100-999', '1k-4.9k', '5k+'],
    scan: ['<2s', '2-10s', '>10s'],
    dialect: ['obsidian', 'logseq', 'site_generator', 'plain'],
  },
  tab_viewed: {
    tab: ['overview', 'time', 'frontmatter', 'tags', 'words', 'links', 'content', 'hygiene', 'notes'],
  },
  filter_added: {
    type: ['folder', 'tag', 'frontmatter', 'date', 'length', 'text'],
    source: ['bar', 'chart'],
    // Text, not numbers: gtag.js sends a number as a separate parameter type, which would split the dimension.
    active: ['1', '2', '3', '4', '5+'],
  },
  feature_used: {
    feature: ['file_dates', 'theme'],
  },
  problem_seen: {
    problem: ['picker_unavailable', 'scan_failed', 'unsupported_file'],
  },
} as const;

type EventLabels = typeof EVENT_LABELS;
type EventName = keyof EventLabels;

/** One label of one parameter, such as `EventLabel<'folder_opened', 'method'>`. */
export type EventLabel<Name extends EventName, Parameter extends keyof EventLabels[Name]> =
  EventLabels[Name][Parameter] extends readonly (infer Label)[] ? Label : never;

/** `{ name: 'tab_viewed'; tab: 'overview' | ... } | ...`, one member per event. */
export type AnalyticsEvent = {
  [Name in EventName]: { name: Name } & { -readonly [Parameter in keyof EventLabels[Name]]: EventLabel<Name, Parameter> };
}[EventName];

/** One member of `AnalyticsEvent`, such as `EventNamed<'filter_added'>`. */
export type EventNamed<Name extends EventName> = Extract<AnalyticsEvent, { name: Name }>;

/**
 * True when the event has a known name and exactly its parameters, each holding one of
 * its fixed labels. False for anything else, including an unknown name or an extra parameter.
 */
export function isAllowedEvent(event: AnalyticsEvent): boolean {
  if (!Object.hasOwn(EVENT_LABELS, event.name)) {
    return false;
  }
  const labelsByParameter: Record<string, readonly unknown[]> = EVENT_LABELS[event.name];
  const parameters = Object.entries(event).filter(([parameter]) => parameter !== 'name');
  return (
    parameters.length === Object.keys(labelsByParameter).length &&
    parameters.every(([parameter, value]) => Object.hasOwn(labelsByParameter, parameter) && labelsByParameter[parameter]?.includes(value))
  );
}

/** Buckets a note count. A negative count lands in the lowest bucket. */
export function noteCountBucket(noteCount: number): EventLabel<'folder_opened', 'notes'> {
  if (noteCount < 100) return '<100';
  if (noteCount < 1000) return '100-999';
  if (noteCount < 5000) return '1k-4.9k';
  return '5k+';
}

/** Buckets a scan time. Both 2 and 10 seconds exactly fall in `2-10s`, matching the 10-second budget. */
export function scanTimeBucket(scanMs: number): EventLabel<'folder_opened', 'scan'> {
  if (scanMs < 2000) return '<2s';
  if (scanMs <= 10_000) return '2-10s';
  return '>10s';
}

/** Buckets the number of filters applied after one was added. Counts below 1 report 1, since one was just added. */
export function activeFiltersBucket(activeCount: number): EventLabel<'filter_added', 'active'> {
  if (activeCount <= 1) return '1';
  if (activeCount === 2 || activeCount === 3 || activeCount === 4) return `${activeCount}`;
  return '5+';
}

export const CONSENT_STORAGE_KEY = 'markanda.analyticsConsent';

/** The consent panel asks again once a choice is this old: 12 months, taken as 365 days. */
export const CONSENT_LIFETIME_MS = 365 * 24 * 60 * 60 * 1000;

export type ConsentChoice = 'allowed' | 'declined';

/**
 * The visitor's stored choice, or null when there is none, it is malformed, it is
 * `CONSENT_LIFETIME_MS` old or older, or storage is blocked. A choice dated in the future
 * is treated as malformed, so a wrong clock cannot keep a choice alive.
 */
export function storedConsentChoice(storage: SettingsStorage | undefined, nowMs: number): ConsentChoice | null {
  let stored: unknown;
  try {
    stored = JSON.parse(storage?.getItem(CONSENT_STORAGE_KEY) ?? 'null');
  } catch {
    return null;
  }
  if (typeof stored !== 'object' || stored === null) {
    return null;
  }
  const { choice, decidedAtMs } = stored as Record<string, unknown>;
  const isKnownChoice = choice === 'allowed' || choice === 'declined';
  const ageMs = typeof decidedAtMs === 'number' ? nowMs - decidedAtMs : NaN;
  if (!isKnownChoice || !(ageMs >= 0 && ageMs < CONSENT_LIFETIME_MS)) {
    return null;
  }
  return choice;
}

const HOSTED_HOSTNAME = 'markanda.080f53.com';
const GTAG_SCRIPT_URL = 'https://www.googletagmanager.com/gtag/js';

/**
 * Sent with every hit, automatic ones such as `session_start` included. The fixed page
 * location and title replace `document.location`, whose hash holds filter state. Cookies
 * stay on this subdomain instead of the registrable domain other pages could read.
 */
const GTAG_CONFIG = {
  send_page_view: false,
  allow_google_signals: false,
  allow_ad_personalization_signals: false,
  cookie_domain: HOSTED_HOSTNAME,
  page_location: `https://${HOSTED_HOSTNAME}/`,
  page_title: 'Markanda',
};

/** What the Google code needs from the page, so tests can run it without a browser. */
export interface GtagPage {
  /** Where gtag.js reads its command queue: `window` in the browser. */
  global: { dataLayer?: unknown[] };
  appendScript(src: string): void;
}

export interface Analytics {
  /** Queues the configuration and one page view, then loads gtag.js. Later calls do nothing. */
  start(): void;
  /** Sends the event once started. Drops it before then, and drops any event `isAllowedEvent` rejects. */
  track(event: AnalyticsEvent): void;
}

/** Google Analytics for one measurement ID. Nothing reaches the page until `start`. */
export function createGoogleAnalytics(measurementId: string, page: GtagPage): Analytics {
  let gtag: ((...commandArguments: unknown[]) => void) | null = null;

  return {
    start() {
      if (gtag) {
        return;
      }
      const dataLayer = (page.global.dataLayer ??= []);
      gtag = function () {
        // gtag.js reads Arguments objects from the queue and ignores plain arrays.
        // eslint-disable-next-line prefer-rest-params
        dataLayer.push(arguments);
      };
      gtag('js', new Date());
      gtag('config', measurementId, GTAG_CONFIG);
      gtag('event', 'page_view');
      page.appendScript(`${GTAG_SCRIPT_URL}?id=${encodeURIComponent(measurementId)}`);
    },
    track(event) {
      if (!gtag || !isAllowedEvent(event)) {
        return;
      }
      const { name, ...parameters } = event;
      gtag('event', name, parameters);
    },
  };
}

function browserPage(): GtagPage {
  return {
    global: window as GtagPage['global'],
    appendScript(src) {
      const script = document.createElement('script');
      script.async = true;
      script.src = src;
      document.head.append(script);
    },
  };
}

const MEASUREMENT_ID = import.meta.env.GA_MEASUREMENT_ID;
// Vitest builds with the same define, so a GA_MEASUREMENT_ID left in the shell reaches
// this line in Node, which has no `window`. Tests then run as an offline build.
const isInBrowser = typeof window !== 'undefined';
const hostedAnalytics =
  MEASUREMENT_ID === '' || !isInBrowser ? null : createGoogleAnalytics(MEASUREMENT_ID, browserPage());

/** Starts analytics when the visitor's stored choice is to allow it. Does nothing in an offline build. */
export function startAnalyticsIfAllowed(): void {
  if (hostedAnalytics && storedConsentChoice(browserLocalStorage(), Date.now()) === 'allowed') {
    hostedAnalytics.start();
  }
}

/** Sends the event if analytics has started. Safe to call anywhere: it does nothing otherwise. */
export function track(event: AnalyticsEvent): void {
  hostedAnalytics?.track(event);
}
