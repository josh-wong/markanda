import { browserLocalStorage } from './browserStorage';

const HINT_DISMISSED_KEY = 'markanda.braveHintDismissed';

interface BraveNavigator extends Navigator {
  brave?: { isBrave(): Promise<boolean> };
}

/**
 * Brave identifies itself only through this async call, not the user agent.
 * Returns false when the call is missing or rejects, so the hint stays hidden.
 */
export async function isBraveBrowser(): Promise<boolean> {
  const brave = (navigator as BraveNavigator).brave;
  if (!brave) {
    return false;
  }
  try {
    return await brave.isBrave();
  } catch {
    return false;
  }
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
