import { useEffect } from 'react';
import { useAppStore } from './appStore';
import { FirstRunScreen } from './components/FirstRunScreen';
import { ScanSettingsDialog } from './components/ScanSettingsDialog';
import { preventBrowserFileDrop } from './preventBrowserFileDrop';
import { TAB_NAMES } from './tabs';

export function App() {
  const activeTab = useAppStore((state) => state.activeTab);
  const selectTab = useAppStore((state) => state.selectTab);
  const openedFolder = useAppStore((state) => state.openedFolder);
  const openFolderError = useAppStore((state) => state.openFolderError);

  useEffect(preventBrowserFileDrop, []);

  return (
    <>
      <header className="top-bar">
        <span className="app-title">Markanda</span>
        <ScanSettingsDialog />
      </header>
      {openFolderError && <p role="alert">{openFolderError}</p>}
      {openedFolder ? (
        <>
          <nav aria-label="Views">
            <ul className="tab-list">
              {TAB_NAMES.map((tabName) => (
                <li key={tabName}>
                  <button
                    type="button"
                    aria-current={tabName === activeTab ? 'page' : undefined}
                    onClick={() => selectTab(tabName)}
                  >
                    {tabName}
                  </button>
                </li>
              ))}
            </ul>
          </nav>
          <main>
            <h1>{activeTab}</h1>
            <p>
              Opened {openedFolder.source.rootName}: {openedFolder.files.length} {openedFolder.files.length === 1 ? 'file' : 'files'} to scan.
            </p>
            {openedFolder.files.length === 0 && (
              <p>The folder is empty, or every file sits in an ignored folder. Check the ignore list in Settings.</p>
            )}
          </main>
        </>
      ) : (
        <FirstRunScreen />
      )}
    </>
  );
}
