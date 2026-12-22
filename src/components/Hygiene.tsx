import { useAppStore } from '../appStore';
import { HYGIENE_LABELS, LONG_FROM_WORDS, STUB_BELOW_WORDS, type HygieneFlag } from '../filtering/hygiene';
import { SHOWN_HYGIENE_NOTES, type HygieneGroup } from '../filtering/hygieneSummary';
import { formatCount } from '../formatting/formatNumbers';
import { useMatchedNotes } from '../useMatchedNotes';
import { LinkPanel, MoreRows, NoteButton, pluralize } from './LinkParts';

const HYGIENE_HINTS: Record<HygieneFlag, string> = {
  stub: `Notes with fewer than ${formatCount(STUB_BELOW_WORDS)} words of prose (code blocks don't count), empty notes included.`,
  long: `Notes with ${formatCount(LONG_FROM_WORDS)} words or more.`,
  'duplicate-title': 'Notes that share a title with another note in the opened folder, whatever the case. Notes titled only by their file name are skipped.',
  'no-frontmatter': 'Notes that start with no frontmatter block.',
  'invalid-frontmatter': 'Notes whose frontmatter could not be read, so its fields are missing from the other views.',
};

function HygieneList({ group }: { group: HygieneGroup }) {
  const filter = useAppStore((state) => state.filter);
  const setFilter = useAppStore((state) => state.setFilter);
  const selectTab = useAppStore((state) => state.selectTab);
  const label = HYGIENE_LABELS[group.flag];

  function showInNotes() {
    setFilter({ ...filter, hygiene: group.flag }, 'chart');
    selectTab('Notes');
  }

  return (
    <LinkPanel id={`hygiene-${group.flag}-title`} title={`${label} (${formatCount(group.noteCount)})`} hint={HYGIENE_HINTS[group.flag]}>
      <ul className="link-list">
        {group.notes.map((note) => (
          <li key={note.path} className="value-name"><NoteButton path={note.path} title={note.title} /></li>
        ))}
      </ul>
      <MoreRows total={group.noteCount} shown={group.notes.length} limit={SHOWN_HYGIENE_NOTES} />
      <button type="button" onClick={showInNotes}>
        Show {pluralize(group.noteCount, 'note')} in the Notes list
      </button>
    </LinkPanel>
  );
}

/** Notes that need attention: stubs, very long notes, duplicate titles and frontmatter problems (V8). */
export function Hygiene() {
  const filterEngine = useAppStore((state) => state.scan.filterEngine);
  // Counting under the active hygiene flag would zero every other group after "Show in Notes".
  const matched = useMatchedNotes('hygiene');
  const { groups } = filterEngine.aggregate('hygieneSummary', matched);
  const hygieneFilterActive = useAppStore((state) => state.filter.hygiene !== undefined);
  const groupsWithNotes = groups.filter((group) => group.noteCount > 0);
  const cleanLabels = groups.filter((group) => group.noteCount === 0).map((group) => HYGIENE_LABELS[group.flag]);

  return (
    <>
      {hygieneFilterActive && (
        <p className="hint">The hygiene filter in the filter bar applies to the Notes list, not here, so every group is counted.</p>
      )}
      {matched.ids.size === 0 ? (
        <p>No notes match the filter.</p>
      ) : (
        <>
          {groupsWithNotes.map((group) => <HygieneList key={group.flag} group={group} />)}
          {cleanLabels.length === groups.length && <p>No matching note has any of these problems: {cleanLabels.join(', ')}.</p>}
          {cleanLabels.length > 0 && cleanLabels.length < groups.length && (
            <p className="hint">
              No matching note has {cleanLabels.length === 1 ? 'this problem' : 'these problems'}: {cleanLabels.join(', ')}.
            </p>
          )}
        </>
      )}
    </>
  );
}
