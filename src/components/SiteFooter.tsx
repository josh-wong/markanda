import { useRef, useState } from 'react';
import { isAnalyticsBuild } from '../analytics';
import { SOURCE_URL } from '../siteLinks';
import { ConsentPanel } from './ConsentPanel';
import { backdropCloseProps, DialogHeader } from './DialogHeader';
import { PrivacyNoticeLink } from './PrivacyNoticeLink';

interface SiteFooterProps {
  /** Offers Analytics settings and the source link in place of the privacy notice link. */
  isOnPrivacyNotice?: boolean;
  /** Opens the privacy notice in a new tab, because leaving the page would lose the folder. */
  hasOpenFolder?: boolean;
}

/** The Analytics settings button and the dialog it opens, which holds the consent panel. */
function AnalyticsSettings() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  // Each close discards the panel, so an unanswered reload confirmation doesn't wait in a closed dialog.
  const [closeCount, setCloseCount] = useState(0);

  return (
    <>
      <button type="button" className="link-button" onClick={() => dialogRef.current?.showModal()}>
        Analytics settings
      </button>
      <dialog
        ref={dialogRef}
        aria-label="Analytics settings"
        closedby="any"
        onClose={() => setCloseCount((count) => count + 1)}
        {...backdropCloseProps}
      >
        <DialogHeader dialogRef={dialogRef} />
        <ConsentPanel key={closeCount} placement="notice" />
      </dialog>
    </>
  );
}

/**
 * The footer of the first screen and the privacy notice. The first screen's holds the notice link, and is
 * empty in the offline build. The notice's holds the source link and, in the hosted build, Analytics settings.
 */
export function SiteFooter({ isOnPrivacyNotice = false, hasOpenFolder = false }: SiteFooterProps) {
  // The offline build has neither the notice nor analytics, so the app's footer would be empty.
  if (!isAnalyticsBuild && !isOnPrivacyNotice) {
    return null;
  }
  return (
    <footer className="site-footer">
      {/* Only the hosted build emits the privacy notice, which describes its analytics. */}
      {isAnalyticsBuild && !isOnPrivacyNotice && <PrivacyNoticeLink opensInNewTab={hasOpenFolder} />}
      {isAnalyticsBuild && isOnPrivacyNotice && <AnalyticsSettings />}
      {/* The app's header carries this link; the privacy notice page has no header, so the footer does. */}
      {isOnPrivacyNotice && <a href={SOURCE_URL}>Source on GitHub</a>}
    </footer>
  );
}
