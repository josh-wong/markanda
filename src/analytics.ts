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
    type: ['folder', 'tag', 'frontmatter', 'date', 'length', 'hygiene', 'text', 'phrase'],
    source: ['bar', 'chart'],
    // Text, not numbers: gtag.js sends a number as a separate parameter type, which would split the dimension.
    active: ['1', '2', '3', '4', '5+'],
  },
  feature_used: {
    feature: ['file_dates', 'theme', 'copy_link', 'save_view', 'export_csv', 'export_json'],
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

/** What `saveConsentChoice` needs: it also removes a stored choice it could not overwrite. */
export type ConsentStorage = SettingsStorage & Pick<Storage, 'removeItem'>;

/**
 * Stores the choice with its time, in the format `storedConsentChoice` reads. Returns
 * false when storage is blocked or full, so the choice lasts for this visit only. A full
 * storage can still be read, so the earlier choice is then removed: otherwise it would
 * come back on the next load and could restart analytics after a decline.
 */
export function saveConsentChoice(storage: ConsentStorage | undefined, choice: ConsentChoice, nowMs: number): boolean {
  try {
    storage?.setItem(CONSENT_STORAGE_KEY, JSON.stringify({ choice, decidedAtMs: nowMs }));
    return storage !== undefined;
  } catch {
    try {
      storage?.removeItem(CONSENT_STORAGE_KEY);
    } catch {
      // Nothing more can be done. chooseAnalytics checks what a reload would read.
    }
    return false;
  }
}

/** What `hasOptOutSignal` reads: `navigator`, plus `window` for older browsers' Do Not Track. */
export interface OptOutSignals {
  navigator: { globalPrivacyControl?: unknown; doNotTrack?: unknown };
  window: { doNotTrack?: unknown };
}

/** True when the browser sends Global Privacy Control or Do Not Track, which count as a decline. */
export function hasOptOutSignal({ navigator, window }: OptOutSignals): boolean {
  return navigator.globalPrivacyControl === true || navigator.doNotTrack === '1' || window.doNotTrack === '1';
}

/**
 * The choice in force: one made this visit, else the stored one, else a decline when the
 * browser sends an opt-out signal. An explicit choice wins over the signal, so a visitor
 * who sends one can still opt in. Null means the visitor has not been asked.
 */
export function effectiveConsentChoice(
  choiceThisVisit: ConsentChoice | null,
  storedChoice: ConsentChoice | null,
  sendsOptOutSignal: boolean,
): ConsentChoice | null {
  return choiceThisVisit ?? storedChoice ?? (sendsOptOutSignal ? 'declined' : null);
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

/**
 * The `document.cookie` assignments that delete the `_ga` and `_ga_<ID without G->`
 * cookies gtag.js sets. A cookie is deleted only by a write that matches the domain and
 * path it was set with: the pinned `cookie_domain` and gtag.js's default path, `/`.
 */
export function googleCookieDeletions(measurementId: string): string[] {
  const sessionCookieName = `_ga_${measurementId.replace(/^G-/, '')}`;
  return ['_ga', sessionCookieName].map(
    (name) => `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; domain=${GTAG_CONFIG.cookie_domain}; path=/`,
  );
}

/** What the Google code needs from the page, so tests can run it without a browser. */
export interface GtagPage {
  /** Where gtag.js reads its command queue: `window` in the browser. */
  global: { dataLayer?: unknown[] };
  appendScript(src: string): void;
}

export interface Analytics {
  /** Queues the configuration and one page view, then loads gtag.js. Later calls do nothing. */
  start(): void;
  /** True once `start` has run, so gtag.js may be in memory. */
  hasStarted(): boolean;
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
    hasStarted() {
      return gtag !== null;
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

/**
 * True in the hosted build, the only one that asks for consent or contains Google code.
 * A comparison of build-time literals, so an offline build folds it to false and drops
 * the consent panel and its text along with the Google code.
 */
export const isAnalyticsBuild = MEASUREMENT_ID !== '';

// A choice made on this page, kept for when storage is blocked and it cannot be saved.
let choiceThisVisit: ConsentChoice | null = null;
let isChoiceThisVisitStored = true;
// Every consent panel on the page, so a choice made in one, or in another tab, shows in all of them.
const consentListeners = new Set<() => void>();
// Only the app page sends hits. The privacy notice records a choice but loads no Google code.
let pageRunsAnalytics = false;
// True when a reload would close a folder the visitor opened.
let hasOpenFolderOnPage: () => boolean = () => false;

/** The choice in force on this page, as `effectiveConsentChoice` defines it. */
export function currentConsentChoice(): ConsentChoice | null {
  const storedChoice = storedConsentChoice(browserLocalStorage(), Date.now());
  const signals = { navigator, window } as OptOutSignals;
  return effectiveConsentChoice(choiceThisVisit, storedChoice, hasOptOutSignal(signals));
}

/** False when the choice made on this page could not be stored and lasts for this visit only. True before any choice. */
export function isConsentChoiceStored(): boolean {
  return isChoiceThisVisitStored;
}

/** Calls the listener after every choice made on this page or in another tab. Returns the function that removes it. */
export function subscribeToConsentChoice(listener: () => void): () => void {
  consentListeners.add(listener);
  return () => {
    consentListeners.delete(listener);
  };
}

/** True when a decline now would reload the page, because gtag.js has loaded. False in an offline build. */
export function declineReloadsPage(): boolean {
  return hostedAnalytics?.hasStarted() ?? false;
}

/** True when the visitor has no choice in force and no opt-out signal, so the consent panel should ask. */
export function shouldAskForConsent(): boolean {
  return isAnalyticsBuild && currentConsentChoice() === null;
}

function deleteGoogleCookies(measurementId: string): void {
  for (const deletion of googleCookieDeletions(measurementId)) {
    document.cookie = deletion;
  }
}

function notifyConsentListeners(): void {
  for (const listener of consentListeners) {
    listener();
  }
}

// Google's documented opt-out flag, which gtag.js checks before each hit.
function setHitsDisabled(isDisabled: boolean): void {
  (window as unknown as Record<string, unknown>)[`ga-disable-${MEASUREMENT_ID}`] = isDisabled;
}

/** Deletes the Google cookies and stops further hits, including from a gtag.js already loaded. */
function stopAnalytics(): void {
  deleteGoogleCookies(MEASUREMENT_ID);
  setHitsDisabled(true);
}

/** Starts analytics, or lets hits through again after a decline. Does nothing on a page that sends no hits. */
function resumeAnalytics(): void {
  if (!pageRunsAnalytics) {
    return;
  }
  setHitsDisabled(false);
  hostedAnalytics?.start();
}

/**
 * Puts a choice changed outside this page into force, replacing any made here. Anything but
 * an allow stops analytics. A page with no open folder then reloads if gtag.js has loaded.
 * A page with one keeps it, so Google's script stays in memory until the visitor reloads.
 * A tab that cannot save an allow to full storage removes the stored choice, so this errs toward off.
 */
function applyStoredConsentChoice(): void {
  choiceThisVisit = null;
  isChoiceThisVisitStored = true;
  notifyConsentListeners();
  if (currentConsentChoice() === 'allowed') {
    resumeAnalytics();
    return;
  }
  stopAnalytics();
  if (hostedAnalytics?.hasStarted() && !hasOpenFolderOnPage()) {
    window.location.reload();
  }
}

if (hostedAnalytics) {
  window.addEventListener('storage', (event) => {
    // A null key means another tab cleared all of storage.
    if (event.key === CONSENT_STORAGE_KEY || event.key === null) {
      applyStoredConsentChoice();
    }
  });
  // A page in the back/forward cache gets no storage events. A choice that could not be
  // stored is kept, because storage cannot say whether it has been replaced.
  window.addEventListener('pageshow', (event) => {
    if (event.persisted && isChoiceThisVisitStored) {
      applyStoredConsentChoice();
    }
  });
}

/**
 * Marks this page as one that sends hits, and starts analytics when the choice in force is
 * to allow it. Otherwise deletes any Google cookies left from an earlier, now expired, allow.
 * `hasOpenFolder` says whether a later decline from another tab may reload this page.
 * Does nothing in an offline build.
 */
export function startAnalyticsIfAllowed(hasOpenFolder: () => boolean): void {
  if (!hostedAnalytics) {
    return;
  }
  pageRunsAnalytics = true;
  hasOpenFolderOnPage = hasOpenFolder;
  if (currentConsentChoice() === 'allowed') {
    hostedAnalytics.start();
  } else {
    deleteGoogleCookies(MEASUREMENT_ID);
  }
}

/**
 * Records the visitor's choice. Allowing starts analytics at once on a page that sends
 * hits. Declining deletes the Google cookies, and once gtag.js has loaded it also stops
 * further hits and reloads the page so no Google script stays in memory. It skips the
 * reload only when an earlier allow is stuck in storage, which would restart analytics.
 * Returns false when the choice could not be stored and lasts for this visit only. Does
 * nothing and returns false in an offline build.
 */
export function chooseAnalytics(choice: ConsentChoice): boolean {
  if (!hostedAnalytics) {
    return false;
  }
  choiceThisVisit = choice;
  const storage = browserLocalStorage();
  const isStored = saveConsentChoice(storage, choice, Date.now());
  isChoiceThisVisitStored = isStored;
  notifyConsentListeners();
  if (choice === 'allowed') {
    resumeAnalytics();
    return isStored;
  }
  // Also covers the moment before the reload, or the rest of the visit when there is none.
  stopAnalytics();
  if (!hostedAnalytics.hasStarted()) {
    return isStored;
  }
  // The reloaded page forgets this visit's choice and reads storage instead. An allow
  // still stored there would start analytics again.
  const restartsAfterReload = storedConsentChoice(storage, Date.now()) === 'allowed';
  if (!restartsAfterReload) {
    window.location.reload();
  }
  return isStored;
}

/** Sends the event if analytics has started. Safe to call anywhere: it does nothing otherwise. */
export function track(event: AnalyticsEvent): void {
  hostedAnalytics?.track(event);
}
