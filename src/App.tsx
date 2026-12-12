import { useAppStore } from './appStore';
import { TAB_NAMES } from './tabs';

export function App() {
  const activeTab = useAppStore((state) => state.activeTab);
  const selectTab = useAppStore((state) => state.selectTab);

  return (
    <>
      <header className="top-bar">
        <h1>Markanda</h1>
      </header>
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
        <h2>{activeTab}</h2>
        <p>No folder is open yet.</p>
      </main>
    </>
  );
}
