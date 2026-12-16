import type { TabName } from '../tabs';
import { Frontmatter } from './Frontmatter';
import { Links } from './Links';
import { NotesList } from './NotesList';
import { Overview } from './Overview';
import { Tags } from './Tags';
import { Time } from './Time';
import { Words } from './Words';

/** Renders only the active tab, so a tab nobody opened costs nothing. */
export function ViewPanel({ tab }: { tab: TabName }) {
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
    case 'Notes':
      return <NotesList />;
    default:
      return <p>The {tab} view arrives in a later release.</p>;
  }
}
