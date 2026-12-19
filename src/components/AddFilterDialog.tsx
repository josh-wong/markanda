import { useMemo, useRef, useState, type FormEvent } from 'react';
import { selectReadyPhraseIndex, useAppStore } from '../appStore';
import {
  addFolder,
  addFrontmatterPresence,
  addFrontmatterValue,
  addTag,
  withDateRange,
  withWordRange,
} from '../filtering/filterEdits';
import { withoutFacet, type Facet, type FilterState } from '../filtering/filterState';
import { usePhraseFilterDisplay } from '../usePhraseFilterDisplay';
import { describeScalar, scalarKey, type FrontmatterScalar } from '../indexing/frontmatterValues';
import { FacetList, type FacetOption } from './FacetList';
import { PhraseFilterWait } from './PhraseFilterWait';

const FACET_CHOICES = [
  { id: 'folder', label: 'Folder' },
  { id: 'tag', label: 'Tag' },
  { id: 'frontmatter', label: 'Frontmatter' },
  { id: 'date', label: 'Date range' },
  { id: 'words', label: 'Word count' },
] as const;
type FacetChoice = (typeof FACET_CHOICES)[number]['id'];

const HAS_VALUE_OPTION_ID = 'presence:exists';
const MISSING_OPTION_ID = 'presence:missing';

/** The "Add filter" button and the modal dialog that builds one filter choice. */
export function AddFilterDialog() {
  const [isOpen, setIsOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);

  function openDialog() {
    setIsOpen(true);
    dialogRef.current?.showModal();
  }

  function closeDialog() {
    dialogRef.current?.close();
  }

  return (
    <>
      <button type="button" className="add-filter-button" onClick={openDialog}>
        + Add filter
      </button>
      <dialog ref={dialogRef} aria-labelledby="add-filter-title" onClose={() => setIsOpen(false)}>
        {/* Mounted only while open, so every visit starts on a fresh form. */}
        {isOpen && <AddFilterForm onDone={closeDialog} />}
      </dialog>
    </>
  );
}

