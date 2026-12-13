const KILOBYTE = 1024;
const SIZE_UNITS = ['B', 'KB', 'MB', 'GB'] as const;

/** 1536 gives '1.5 KB'. Whole bytes stay unscaled; a negative or non-finite size gives '0 B'. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  let unitPosition = 0;
  let scaled = bytes;
  while (scaled >= KILOBYTE && unitPosition < SIZE_UNITS.length - 1) {
    scaled /= KILOBYTE;
    unitPosition++;
  }
  let digits = unitPosition === 0 || scaled >= 10 ? 0 : 1;
  // 1023.9 KB rounds to 1,024 KB, which is 1 MB.
  if (Math.round(scaled) >= KILOBYTE && unitPosition < SIZE_UNITS.length - 1) {
    scaled /= KILOBYTE;
    unitPosition++;
    digits = 1;
  }
  return `${scaled.toLocaleString('en', { maximumFractionDigits: digits })} ${SIZE_UNITS[unitPosition]}`;
}

export function formatCount(count: number): string {
  return count.toLocaleString('en', { maximumFractionDigits: 0 });
}

/** A date in the viewer's time zone as `2026-03-04`, or an empty string for a time that is not a date. */
export function formatDate(timeMs: number): string {
  const date = new Date(timeMs);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** A date in UTC as `2026-03-04`, or an empty string for a time that is not a date. The parser reads a date with no time as midnight UTC, so local getters would show the day before west of UTC. */
export function formatUtcDate(timeMs: number): string {
  const date = new Date(timeMs);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}
