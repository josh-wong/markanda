import { useEffect, useId, useState, useSyncExternalStore } from 'react';
import {
  chooseAnalytics,
  currentConsentChoice,
  declineReloadsPage,
  isConsentChoiceStored,
  subscribeToConsentChoice,
  type ConsentChoice,
} from '../analytics';
import { PrivacyNoticeLink } from './PrivacyNoticeLink';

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
  /** Keeps the folder open: the privacy link opens a new tab, and a decline that would reload the page asks first. */
  hasOpenFolder?: boolean;
  /** Told when the panel starts or stops waiting for an answer to the reload confirmation. */
  onConfirmingDeclineChange?: (isConfirmingDecline: boolean) => void;
}

/**
 * Asks whether to allow Google Analytics, with Allow and Decline equally prominent. The
 * button for the choice in force is pressed, which is Decline for a visitor whose browser
 * sends an opt-out signal and has not chosen.
 */
export function ConsentPanel({ linksToNotice = true, hasOpenFolder = false, onConfirmingDeclineChange }: ConsentPanelProps) {
  const headingId = useId();
  // Read from analytics.ts rather than kept here, so the first-run panel follows a choice made in Analytics settings.
  const choice = useSyncExternalStore(subscribeToConsentChoice, currentConsentChoice);
  const isStored = useSyncExternalStore(subscribeToConsentChoice, isConsentChoiceStored);
  const [isConfirmingDecline, setIsConfirmingDecline] = useState(false);

  // Another tab can decline while the confirmation is on screen, which leaves nothing to confirm.
  if (isConfirmingDecline && choice === 'declined') {
    setIsConfirmingDecline(false);
  }

  useEffect(() => {
    onConfirmingDeclineChange?.(isConfirmingDecline);
  }, [isConfirmingDecline, onConfirmingDeclineChange]);

  // A failed read leaves no folder to lose, so a decline still waiting for its answer goes ahead.
  useEffect(() => {
    if (isConfirmingDecline && !hasOpenFolder) {
      chooseAnalytics('declined');
    }
  }, [isConfirmingDecline, hasOpenFolder]);

  function allow() {
    setIsConfirmingDecline(false);
    chooseAnalytics('allowed');
  }

  function decline() {
    if (hasOpenFolder && declineReloadsPage()) {
      // Analytics may already be off, by a choice in another tab, and a reload would close the folder for nothing.
      if (choice !== 'declined') {
        setIsConfirmingDecline(true);
      }
      return;
    }
    chooseAnalytics('declined');
  }

  return (
    <section className="panel consent-panel" aria-labelledby={headingId}>
      <h2 id={headingId}>Help improve Markanda?</h2>
      <p>
        Allow Google Analytics to count anonymous usage: visits, which tabs you open and which kinds of filter you use. It
        never sees your notes, file names, tags or the words you search for. Nothing from Google loads unless you choose
        Allow. You can change this any time from Analytics settings at the bottom of the page.
      </p>
      <div className="consent-actions">
        <button type="button" className="consent-button" aria-pressed={choice === 'allowed'} onClick={allow}>
          Allow analytics
        </button>
        <button type="button" className="consent-button" aria-pressed={choice === 'declined'} onClick={decline}>
          Decline
        </button>
        {linksToNotice && <PrivacyNoticeLink opensInNewTab={hasOpenFolder} />}
      </div>
      {isConfirmingDecline && (
        <>
          <p role="alert">
            Turning analytics off reloads the page so no Google code stays in memory. The open folder closes, and you'll
            need to open it again.
          </p>
          <div className="consent-actions">
            <button type="button" className="consent-button" onClick={() => chooseAnalytics('declined')}>
              Decline and reload
            </button>
            <button type="button" className="consent-button" onClick={() => setIsConfirmingDecline(false)}>
              Cancel
            </button>
          </div>
        </>
      )}
      <p role="status">{statusText(choice, isStored)}</p>
      <p className="hint">A Global Privacy Control or Do Not Track signal from your browser counts as Decline.</p>
    </section>
  );
}
