import { describe, expect, test } from 'vitest';
import {
  activeFiltersBucket,
  CONSENT_LIFETIME_MS,
  CONSENT_STORAGE_KEY,
  createGoogleAnalytics,
  effectiveConsentChoice,
  EVENT_LABELS,
  googleCookieDeletions,
  hasOptOutSignal,
  isAllowedEvent,
  noteCountBucket,
  saveConsentChoice,
  scanTimeBucket,
  storedConsentChoice,
  type AnalyticsEvent,
  type ConsentChoice,
  type ConsentStorage,
  type GtagPage,
} from './analytics';
import type { SettingsStorage } from './ingestion/browserStorage';

describe('event typing', () => {
  test('a note-derived value for a label parameter fails to compile and is rejected at run time', () => {
    // @ts-expect-error A tag name is not one of the tab labels.
    const event: AnalyticsEvent = { name: 'tab_viewed', tab: 'my-private-tag' };

    expect(isAllowedEvent(event)).toBe(false);
  });

  test('an extra free-text parameter fails to compile and is rejected at run time', () => {
    // @ts-expect-error tab_viewed has no title parameter.
    const event: AnalyticsEvent = { name: 'tab_viewed', tab: 'tags', title: 'My private note' };

    expect(isAllowedEvent(event)).toBe(false);
  });

  test('every label of every parameter is a short fixed token, not a sentence', () => {
    for (const labelsByParameter of Object.values(EVENT_LABELS)) {
      for (const labels of Object.values(labelsByParameter)) {
        for (const label of labels) expect(String(label)).toMatch(/^[a-z0-9_<>.+-]{1,20}$/);
      }
    }
  });
});

describe('isAllowedEvent', () => {
  test('accepts an event whose parameters all hold fixed labels', () => {
    expect(
      isAllowedEvent({ name: 'folder_opened', method: 'drop', notes: '5k+', scan: '2-10s', dialect: 'site_generator' }),
    ).toBe(true);
  });

  test('rejects an event with a parameter missing', () => {
    expect(isAllowedEvent({ name: 'filter_added', type: 'tag', source: 'bar' } as unknown as AnalyticsEvent)).toBe(false);
  });

  test('rejects an unknown event name, including names inherited from Object', () => {
    expect(isAllowedEvent({ name: 'page_view' } as unknown as AnalyticsEvent)).toBe(false);
    expect(isAllowedEvent({ name: 'toString' } as unknown as AnalyticsEvent)).toBe(false);
  });

  test('rejects a parameter name inherited from Object', () => {
    expect(isAllowedEvent({ name: 'feature_used', constructor: 'theme' } as unknown as AnalyticsEvent)).toBe(false);
  });

  test('rejects a number given where only its text form is a label', () => {
    expect(isAllowedEvent({ name: 'filter_added', type: 'tag', source: 'bar', active: 2 } as unknown as AnalyticsEvent)).toBe(false);
  });
});

describe('buckets', () => {
  test.each([
    [0, '<100'],
    [99, '<100'],
    [100, '100-999'],
    [999, '100-999'],
    [1000, '1k-4.9k'],
    [4999, '1k-4.9k'],
    [5000, '5k+'],
  ])('%i notes fall in %s', (noteCount, bucket) => {
    expect(noteCountBucket(noteCount)).toBe(bucket);
  });

  test.each([
    [1999, '<2s'],
    [2000, '2-10s'],
    [10_000, '2-10s'],
    [10_001, '>10s'],
  ])('a %i ms scan falls in %s', (scanMs, bucket) => {
    expect(scanTimeBucket(scanMs)).toBe(bucket);
  });

  test.each([
    [0, '1'],
    [1, '1'],
    [4, '4'],
    [5, '5+'],
    [40, '5+'],
  ])('%i active filters report as %s', (activeCount, bucket) => {
    expect(activeFiltersBucket(activeCount)).toBe(bucket);
  });
});

function storageHolding(value: string | null): SettingsStorage {
  return { getItem: (key) => (key === CONSENT_STORAGE_KEY ? value : null), setItem: () => {} };
}

