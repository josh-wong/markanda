import { lazy, Suspense } from "react";
import type { TabName } from "../tabs";
import { usePhraseFilterDisplay } from "../usePhraseFilterDisplay";
import { PhraseFilterWait } from "./PhraseFilterWait";

const Content = lazy(() =>
  import("./Content").then((module) => ({ default: module.Content })),
);
const Frontmatter = lazy(() =>
  import("./Frontmatter").then((module) => ({ default: module.Frontmatter })),
);
const Hygiene = lazy(() =>
  import("./Hygiene").then((module) => ({ default: module.Hygiene })),
);
const Links = lazy(() =>
  import("./Links").then((module) => ({ default: module.Links })),
);
const NotesList = lazy(() =>
  import("./NotesList").then((module) => ({ default: module.NotesList })),
);
const Overview = lazy(() =>
  import("./Overview").then((module) => ({ default: module.Overview })),
);
const Tags = lazy(() =>
  import("./Tags").then((module) => ({ default: module.Tags })),
);
const Time = lazy(() =>
  import("./Time").then((module) => ({ default: module.Time })),
);
const Words = lazy(() =>
  import("./Words").then((module) => ({ default: module.Words })),
);

/** Renders only the active tab, so a tab nobody opened costs nothing. */
export function ViewPanel({ tab }: { tab: TabName }) {
  const phraseFilterDisplay = usePhraseFilterDisplay();
  if (phraseFilterDisplay !== "count") {
    return <PhraseFilterWait display={phraseFilterDisplay} />;
  }
  return (
    <Suspense fallback={<p role="status">Loading the {tab} view…</p>}>
      <ActiveView tab={tab} />
    </Suspense>
  );
}

function ActiveView({ tab }: { tab: TabName }) {
  switch (tab) {
    case "Overview":
      return <Overview />;
    case "Time":
      return <Time />;
    case "Frontmatter":
      return <Frontmatter />;
    case "Tags":
      return <Tags />;
    case "Words":
      return <Words />;
    case "Links":
      return <Links />;
    case "Content":
      return <Content />;
    case "Hygiene":
      return <Hygiene />;
    case "Notes":
      return <NotesList />;
    default:
      return <p>The {tab} view arrives in a later release.</p>;
  }
}
