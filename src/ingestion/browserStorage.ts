export type SettingsStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** Returns undefined where reading `localStorage` throws, as it does when cookies are blocked. */
export function browserLocalStorage(): SettingsStorage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}