function AddFilterForm({ onDone }: { onDone: () => void }) {
  const [facetChoice, setFacetChoice] = useState<FacetChoice>('folder');
  const phraseFilterDisplay = usePhraseFilterDisplay();
  // Folder, tag and frontmatter choices are listed from the match, which is empty until the phrases are built.
  const listsChoicesFromMatch = facetChoice === 'folder' || facetChoice === 'tag' || facetChoice === 'frontmatter';
  const showsPhraseFilterWait = listsChoicesFromMatch && phraseFilterDisplay !== 'count';

  return (
    <div className="add-filter-form">
      <h2 id="add-filter-title">Add filter</h2>
      <label>
        Filter by
        <select value={facetChoice} onChange={(event) => setFacetChoice(event.target.value as FacetChoice)}>
          {FACET_CHOICES.map((choice) => (
            <option key={choice.id} value={choice.id}>
              {choice.label}
            </option>
          ))}
        </select>
      </label>
      {showsPhraseFilterWait && <PhraseFilterWait display={phraseFilterDisplay} />}
      {!showsPhraseFilterWait && facetChoice === 'folder' && <FolderChoice onDone={onDone} />}
      {!showsPhraseFilterWait && facetChoice === 'tag' && <TagChoice onDone={onDone} />}
      {!showsPhraseFilterWait && facetChoice === 'frontmatter' && <FrontmatterChoice onDone={onDone} />}
      {facetChoice === 'date' && <DateChoice onDone={onDone} />}
      {facetChoice === 'words' && <WordsChoice onDone={onDone} />}
      <div className="dialog-actions">
        <button type="button" onClick={onDone}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/** Counts show what each choice would leave, so they ignore the filter's own entry for that facet. */
function useFacetMatch(facet: Facet) {
  const filterEngine = useAppStore((state) => state.scan.filterEngine);
  const indexGeneration = useAppStore((state) => state.scan.indexGeneration);
  const filter = useAppStore((state) => state.filter);
  const phraseIndex = useAppStore(selectReadyPhraseIndex);
  // A `{ fmKey }` facet is a new object every render, so the memo keys on its text.
  const facetId = typeof facet === 'object' ? `fm:${facet.fmKey}` : facet;
  // The index changes in place during a scan, so only the generation tells the dialog to count again.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => ({ filterEngine, matched: filterEngine.match(withoutFacet(filter, facet)) }), [filterEngine, indexGeneration, phraseIndex, filter, facetId]);
}

function useApplyFilter(onDone: () => void): (change: (filter: FilterState) => FilterState) => void {
  const setFilter = useAppStore((state) => state.setFilter);
  return (change) => {
    setFilter(change(useAppStore.getState().filter), 'bar');
    onDone();
  };
}

function FolderChoice({ onDone }: { onDone: () => void }) {
  const { filterEngine, matched } = useFacetMatch('folders');
  const applyFilter = useApplyFilter(onDone);
  const options = useMemo(
    () => filterEngine.aggregate('folderCounts', matched).map(({ folder, noteCount }) => ({ id: folder, label: folder, noteCount })),
    [filterEngine, matched],
  );
  return <FacetList searchLabel="Search folders" options={options} onChoose={(folder) => applyFilter((filter) => addFolder(filter, folder))} />;
}

function TagChoice({ onDone }: { onDone: () => void }) {
  const { filterEngine, matched } = useFacetMatch('tags');
  const applyFilter = useApplyFilter(onDone);
  // A filter holds one tag mode, so the box starts on the current one instead of silently changing it.
  const [mustHaveEveryTag, setMustHaveEveryTag] = useState(() => useAppStore.getState().filter.tags.mode === 'all');
  const options = useMemo(
    () => filterEngine.aggregate('tagCounts', matched).map(({ tag, noteCount }) => ({ id: tag, label: tag, noteCount })),
    [filterEngine, matched],
  );
  return (
    <>
      <label className="checkbox-label">
        <input type="checkbox" checked={mustHaveEveryTag} onChange={(event) => setMustHaveEveryTag(event.target.checked)} />
        Notes must have every chosen tag
      </label>
      <FacetList
        searchLabel="Search tags"
        options={options}
        onChoose={(tag) => applyFilter((filter) => addTag(filter, tag, mustHaveEveryTag ? 'all' : 'any'))}
      />
    </>
  );
}

function FrontmatterChoice({ onDone }: { onDone: () => void }) {
  const [chosenKey, setChosenKey] = useState<string | null>(null);
  return chosenKey === null ? (
    <FrontmatterKeyChoice onChooseKey={setChosenKey} />
  ) : (
    <FrontmatterValueChoice key={chosenKey} frontmatterKey={chosenKey} onBack={() => setChosenKey(null)} onDone={onDone} />
  );
}

function FrontmatterKeyChoice({ onChooseKey }: { onChooseKey: (key: string) => void }) {
  const filterEngine = useAppStore((state) => state.scan.filterEngine);
  const indexGeneration = useAppStore((state) => state.scan.indexGeneration);
  const filter = useAppStore((state) => state.filter);
  const phraseIndex = useAppStore(selectReadyPhraseIndex);
  const options = useMemo(
    () =>
      filterEngine
        .aggregate('frontmatterKeyCounts', filterEngine.match(filter))
        .map(({ key, noteCount }) => ({ id: key, label: key, noteCount })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filterEngine, indexGeneration, phraseIndex, filter],
  );
  return <FacetList searchLabel="Search frontmatter keys" options={options} onChoose={onChooseKey} />;
}

interface FrontmatterValueChoiceProps {
  frontmatterKey: string;
  onBack: () => void;
  onDone: () => void;
}

function FrontmatterValueChoice({ frontmatterKey, onBack, onDone }: FrontmatterValueChoiceProps) {
  const { filterEngine, matched } = useFacetMatch({ fmKey: frontmatterKey });
  const applyFilter = useApplyFilter(onDone);
  const { options, valuesById } = useMemo(() => {
    const valueCounts = filterEngine.frontmatterValueCounts(frontmatterKey, matched);
    const valuesById = new Map<string, FrontmatterScalar>();
    const valueOptions: FacetOption[] = valueCounts.map(({ value, noteCount }) => {
      const id = `value:${scalarKey(value)}`;
      valuesById.set(id, value);
      return { id, label: describeScalar(value), noteCount };
    });
    const keyCount = filterEngine.aggregate('frontmatterKeyCounts', matched).find((entry) => entry.key === frontmatterKey)?.noteCount ?? 0;
    const options = [
      { id: HAS_VALUE_OPTION_ID, label: 'Has any value', noteCount: keyCount },
      { id: MISSING_OPTION_ID, label: 'Is missing', noteCount: matched.ids.size - keyCount },
      ...valueOptions,
    ];
    return { options, valuesById };
  }, [filterEngine, matched, frontmatterKey]);

  function choose(optionId: string) {
    if (optionId === HAS_VALUE_OPTION_ID || optionId === MISSING_OPTION_ID) {
      const op = optionId === HAS_VALUE_OPTION_ID ? 'exists' : 'missing';
      applyFilter((filter) => addFrontmatterPresence(filter, frontmatterKey, op));
      return;
    }
    const value = valuesById.get(optionId) as FrontmatterScalar;
    applyFilter((filter) => addFrontmatterValue(filter, frontmatterKey, value));
  }

  return (
    <>
      <p className="facet-key-heading">
        Key: <strong>{frontmatterKey}</strong>{' '}
        <button type="button" className="link-button" onClick={onBack}>
          Choose another key
        </button>
      </p>
      <FacetList searchLabel={`Search values of ${frontmatterKey}`} options={options} onChoose={choose} />
    </>
  );
}

function DateChoice({ onDone }: { onDone: () => void }) {
  const applyFilter = useApplyFilter(onDone);
  const [field, setField] = useState<'created' | 'modified'>('modified');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  function submit(event: FormEvent) {
    event.preventDefault();
    applyFilter((filter) => withDateRange(filter, field, from, to));
  }

  return (
    <form onSubmit={submit} className="range-form">
      <label>
        Date
        <select value={field} onChange={(event) => setField(event.target.value as 'created' | 'modified')}>
          <option value="modified">Modified</option>
          <option value="created">Created</option>
        </select>
      </label>
      {field === 'created' && <p>Created counts only dates from frontmatter or the file name. Notes dated by their file are left out.</p>}
      <label>
        From
        <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
      </label>
      <label>
        To
        <input type="date" value={to} onChange={(event) => setTo(event.target.value)} />
      </label>
      <button type="submit" className="primary-button">
        Apply
      </button>
    </form>
  );
}

function WordsChoice({ onDone }: { onDone: () => void }) {
  const applyFilter = useApplyFilter(onDone);
  const [min, setMin] = useState('');
  const [max, setMax] = useState('');

  function submit(event: FormEvent) {
    event.preventDefault();
    applyFilter((filter) => withWordRange(filter, min, max));
  }

  return (
    <form onSubmit={submit} className="range-form">
      <label>
        At least (words)
        <input type="number" min={0} inputMode="numeric" value={min} onChange={(event) => setMin(event.target.value)} />
      </label>
      <label>
        At most (words)
        <input type="number" min={0} inputMode="numeric" value={max} onChange={(event) => setMax(event.target.value)} />
      </label>
      <button type="submit" className="primary-button">
        Apply
      </button>
    </form>
  );
}