describe('storedConsentChoice', () => {
  const nowMs = Date.UTC(2026, 11, 13);

  test('returns null when nothing is stored', () => {
    expect(storedConsentChoice(storageHolding(null), nowMs)).toBeNull();
  });

  test('returns null when storage is blocked', () => {
    expect(storedConsentChoice(undefined, nowMs)).toBeNull();
  });

  test('returns a recent choice', () => {
    const stored = JSON.stringify({ choice: 'allowed', decidedAtMs: nowMs - 1000 });

    expect(storedConsentChoice(storageHolding(stored), nowMs)).toBe('allowed');
  });

  test('returns null once the choice is 12 months old', () => {
    const stored = JSON.stringify({ choice: 'allowed', decidedAtMs: nowMs - CONSENT_LIFETIME_MS });

    expect(storedConsentChoice(storageHolding(stored), nowMs)).toBeNull();
  });

  test('returns null for a choice dated in the future', () => {
    const stored = JSON.stringify({ choice: 'allowed', decidedAtMs: nowMs + 1000 });

    expect(storedConsentChoice(storageHolding(stored), nowMs)).toBeNull();
  });

  test.each(['not json', '"allowed"', '{"choice":"yes","decidedAtMs":0}', '{"choice":"allowed"}'])(
    'returns null for the malformed value %s',
    (stored) => {
      expect(storedConsentChoice(storageHolding(stored), nowMs)).toBeNull();
    },
  );

  test('returns null when reading storage throws', () => {
    const throwingStorage: SettingsStorage = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {},
    };

    expect(storedConsentChoice(throwingStorage, nowMs)).toBeNull();
  });
});

function memoryStorage(): ConsentStorage {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  };
}

/** Storage that still reads and removes but refuses new writes, as a full `localStorage` does. */
function fullStorageHolding(choice: ConsentChoice, nowMs: number): ConsentStorage {
  const storage = memoryStorage();
  saveConsentChoice(storage, choice, nowMs);
  storage.setItem = () => {
    throw new Error('QuotaExceededError');
  };
  return storage;
}

describe('saveConsentChoice', () => {
  const nowMs = Date.UTC(2026, 11, 14);

  test.each(['allowed', 'declined'] as const)('stores %s so storedConsentChoice reads it back', (choice) => {
    const storage = memoryStorage();

    expect(saveConsentChoice(storage, choice, nowMs)).toBe(true);
    expect(storedConsentChoice(storage, nowMs)).toBe(choice);
  });

  test('a saved choice expires 12 months after it was made', () => {
    const storage = memoryStorage();
    saveConsentChoice(storage, 'allowed', nowMs);

    expect(storedConsentChoice(storage, nowMs + CONSENT_LIFETIME_MS)).toBeNull();
  });

  test('returns false when storage is blocked', () => {
    expect(saveConsentChoice(undefined, 'allowed', nowMs)).toBe(false);
  });

  test('returns false when writing throws', () => {
    expect(saveConsentChoice(fullStorageHolding('declined', nowMs), 'allowed', nowMs)).toBe(false);
  });

  test('a decline that cannot be written removes the earlier allow, so a reload cannot restart analytics', () => {
    const storage = fullStorageHolding('allowed', nowMs);

    saveConsentChoice(storage, 'declined', nowMs);

    expect(storedConsentChoice(storage, nowMs)).toBeNull();
  });

  test('returns false without throwing when removing the earlier choice throws too', () => {
    const lockedStorage: ConsentStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('SecurityError');
      },
      removeItem: () => {
        throw new Error('SecurityError');
      },
    };

    expect(saveConsentChoice(lockedStorage, 'declined', nowMs)).toBe(false);
  });
});

describe('hasOptOutSignal', () => {
  test.each([
    ['Global Privacy Control', { navigator: { globalPrivacyControl: true }, window: {} }],
    ['Do Not Track', { navigator: { doNotTrack: '1' }, window: {} }],
    ['the older window.doNotTrack', { navigator: {}, window: { doNotTrack: '1' } }],
  ])('is true for %s', (_signal, signals) => {
    expect(hasOptOutSignal(signals)).toBe(true);
  });

  test.each([
    ['no signal', { navigator: {}, window: {} }],
    ['Do Not Track switched off', { navigator: { doNotTrack: '0', globalPrivacyControl: false }, window: { doNotTrack: null } }],
  ])('is false for %s', (_signal, signals) => {
    expect(hasOptOutSignal(signals)).toBe(false);
  });
});

