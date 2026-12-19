import { useMemo } from 'react';
import { selectReadyPhraseIndex, useAppStore } from './appStore';
import type { MatchedNotes } from './filtering/filterEngine';
import { withoutFacet, type Facet } from './filtering/filterState';

/**
 * The notes the global filter matches. Views call this, so they all read one memoised match.
 * `ignoredFacet` leaves one facet out, for a view that lists the choices that facet offers.
 * It is a string facet only: an object would be a new memo dependency on every render.
 */
export function useMatchedNotes(ignoredFacet?: Exclude<Facet, { fmKey: string }>): MatchedNotes {
  const filterEngine = useAppStore((state) => state.scan.filterEngine);
  const indexGeneration = useAppStore((state) => state.scan.indexGeneration);
  const filter = useAppStore((state) => state.filter);
  const phraseIndex = useAppStore(selectReadyPhraseIndex);
  // The engine and index change in place, so only the generation tells a new batch from the last one,
  // and only the phrase index tells a phrase filter that its phrases arrived or were freed.
  return useMemo(
    () => filterEngine.match(ignoredFacet ? withoutFacet(filter, ignoredFacet) : filter),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filterEngine, indexGeneration, phraseIndex, filter, ignoredFacet],
  );
}
