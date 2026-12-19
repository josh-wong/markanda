import { useAppStore, type PhraseState, type ScanState } from '../appStore';
import { describeFilterChips, isFilterApplied } from '../filtering/filterChips';
import { EMPTY_FILTER } from '../filtering/filterState';
import { useMatchedNotes } from '../useMatchedNotes';
import { AddFilterDialog } from './AddFilterDialog';
import { ViewsDialog } from './ViewsDialog';

/**
 * What the match count area shows. A phrase filter matches no note until its phrases are built, so
 * while they are coming, or after their build failed, a count of 0 would read as a real result.
 * Returns 'count' when the filter has no phrase, and when the scan failed: no phrase build follows
 * a failed scan, and its count of 0 notes is the real one.
 */
export function matchCountDisplay(hasPhraseFilter: boolean, scanStatus: ScanState['status'], phraseStatus: PhraseState['status']): 'count' | 'waiting' | 'failed' {
  if (!hasPhraseFilter || scanStatus === 'failed') {
    return 'count';
  }
  if (phraseStatus === 'failed') {
    return 'failed';
  }
  return phraseStatus === 'ready' ? 'count' : 'waiting';
}

/** The global filter: one chip per choice, the text search, and how many notes remain. */
export function FilterBar() {
  const filter = useAppStore((state) => state.filter);
  const setFilter = useAppStore((state) => state.setFilter);
  const scanStatus = useAppStore((state) => state.scan.status);
  const totalCount = useAppStore((state) => state.scan.noteIndex.noteCount);
  // Counts follow `indexGeneration` through the match, so they grow as batches arrive.
  const matchedCount = useMatchedNotes().ids.size;
  const chips = describeFilterChips(filter);
  const phraseStatus = useAppStore((state) => state.scan.phrases.status);
  const retryPhraseBuild = useAppStore((state) => state.retryPhraseBuild);
  const countDisplay = matchCountDisplay((filter.phrases?.length ?? 0) > 0, scanStatus, phraseStatus);

  return (
    <section aria-label="Filters" className="filter-bar">
      <ul className="filter-chips" aria-label="Applied filters">
        {chips.map((chip) => (
          <li key={chip.id} className="filter-chip">
            {chip.label}
            <button type="button" aria-label={`Remove filter: ${chip.label}`} onClick={() => setFilter(chip.removeFrom(filter), 'bar')}>
              <span aria-hidden="true">×</span>
            </button>
          </li>
        ))}
      </ul>
      <AddFilterDialog />
      <ViewsDialog />
      <input
        type="search"
        className="filter-search"
        aria-label="Search words in notes"
        placeholder="Search words in notes"
        value={filter.text ?? ''}
        onChange={(event) => setFilter({ ...filter, text: event.target.value }, 'bar')}
      />
      <span className="filter-spacer" />
      {/* The count changes on every parsed batch, so a scan would otherwise be announced over and over. */}
      <span role="status" aria-live={scanStatus === 'scanning' ? 'off' : 'polite'} className="match-count">
        {countDisplay === 'count' && (
          <>
            <strong>{matchedCount.toLocaleString('en')}</strong> of {totalCount.toLocaleString('en')} notes match
          </>
        )}
        {countDisplay === 'waiting' && 'Reading notes for the phrase filter'}
        {countDisplay === 'failed' && 'The phrase filter could not be applied, because the notes could not be read again'}
      </span>
      {countDisplay === 'failed' && (
        <button type="button" className="link-button" onClick={retryPhraseBuild}>
          Try again
        </button>
      )}
      {isFilterApplied(filter) && (
        // The file-dates toggle lives on the Time tab and has no chip, so clearing the chips leaves it as it is.
        <button type="button" className="link-button" onClick={() => setFilter({ ...EMPTY_FILTER, includeFileDates: filter.includeFileDates }, 'bar')}>
          Clear all
        </button>
      )}
    </section>
  );
}