describe('effectiveConsentChoice', () => {
  test('is null with no choice and no signal, so the panel asks', () => {
    expect(effectiveConsentChoice(null, null, false)).toBeNull();
  });

  test('an opt-out signal with no choice counts as a decline', () => {
    expect(effectiveConsentChoice(null, null, true)).toBe('declined');
  });

  test('a stored allow wins over an opt-out signal, so a visitor who sends one can opt in', () => {
    expect(effectiveConsentChoice(null, 'allowed', true)).toBe('allowed');
  });

  test('a choice made this visit wins over the stored one, for when storage cannot save it', () => {
    expect(effectiveConsentChoice('declined', 'allowed', false)).toBe('declined');
  });
});

describe('googleCookieDeletions', () => {
  test('expires _ga and _ga_<ID without G-> on the pinned domain and the root path', () => {
    expect(googleCookieDeletions('G-E2ETEST0')).toEqual([
      '_ga=; expires=Thu, 01 Jan 1970 00:00:00 GMT; domain=markanda.080f53.com; path=/',
      '_ga_E2ETEST0=; expires=Thu, 01 Jan 1970 00:00:00 GMT; domain=markanda.080f53.com; path=/',
    ]);
  });
});

function fakePage(): GtagPage & { scripts: string[] } {
  const scripts: string[] = [];
  return { global: {}, scripts, appendScript: (src) => scripts.push(src) };
}

/** The queued gtag commands as arrays, after checking each was queued as an Arguments object. */
function queuedCommands(page: GtagPage): unknown[][] {
  return (page.global.dataLayer ?? []).map((entry) => {
    expect(Object.prototype.toString.call(entry)).toBe('[object Arguments]');
    return Array.from(entry as ArrayLike<unknown>);
  });
}

describe('createGoogleAnalytics', () => {
  const tabViewed: AnalyticsEvent = { name: 'tab_viewed', tab: 'words' };

  test('touches nothing on the page before start, even when an event is tracked', () => {
    const page = fakePage();

    createGoogleAnalytics('G-TEST123', page).track(tabViewed);

    expect({ global: page.global, scripts: page.scripts }).toEqual({ global: {}, scripts: [] });
  });

  test('start queues the fixed configuration and one page view, then loads gtag.js for the measurement ID', () => {
    const page = fakePage();

    createGoogleAnalytics('G-TEST123', page).start();

    const commands = queuedCommands(page);
    expect(commands.map((command) => command.slice(0, 2))).toEqual([
      ['js', expect.any(Date)],
      ['config', 'G-TEST123'],
      ['event', 'page_view'],
    ]);
    expect(commands[1]?.[2]).toEqual({
      send_page_view: false,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      cookie_domain: 'markanda.080f53.com',
      page_location: 'https://markanda.080f53.com/',
      page_title: 'Markanda',
    });
    expect(page.scripts).toEqual(['https://www.googletagmanager.com/gtag/js?id=G-TEST123']);
  });

  test('hasStarted is false until start runs', () => {
    const analytics = createGoogleAnalytics('G-TEST123', fakePage());
    const beforeStart = analytics.hasStarted();

    analytics.start();

    expect([beforeStart, analytics.hasStarted()]).toEqual([false, true]);
  });

  test('a second start queues and loads nothing more', () => {
    const page = fakePage();
    const analytics = createGoogleAnalytics('G-TEST123', page);

    analytics.start();
    analytics.start();

    expect({ commands: queuedCommands(page).length, scripts: page.scripts.length }).toEqual({ commands: 3, scripts: 1 });
  });

  test('after start, an event is queued with its parameters and without its name among them', () => {
    const page = fakePage();
    const analytics = createGoogleAnalytics('G-TEST123', page);
    analytics.start();

    analytics.track({ name: 'filter_added', type: 'text', source: 'bar', active: '5+' });

    expect(queuedCommands(page).at(-1)).toEqual(['event', 'filter_added', { type: 'text', source: 'bar', active: '5+' }]);
  });

  test('after start, an event with a value outside its labels is dropped', () => {
    const page = fakePage();
    const analytics = createGoogleAnalytics('G-TEST123', page);
    analytics.start();

    analytics.track({ name: 'tab_viewed', tab: 'zqmarktag' } as unknown as AnalyticsEvent);

    expect(queuedCommands(page)).toHaveLength(3);
  });

  test('keeps a queue gtag.js already created', () => {
    const page = fakePage();
    const existingQueue: unknown[] = [];
    page.global.dataLayer = existingQueue;

    createGoogleAnalytics('G-TEST123', page).start();

    expect(page.global.dataLayer).toBe(existingQueue);
  });
});
