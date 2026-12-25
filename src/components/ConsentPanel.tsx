import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import {
  chooseAnalytics,
  currentConsentChoice,
  declineReloadsPage,
  isConsentChoiceStored,
  subscribeToConsentChoice,
  type ConsentChoice,
} from '../analytics';
import { PrivacyNoticeLink } from './PrivacyNoticeLink';
import { useConsentBannerPinning } from './useConsentBannerPinning';

function statusText(choice: ConsentChoice | null, isStored: boolean): string {
  if (choice === null) {
    return '';
  }
  const visitOnly = isStored ? '' : ' for this visit only, because your browser blocks storage';
  return choice === 'allowed' ? `Analytics is allowed${visitOnly}.` : `Analytics is off${visitOnly}.`;
}

interface ConsentPanelProps {
  /**
   * Where the panel sits. In Settings it takes the section's heading. On the first screen it is a short
   * banner that closes after a choice. On the privacy notice it leaves out the link to the notice.
   */
  placement: 'first-run' | 'settings' | 'notice';
  /** Keeps the folder open: the privacy link opens a new tab, and a decline that would reload the page asks first. */
  hasOpenFolder?: boolean;
  /** Keeps edits not yet saved in Settings the same way an open folder is kept. */
  hasUnsavedSettings?: boolean;
  /** Told when the panel starts or stops waiting for an answer to the reload confirmation. */
  onConfirmingDeclineChange?: (isConfirmingDecline: boolean) => void;
  /** Told when the first-run banner closes on a choice while focus is inside it, which drops the focus. */
  onBannerClosedWithFocus?: () => void;
}

/**
 * Asks whether to allow Google Analytics, with Allow and Decline equally prominent. The
 * button for the choice in force is pressed, which is Decline for a visitor whose browser
 * sends an opt-out signal and has not chosen. On the first screen only the announcement of
 * the choice is left once there is one, shown on screen only if the choice could not be stored.
 */
