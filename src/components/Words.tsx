import { useAppStore } from '../appStore';
import { addTextWord } from '../filtering/filterEdits';
import { formatCount } from '../formatting/formatNumbers';
import { useMatchedNotes } from '../useMatchedNotes';
import { useAddToFilter } from './useAddToFilter';

/** The most used words in the filtered notes, with English stopwords hidden unless the visitor asks to see them. */
export function Words() {
  const filterEngine = useAppStore((state) => state.scan.filterEngine);
  const matched = useMatchedNotes();
  const wordSummary = filterEngine.aggregate('wordCounts', matched);
  const addToFilter = useAddToFilter();
  const hideStopwords = useAppStore((state) => state.hideStopwords);
  const setHideStopwords = useAppStore((state) => state.setHideStopwords);
  const shownWords = hideStopwords ? wordSummary.topWordsWithoutStopwords : wordSummary.topWords;
  const largestCount = shownWords[0]?.occurrences ?? 1;

  return (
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
            {shownWords.map(({ word, occurrences, noteCount }) => (
              <tr key={word}>
                <th scope="row">
                  <button
                    type="button"
                    className="link-button value-name"
                    title={word}
                    aria-label={`Add word ${word} to the text search`}
                    onClick={() => addToFilter((filter) => addTextWord(filter, word))}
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
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
