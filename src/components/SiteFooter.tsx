import { useRef, useState } from 'react';
import { isAnalyticsBuild } from '../analytics';
import { PRIVACY_NOTICE_URL, SOURCE_URL } from '../siteLinks';
import { ConsentPanel } from './ConsentPanel';
import { closeOnBackdropClick, DialogHeader } from './DialogHeader';

interface SiteFooterProps {
  /** Marks the privacy notice link as the current page and keeps the panel from linking to it. */
  isOnPrivacyNotice?: boolean;
  /** Makes the panel ask before a decline that would reload the page and close the folder. */
  hasOpenFolder?: boolean;
}

/** The Analytics settings button and the dialog it opens, which holds the consent panel. */
function AnalyticsSettings({ isOnPrivacyNotice, hasOpenFolder }: SiteFooterProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  // A fresh panel on every open reads the choice in force then, not when the page loaded.
  const [openCount, setOpenCount] = useState(0);

  function openDialog() {
    setOpenCount((count) => count + 1);
    dialogRef.current?.showModal();
  }

  return (
    <>
      <button type="button" className="link-button" onClick={openDialog}>
        Analytics settings
      </button>
      <dialog
        ref={dialogRef}
        aria-label="Analytics settings"
          closedby="any"
        onClick={closeOnBackdropClick}
      >
        <DialogHeader dialogRef={dialogRef} />
        <ConsentPanel key={openCount} linksToNotice={!isOnPrivacyNotice} hasOpenFolder={hasOpenFolder} />
      </dialog>
    </>
  );
}

/** The footer on every screen: the source link, plus the privacy notice and Analytics settings in the hosted build. */
export function SiteFooter({ isOnPrivacyNotice = false, hasOpenFolder = false }: SiteFooterProps) {
  return (
    <footer className="site-footer">
      {/* Only the hosted build emits the privacy notice, which describes its analytics. */}
      {isAnalyticsBuild && (
        <>
          <a href={PRIVACY_NOTICE_URL} aria-current={isOnPrivacyNotice ? 'page' : undefined}>
            Privacy notice
          </a>
          <AnalyticsSettings isOnPrivacyNotice={isOnPrivacyNotice} hasOpenFolder={hasOpenFolder} />
        </>
      )}
      <a href={SOURCE_URL}>Source on GitHub</a>
    </footer>
  );
}
