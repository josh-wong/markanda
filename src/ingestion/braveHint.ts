import { browserLocalStorage } from './scanSettings';

const HINT_DISMISSED_KEY = 'markanda.braveHintDismissed';

interface BraveNavigator extends Navigator {
  brave?: { isBrave(): Promise<boolean> };
}

/** Brave identifies itself only through this async call, not the user agent. */
export async function isBraveBrowser(): Promise<boolean> {
  const brave = (navigator as BraveNavigator).brave;
  return brave ? await brave.isBrave() : false;
}

export function wasBraveHintDismissed(): boolean {
  try {
    return browserLocalStorage()?.getItem(HINT_DISMISSED_KEY) === 'true';
  } catch {
    return false;
  }
}

export function rememberBraveHintDismissed(): void {
  try {
    browserLocalStorage()?.setItem(HINT_DISMISSED_KEY, 'true');
  } catch {
    // The hint then shows again next visit, which is harmless.
  }
}
