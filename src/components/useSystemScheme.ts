import { useSyncExternalStore } from 'react';
import type { ColorScheme } from '../theme';

const DARK_SCHEME_QUERY = '(prefers-color-scheme: dark)';

function subscribeToSystemScheme(onChange: () => void): () => void {
  const query = window.matchMedia(DARK_SCHEME_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

function readSystemScheme(): ColorScheme {
  return window.matchMedia(DARK_SCHEME_QUERY).matches ? 'dark' : 'light';
}

/** The operating system's color scheme, kept current when the visitor changes it. */
export function useSystemScheme(): ColorScheme {
  return useSyncExternalStore(subscribeToSystemScheme, readSystemScheme);
}
