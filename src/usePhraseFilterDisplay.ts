import { useAppStore } from './appStore';
import { matchCountDisplay } from './components/FilterBar';

/**
 * Whether the views can show the notes the filter matches. 'waiting' while a phrase filter's phrases
 * are being built, and 'failed' after that build failed: either way the match is an empty stand-in,
 * not a result. 'count' when the filter has no phrase, its phrases are ready, or the scan failed.
 */
export function usePhraseFilterDisplay(): ReturnType<typeof matchCountDisplay> {
  const hasPhraseFilter = useAppStore((state) => (state.filter.phrases?.length ?? 0) > 0);
  const scanStatus = useAppStore((state) => state.scan.status);
  const phraseStatus = useAppStore((state) => state.scan.phrases.status);
  return matchCountDisplay(hasPhraseFilter, scanStatus, phraseStatus);
}
