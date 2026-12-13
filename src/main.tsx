import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { startAnalyticsIfAllowed } from './analytics';
import { App } from './App';
import { useAppStore } from './appStore';
import { applyThemePreference } from './theme';
import './styles.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('index.html is missing the #root element.');
}

applyThemePreference(useAppStore.getState().themePreference);
startAnalyticsIfAllowed();

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
