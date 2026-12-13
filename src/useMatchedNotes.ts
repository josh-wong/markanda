import { useMemo } from 'react';
import { useAppStore } from './appStore';
import type { MatchedNotes } from './filtering/filterEngine';

/** The notes the global filter matches. Views call this, so they all read one memoised match. */
export function useMatchedNotes(): MatchedNotes {
  const filterEngine = useAppStore((state) => state.scan.filterEngine);
  const indexGeneration = useAppStore((state) => state.scan.indexGeneration);
  const filter = useAppStore((state) => state.filter);
  // The engine and index change in place, so only the generation tells a new batch from the last one.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => filterEngine.match(filter), [filterEngine, indexGeneration, filter]);
}
