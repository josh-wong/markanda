import { useCallback } from 'react';
import { useAppStore } from '../appStore';
import type { FilterState } from '../filtering/filterState';

/**
 * Applies `edit` to the filter as it is when the click lands, and reports it as coming from a chart.
 * The function never changes, so a chart's choices built on it are not drawn again every render.
 */
export function useAddToFilter(): (edit: (filter: FilterState) => FilterState) => void {
  return useCallback((edit) => {
    const { filter, setFilter } = useAppStore.getState();
    setFilter(edit(filter), 'chart');
  }, []);
}
