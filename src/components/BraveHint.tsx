import { useEffect, useState } from 'react';
import { isBraveBrowser, rememberBraveHintDismissed, wasBraveHintDismissed } from '../ingestion/braveHint';
import { isDirectoryPickerAvailable } from '../ingestion/openFolder';

/** Shown once, and only to Brave users whose browser has removed the directory picker. */
export function BraveHint() {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    void isBraveBrowser().then((isBrave) => {
      if (isCurrent && isBrave && !isDirectoryPickerAvailable() && !wasBraveHintDismissed()) {
        setIsVisible(true);
      }
    });
    return () => {
      isCurrent = false;
    };
  }, []);

  if (!isVisible) {
    return null;
  }

  return (
    <section className="callout" aria-labelledby="brave-hint-title">
      <h2 id="brave-hint-title">Using Brave?</h2>
      <p>
        Brave turns off direct folder access, so Markanda reads your folder through the browser&apos;s folder input
        instead. Everything works, but you pick the folder again on each visit. To keep the folder between visits,
        turn on the &quot;File System Access API&quot; flag at brave://flags/#file-system-access-api and restart Brave.
      </p>
      <button
        type="button"
        onClick={() => {
          rememberBraveHintDismissed();
          setIsVisible(false);
        }}
      >
        Got it
      </button>
    </section>
  );
}
