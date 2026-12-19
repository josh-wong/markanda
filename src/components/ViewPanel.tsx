import type { TabName } from '../tabs';
import { usePhraseFilterDisplay } from '../usePhraseFilterDisplay';
import { Content } from './Content';
import { Frontmatter } from './Frontmatter';
import { Hygiene } from './Hygiene';
import { Links } from './Links';
import { NotesList } from './NotesList';
import { Overview } from './Overview';
import { PhraseFilterWait } from './PhraseFilterWait';
import { Tags } from './Tags';
import { Time } from './Time';
import { Words } from './Words';

/** Renders only the active tab, so a tab nobody opened costs nothing. */
export function ViewPanel({ tab }: { tab: TabName }) {
  const phraseFilterDisplay = usePhraseFilterDisplay();
  if (phraseFilterDisplay !== 'count') {
    return <PhraseFilterWait display={phraseFilterDisplay} />;
  }
  switch (tab) {
    case 'Overview':
      return <Overview />;
    case 'Time':
      return <Time />;
    case 'Frontmatter':
      return <Frontmatter />;
    case 'Tags':
      return <Tags />;
    case 'Words':
      return <Words />;
    case 'Links':
      return <Links />;
    case 'Content':
      return <Content />;
    case 'Hygiene':
      return <Hygiene />;
    case 'Notes':
      return <NotesList />;
    default:
      return <p>The {tab} view arrives in a later release.</p>;
  }
}
