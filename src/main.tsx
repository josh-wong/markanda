import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { startAnalyticsIfAllowed } from './analytics';
import { App } from './App';
import { reloadWouldLoseFolder, useAppStore } from './appStore';
import { applyPalette } from './palette';
import { applyThemePreference } from './theme';
import { syncFilterWithUrlHash } from './urlHashSync';
import './styles.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('index.html is missing the #root element.');
}

applyThemePreference(useAppStore.getState().themePreference);
applyPalette(useAppStore.getState().palette);
startAnalyticsIfAllowed(() => reloadWouldLoseFolder(useAppStore.getState()));
syncFilterWithUrlHash();

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
