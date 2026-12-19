import { lazy, Suspense } from 'react';
import type { TabName } from '../tabs';
import { usePhraseFilterDisplay } from '../usePhraseFilterDisplay';
import { PhraseFilterWait } from './PhraseFilterWait';
import { ViewErrorBoundary } from './ViewErrorBoundary';

const viewLoaders = {
  Content: () => import('./Content').then((module) => ({ default: module.Content })),
  Frontmatter: () => import('./Frontmatter').then((module) => ({ default: module.Frontmatter })),
  Hygiene: () => import('./Hygiene').then((module) => ({ default: module.Hygiene })),
  Links: () => import('./Links').then((module) => ({ default: module.Links })),
  Notes: () => import('./NotesList').then((module) => ({ default: module.NotesList })),
  Overview: () => import('./Overview').then((module) => ({ default: module.Overview })),
  Tags: () => import('./Tags').then((module) => ({ default: module.Tags })),
  Time: () => import('./Time').then((module) => ({ default: module.Time })),
  Words: () => import('./Words').then((module) => ({ default: module.Words })),
};

function createLazyViews() {
  return {
    Content: lazy(viewLoaders.Content),
    Frontmatter: lazy(viewLoaders.Frontmatter),
    Hygiene: lazy(viewLoaders.Hygiene),
    Links: lazy(viewLoaders.Links),
    Notes: lazy(viewLoaders.Notes),
    Overview: lazy(viewLoaders.Overview),
    Tags: lazy(viewLoaders.Tags),
    Time: lazy(viewLoaders.Time),
    Words: lazy(viewLoaders.Words),
  };
}

// lazy() caches a rejected import for good, so a retry needs fresh components.
let lazyViews = createLazyViews();

// Overview is the first view after a scan. Fetching it now keeps it off the scan's critical path.
viewLoaders.Overview().catch(() => {});

/** Renders only the active tab, so a tab nobody opened costs nothing. */
export function ViewPanel({ tab }: { tab: TabName }) {
  const phraseFilterDisplay = usePhraseFilterDisplay();
  if (phraseFilterDisplay !== 'count') {
    return <PhraseFilterWait display={phraseFilterDisplay} />;
  }
  return (
    // Keyed by tab so a failure in one view doesn't block the others.
    <ViewErrorBoundary key={tab} onRetry={() => (lazyViews = createLazyViews())}>
      <Suspense fallback={<p role="status">Loading the {tab} view…</p>}>
        <ActiveView tab={tab} />
      </Suspense>
    </ViewErrorBoundary>
  );
}

function ActiveView({ tab }: { tab: TabName }) {
  switch (tab) {
    case 'Overview':
      return <lazyViews.Overview />;
    case 'Time':
      return <lazyViews.Time />;
    case 'Frontmatter':
      return <lazyViews.Frontmatter />;
    case 'Tags':
      return <lazyViews.Tags />;
    case 'Words':
      return <lazyViews.Words />;
    case 'Links':
      return <lazyViews.Links />;
    case 'Content':
      return <lazyViews.Content />;
    case 'Hygiene':
      return <lazyViews.Hygiene />;
    case 'Notes':
      return <lazyViews.Notes />;
    default:
      return <p>The {tab} view arrives in a later release.</p>;
  }
}
