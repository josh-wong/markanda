import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { SiteFooter } from './components/SiteFooter';
import { browserLocalStorage } from './ingestion/browserStorage';
import { applyPalette, loadPalette } from './palette';
import { BESIDE_FOLDER_HASH } from './siteLinks';
import { applyThemePreference, loadThemePreference } from './theme';
import './styles.css';

// The notice is static HTML in privacy.html. Only the footer is React, so the Analytics
// settings dialog works here too. This page never calls startAnalyticsIfAllowed, so it
// records a choice but loads no Google code.

const footerRoot = document.getElementById('footer-root');
if (!footerRoot) {
  throw new Error('privacy.html is missing the #footer-root element.');
}

// public/theme-init.js already set these before first paint. This is the fallback if that script is blocked or fails to load.
applyThemePreference(loadThemePreference(browserLocalStorage()));
applyPalette(loadPalette(browserLocalStorage()));

const backToApp = document.getElementById('back-to-app');
if (backToApp && window.location.hash === BESIDE_FOLDER_HASH) {
  backToApp.textContent = 'Your folder is still open in the other tab. Close this tab to return.';
}

createRoot(footerRoot).render(
  <StrictMode>
    <SiteFooter isOnPrivacyNotice />
  </StrictMode>,
);
