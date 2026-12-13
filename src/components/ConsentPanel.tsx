import { useId, useSyncExternalStore } from 'react';
import {
  chooseAnalytics,
  currentConsentChoice,
  isConsentChoiceStored,
  subscribeToConsentChoice,
  type ConsentChoice,
} from '../analytics';
import { PRIVACY_NOTICE_URL } from '../siteLinks';

function statusText(choice: ConsentChoice | null, isStored: boolean): string {
  if (choice === null) {
    return '';
  }
  const visitOnly = isStored ? '' : ' for this visit only, because your browser blocks storage';
  return choice === 'allowed' ? `Analytics is allowed${visitOnly}.` : `Analytics is off${visitOnly}.`;
}

interface ConsentPanelProps {
  /** Shows the link to the privacy notice. The notice page itself turns it off. */
  linksToNotice?: boolean;
}

/**
 * Asks whether to allow Google Analytics, with Allow and Decline equally prominent. The
 * button for the choice in force is pressed, which is Decline for a visitor whose browser
 * sends an opt-out signal and has not chosen.
 */
export function ConsentPanel({ linksToNotice = true }: ConsentPanelProps) {
  const headingId = useId();
  // Read from analytics.ts rather than kept here, so the first-run panel follows a choice made in Analytics settings.
  const choice = useSyncExternalStore(subscribeToConsentChoice, currentConsentChoice);
  const isStored = useSyncExternalStore(subscribeToConsentChoice, isConsentChoiceStored);

  return (
    <section className="panel consent-panel" aria-labelledby={headingId}>
      <h2 id={headingId}>Help improve Markanda?</h2>
      <p>
        Allow Google Analytics to count anonymous usage: visits, which tabs you open and which kinds of filter you use. It
        never sees your notes, file names, tags or the words you search for. Nothing from Google loads unless you choose
        Allow. You can change this any time from Analytics settings at the bottom of the page.
      </p>
      <div className="consent-actions">
        <button type="button" className="consent-button" aria-pressed={choice === 'allowed'} onClick={() => chooseAnalytics('allowed')}>
          Allow analytics
        </button>
        <button type="button" className="consent-button" aria-pressed={choice === 'declined'} onClick={() => chooseAnalytics('declined')}>
          Decline
        </button>
        {linksToNotice && <a href={PRIVACY_NOTICE_URL}>Privacy notice</a>}
      </div>
      <p role="status">{statusText(choice, isStored)}</p>
      <p className="hint">A Global Privacy Control or Do Not Track signal from your browser counts as Decline.</p>
    </section>
  );
}
