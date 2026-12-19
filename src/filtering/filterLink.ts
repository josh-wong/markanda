import type { FilterState } from './filterState';
import { readFilterState } from './filterStateJson';

/** A filter and the folder it was made for. The folder name is what lets a link be checked against the folder that is open. */
export interface FilterLink {
  folderName: string;
  filter: FilterState;
}

/**
 * The first part of every link. Raise it when the payload changes shape, and keep a reader
 * for the old number in `decodeFilterLink`, so links already shared still open.
 */
const CURRENT_VERSION = 'v1';

/** A hash longer than this is not one of ours. It also bounds the work a pasted link can cause. */
const MAX_FRAGMENT_LENGTH = 16_000;
const MAX_JSON_BYTES = 64_000;

/**
 * The hash for the link, without the leading `#`: `v1.` and the deflated JSON as base64url.
 * Nothing from the notes goes in except the filter's own values and the folder name.
 * Returns null when the filter is too large for `decodeFilterLink` to read back.
 */
export async function encodeFilterLink({ folderName, filter }: FilterLink): Promise<string | null> {
  const json = JSON.stringify({ folder: folderName, filter });
  if (new TextEncoder().encode(json).length > MAX_JSON_BYTES) {
    return null;
  }
  const fragment = `${CURRENT_VERSION}.${toBase64Url(await deflate(json))}`;
  return fragment.length > MAX_FRAGMENT_LENGTH ? null : fragment;
}

/**
 * True for a hash shaped like one of our links, of any version: a version, a dot, then only
 * base64url characters. Says nothing about whether it decodes, and an anchor that happens to
 * have the same shape counts too, so only use it to decide whether to explain a failure.
 */
export function isFilterLinkHash(hash: string): boolean {
  return /^#?v\d+\.[A-Za-z0-9_-]+$/.test(hash);
}

/**
 * The link a hash holds, or null for an empty hash, a version this build does not read, a
 * hash that does not decompress, or a payload that is not a filter. Never throws.
 */
export async function decodeFilterLink(fragment: string): Promise<FilterLink | null> {
  const hashWithoutNumberSign = fragment.replace(/^#/, '');
  const [version, payload, ...extra] = hashWithoutNumberSign.split('.');
  if (version !== CURRENT_VERSION || !payload || extra.length > 0 || hashWithoutNumberSign.length > MAX_FRAGMENT_LENGTH) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(await inflate(fromBase64Url(payload)));
    const record = typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
    const filter = readFilterState(record.filter);
    return filter && typeof record.folder === 'string' ? { folderName: record.folder, filter } : null;
  } catch {
    return null;
  }
}

async function deflate(text: string): Promise<Uint8Array> {
  const compressed = new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(compressed).arrayBuffer());
}

/** Throws when the bytes are not deflate data, or inflate to more than `MAX_JSON_BYTES`. */
async function inflate(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks: Uint8Array[] = [];
  let byteCount = 0;
  for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
    byteCount += chunk.value.length;
    if (byteCount > MAX_JSON_BYTES) {
      void reader.cancel();
      throw new Error('The link expands to more than a filter can hold.');
    }
    chunks.push(chunk.value);
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(await new Blob(chunks as BlobPart[]).arrayBuffer());
}

function toBase64Url(bytes: Uint8Array): string {
  const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}