export function ConsentPanel({
  placement,
  hasOpenFolder = false,
  hasUnsavedSettings = false,
  onConfirmingDeclineChange,
  onBannerClosedWithFocus,
}: ConsentPanelProps) {
  const headingId = useId();
  const wouldLoseWorkOnLeave = hasOpenFolder || hasUnsavedSettings;
  // Settings lists this among its other h3 sections.
  const Heading = placement === 'settings' ? 'h3' : 'h2';
  // Read from analytics.ts rather than kept here, so the first-run panel follows a choice made in Settings or in another tab.
  const choice = useSyncExternalStore(subscribeToConsentChoice, currentConsentChoice);
  const isStored = useSyncExternalStore(subscribeToConsentChoice, isConsentChoiceStored);
  const [isConfirmingDecline, setIsConfirmingDecline] = useState(false);
  const { bannerRef, isPinned } = useConsentBannerPinning();
  const confirmationButtonsRef = useRef<HTMLDivElement>(null);
  const closedWithFocusRef = useRef(false);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const declineButtonRef = useRef<HTMLButtonElement>(null);
  // A choice that will be asked for again is worth showing to everyone, not only announcing.
  const isForThisVisitOnly = choice !== null && !isStored;

  // The banner can be answered from anywhere on the page, but this notice sits under the header.
  useEffect(() => {
    if (isForThisVisitOnly) {
      statusRef.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [isForThisVisitOnly]);

  // React runs this cleanup while the banner is still in the page, the last moment to see where focus is.
  const sectionRef = useCallback(
    (banner: HTMLElement) => {
      const stopPinning = bannerRef(banner);
      return () => {
        closedWithFocusRef.current = banner.contains(document.activeElement);
        stopPinning();
      };
    },
    [bannerRef],
  );

  // Watches the choice rather than the buttons, so a choice made in another tab counts too.
  useEffect(() => {
    if (choice === null || !closedWithFocusRef.current) return;
    closedWithFocusRef.current = false;
    onBannerClosedWithFocus?.();
  }, [choice, onBannerClosedWithFocus]);

  // The confirmation opens below the button that asked for it. It can also make the banner too tall
  // to pin, which moves it under the header, so this looks for it again when that changes.
  useEffect(() => {
    confirmationButtonsRef.current?.scrollIntoView({ block: 'nearest' });
  }, [isConfirmingDecline, isPinned]);

  // A newer choice, from either panel or another tab, replaces a decline still waiting for its answer.
  useEffect(() => subscribeToConsentChoice(() => setIsConfirmingDecline(false)), []);

  useEffect(() => {
    onConfirmingDeclineChange?.(isConfirmingDecline);
  }, [isConfirmingDecline, onConfirmingDeclineChange]);

  function decline() {
    if (wouldLoseWorkOnLeave && declineReloadsPage()) {
      // Analytics may already be off, by a choice in another tab, and a reload would lose work for nothing.
      if (choice !== 'declined') {
        setIsConfirmingDecline(true);
      }
      return;
    }
    chooseAnalytics('declined');
  }

  function cancelDecline() {
    setIsConfirmingDecline(false);
    declineButtonRef.current?.focus();
  }

  const actions = (
    <div className="consent-actions">
      <button type="button" className="consent-button" aria-pressed={choice === 'allowed'} onClick={() => chooseAnalytics('allowed')}>
        Allow analytics
      </button>
      <button
        ref={declineButtonRef}
        type="button"
        className="consent-button"
        aria-pressed={choice === 'declined'}
        onClick={decline}
      >
        Decline
      </button>
      {placement !== 'notice' && <PrivacyNoticeLink opensInNewTab={wouldLoseWorkOnLeave} />}
    </div>
  );

  const declineConfirmation = isConfirmingDecline && (
    <>
      <p role="alert">
        Turning analytics off reloads the page so no Google code stays in memory.
        {/* A read can fail while this waits, which leaves no folder to lose. */}
        {hasOpenFolder && " You'll need to open your folder again."}
        {hasUnsavedSettings && ' Unsaved changes in Settings will be lost.'}
      </p>
      <div ref={confirmationButtonsRef} className="consent-actions decline-confirmation">
        <button type="button" className="consent-button" onClick={() => chooseAnalytics('declined')}>
          Decline and reload
        </button>
        <button type="button" className="consent-button" onClick={cancelDecline}>
          {/* With no choice in force, analytics is already off, such as after another tab cleared storage. */}
          {choice === 'allowed' ? 'Keep analytics on' : 'Don’t reload'}
        </button>
      </div>
    </>
  );

  if (placement === 'first-run') {
    return (
      <>
        {choice === null && (
          <section
            ref={sectionRef}
            className={isPinned ? 'consent-banner consent-banner-pinned' : 'consent-banner'}
            aria-labelledby={headingId}
          >
            <div className="consent-banner-content">
              <Heading id={headingId}>Help improve Markanda?</Heading>
              <p>
                No analytics are collected unless you choose Allow, which lets Google Analytics count anonymous usage,
                such as visits, tabs and kinds of filter used, never your notes, file names, tags or search words. You can
                change this any time in Settings.
              </p>
              {actions}
              {declineConfirmation}
            </div>
          </section>
        )}
        {/* Outside the banner, so the choice is still announced after the banner closes. */}
        <p ref={statusRef} role="status" className={isForThisVisitOnly ? 'consent-visit-notice' : 'visually-hidden'}>
          {statusText(choice, isStored)}
        </p>
      </>
    );
  }

  return (
    <section className="panel consent-panel" aria-labelledby={headingId}>
      <Heading id={headingId}>{placement === 'settings' ? 'Privacy and analytics' : 'Help improve Markanda?'}</Heading>
      <p>
        Allow Google Analytics to count anonymous usage, such as visits, which tabs you open and which kinds of filter you use. It
        never sees your notes, file names, tags or the words you search for. Nothing from Google loads unless you choose
        Allow.
      </p>
      {actions}
      {declineConfirmation}
      <p role="status">{statusText(choice, isStored)}</p>
      <p className="hint">
        {placement === 'settings' && 'Allow and Decline apply at once and are not undone by Cancel. '}A Global Privacy
        Control or Do Not Track signal from your browser counts as Decline.
      </p>
    </section>
  );
}
