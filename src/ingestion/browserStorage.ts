export type SettingsStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** Returns undefined where reading `localStorage` throws, as it does when cookies are blocked. */
export function browserLocalStorage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}
