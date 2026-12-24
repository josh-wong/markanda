import { BESIDE_FOLDER_HASH, PRIVACY_NOTICE_URL } from '../siteLinks';

interface PrivacyNoticeLinkProps {
  /** For a page with an open folder, which leaving the page would lose. */
  opensInNewTab: boolean;
  /** Marks the link as the current page. */
  isCurrentPage?: boolean;
}

/** The link to the privacy notice. It says so when it opens a new tab. */
export function PrivacyNoticeLink({ opensInNewTab, isCurrentPage = false }: PrivacyNoticeLinkProps) {
  return (
    <a
      href={opensInNewTab ? `${PRIVACY_NOTICE_URL}${BESIDE_FOLDER_HASH}` : PRIVACY_NOTICE_URL}
      aria-current={isCurrentPage ? 'page' : undefined}
      target={opensInNewTab ? '_blank' : undefined}
      rel={opensInNewTab ? 'noopener noreferrer' : undefined}
    >
      {opensInNewTab ? 'Privacy notice (opens in new tab)' : 'Privacy notice'}
    </a>
  );
}
