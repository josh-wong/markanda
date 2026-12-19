/**
 * Stands in for a view or a list of choices while the phrase filter cannot be applied, so its empty
 * match does not read as "no notes". The filter bar holds the Try again button.
 */
export function PhraseFilterWait({ display }: { display: 'waiting' | 'failed' }) {
  return (
    <p role="status">
      {display === 'waiting'
        ? 'Reading notes for the phrase filter. The notes it matches appear here once that finishes.'
        : 'The phrase filter could not be applied, because the notes could not be read again. Choose Try again in the filter bar, or remove the phrase filter.'}
    </p>
  );
}
