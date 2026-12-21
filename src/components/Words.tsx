import { useMemo } from 'react';
import { useAppStore, type PhraseState, type ScanState } from '../appStore';
import { holdsPhrase, holdsTextWord, togglePhrase, toggleTextWord } from '../filtering/filterEdits';
import { summarizePhrases } from '../filtering/phraseCounts';
import type { MatchedNotes } from '../filtering/filterEngine';
import { formatCount } from '../formatting/formatNumbers';
import { useMatchedNotes } from '../useMatchedNotes';
import { useAddToFilter } from './useAddToFilter';

/** Two and three word phrases used at least 3 times in the folder, counted over the filtered notes. */
function PhrasePanel({ phrases, matched }: { phrases: Extract<PhraseState, { status: 'ready' }>; matched: MatchedNotes }) {
  const addToFilter = useAddToFilter();
  const filter = useAppStore((state) => state.filter);
  const topPhrases = useMemo(() => summarizePhrases(phrases.index, matched.ids), [phrases, matched]);
  const largestCount = topPhrases[0]?.occurrences ?? 1;
  if (topPhrases.length === 0) {
    return <p>{matched.ids.size === 0 ? 'No notes match the filter.' : 'No phrase in these notes is used 3 or more times in the folder.'}</p>;
  }
  return (
    <table className="word-table">
      <caption className="visually-hidden">Most used phrases with their counts</caption>
      <thead>
        <tr>
          <th scope="col">Phrase</th>
          <th scope="col"><span className="visually-hidden">Share of the top phrase</span></th>
          <th scope="col" className="numeric-cell">Uses</th>
          <th scope="col" className="numeric-cell">Notes</th>
        </tr>
      </thead>
      <tbody>
        {topPhrases.map(({ phrase, occurrences, noteCount }) => {
          const isChosen = holdsPhrase(filter, phrase);
          return (
          <tr key={phrase}>
            <th scope="row">
              <button
                type="button"
                className="link-button value-name"
                title={phrase}
                aria-label={isChosen ? `Stop requiring the phrase ${phrase}` : `Show only notes that use the phrase ${phrase}`}
                aria-pressed={isChosen}
                onClick={() => addToFilter((current) => togglePhrase(current, phrase))}
              >
                {phrase}
              </button>
            </th>
            <td>
              <span className="folder-bar" aria-hidden="true">
                <span style={{ width: `${(occurrences / largestCount) * 100}%` }} />
              </span>
            </td>
            <td className="numeric-cell">{formatCount(occurrences)}</td>
            <td className="numeric-cell">{formatCount(noteCount)}</td>
          </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Empty when no phrase build is coming or running, such as before a folder is open or after a failed scan. */
function phraseProgressMessage(scanStatus: ScanState['status'], phrases: PhraseState): string {
  if (scanStatus === 'scanning') {
    return 'Phrases are built once the scan finishes.';
  }
  if (phrases.status === 'building') {
    return `Reading notes for phrases: ${formatCount(phrases.filesParsed)} of ${formatCount(phrases.filesTotal)}`;
  }
  return '';
}

function PhraseSection({ matched }: { matched: MatchedNotes }) {
  const showPhrases = useAppStore((state) => state.showPhrases);
  const setShowPhrases = useAppStore((state) => state.setShowPhrases);
  const retryPhraseBuild = useAppStore((state) => state.retryPhraseBuild);
  const scanStatus = useAppStore((state) => state.scan.status);
  const phrases = useAppStore((state) => state.scan.phrases);
  const progressMessage = showPhrases ? phraseProgressMessage(scanStatus, phrases) : '';
  return (
    <section className="panel" aria-labelledby="top-phrases-title">
      <h2 id="top-phrases-title">Top phrases</h2>
      <p className="hint">
        Two and three word phrases show themes that single words miss. Building them reads every file again and keeps the phrases in memory until you switch this off and no phrase filter is left. Choosing a phrase narrows every view to the notes that use it.
      </p>
      <label className="stopword-toggle">
        <input type="checkbox" checked={showPhrases} onChange={(event) => setShowPhrases(event.target.checked)} />
        Show 2 and 3 word phrases
      </label>
      <p role="status" className={progressMessage === '' ? 'visually-hidden' : undefined}>
        {progressMessage}
      </p>
      {phrases.status === 'failed' && (
        <p role="alert">
          {phrases.error} <button type="button" onClick={retryPhraseBuild}>Try again</button>
        </p>
      )}
      {showPhrases && phrases.status === 'ready' && <PhrasePanel phrases={phrases} matched={matched} />}
    </section>
  );
}

/** The most used words in the filtered notes, with English stopwords hidden unless the visitor asks to see them. */
export function Words() {
  const filterEngine = useAppStore((state) => state.scan.filterEngine);
  const matched = useMatchedNotes();
  const wordSummary = filterEngine.aggregate('wordCounts', matched);
  const addToFilter = useAddToFilter();
  const filter = useAppStore((state) => state.filter);
  const hideStopwords = useAppStore((state) => state.hideStopwords);
  const setHideStopwords = useAppStore((state) => state.setHideStopwords);
  const shownWords = hideStopwords ? wordSummary.topWordsWithoutStopwords : wordSummary.topWords;
  const largestCount = shownWords[0]?.occurrences ?? 1;

  return (
    <>
      <PhraseSection matched={matched} />
      <section className="panel" aria-labelledby="top-words-title">
        <h2 id="top-words-title">Top words</h2>
        <p className="hint">
          Across the {formatCount(matched.ids.size)} notes in the current filter, {formatCount(wordSummary.distinctWordCount)} different words, counting common English words whether or not they are hidden below.
        </p>
        <label className="stopword-toggle">
          <input type="checkbox" checked={hideStopwords} onChange={(event) => setHideStopwords(event.target.checked)} />
          Hide common English words such as "the" and "and"
        </label>
        {shownWords.length === 0 ? (
          <p>{matched.ids.size === 0 ? 'No notes match the filter.' : 'No words to show.'}</p>
        ) : (
          <table className="word-table">
            <caption className="visually-hidden">Most used words with their counts</caption>
            <thead>
              <tr>
                <th scope="col">Word</th>
                <th scope="col"><span className="visually-hidden">Share of the top word</span></th>
                <th scope="col" className="numeric-cell">Uses</th>
                <th scope="col" className="numeric-cell">Notes</th>
              </tr>
            </thead>
            <tbody>
              {shownWords.map(({ word, occurrences, noteCount }) => {
                const isChosen = holdsTextWord(filter, word);
                return (
                <tr key={word}>
                  <th scope="row">
                    <button
                      type="button"
                      className="link-button value-name"
                      title={word}
                      aria-label={isChosen ? `Remove word ${word} from the text search` : `Add word ${word} to the text search`}
                      aria-pressed={isChosen}
                      onClick={() => addToFilter((current) => toggleTextWord(current, word))}
                    >
                      {word}
                    </button>
                  </th>
                  <td>
                    <span className="folder-bar" aria-hidden="true">
                      <span style={{ width: `${(occurrences / largestCount) * 100}%` }} />
                    </span>
                  </td>
                  <td className="numeric-cell">{formatCount(occurrences)}</td>
                  <td className="numeric-cell">{formatCount(noteCount)}</td>
                </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
