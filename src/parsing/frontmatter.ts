import { parse as parseToml } from 'smol-toml';
import { parse as parseYaml } from 'yaml';

export type FrontmatterSplit =
  | { kind: 'none'; body: string }
  | { kind: 'yaml'; yamlSource: string; body: string }
  | { kind: 'toml'; tomlSource: string; body: string }
  | { kind: 'json'; jsonSource: string; body: string };

export interface ParsedFrontmatter {
  fm: Record<string, unknown> | null;
  error?: string;
}

const YAML_FENCE = /^---[ \t]*\n(?:([\s\S]*?)\n)?(?:---|\.\.\.)[ \t]*(?:\n|$)/;
const TOML_FENCE = /^\+\+\+[ \t]*\n(?:([\s\S]*?)\n)?\+\+\+[ \t]*(?:\n|$)/;

/**
 * Expects text with a BOM already stripped and `\n` line endings. Frontmatter must start
 * at the first character. An unclosed fence, or a leading `{` that is not a JSON object,
 * is ordinary body text, so the whole text comes back as the body.
 */
export function splitFrontmatter(text: string): FrontmatterSplit {
  const yamlFence = YAML_FENCE.exec(text);
  if (yamlFence) {
    return { kind: 'yaml', yamlSource: yamlFence[1] ?? '', body: text.slice(yamlFence[0].length) };
  }
  const tomlFence = TOML_FENCE.exec(text);
  if (tomlFence) {
    return { kind: 'toml', tomlSource: tomlFence[1] ?? '', body: text.slice(tomlFence[0].length) };
  }
  const jsonEnd = text.startsWith('{') ? findJsonObjectEnd(text) : -1;
  if (jsonEnd !== -1) {
    return { kind: 'json', jsonSource: text.slice(0, jsonEnd), body: text.slice(jsonEnd) };
  }
  return { kind: 'none', body: text };
}

/**
 * Never throws. Empty frontmatter gives `{}`. A document that is not a mapping, or a
 * YAML syntax error, gives `fm: null` and a one-line `error`.
 */
export function parseYamlFrontmatter(yamlSource: string): ParsedFrontmatter {
  return readMapping(() => parseYaml(yamlSource, { logLevel: 'error' }));
}

/**
 * Never throws. Empty source gives `{}` and a syntax error gives `fm: null` and a one-line `error`.
 * TOML dates become ISO strings without a `.000` fraction, so a date written the same way in YAML and TOML
 * is one value. An integer beyond the safe range is a syntax error, because it cannot be held exactly.
 */
export function parseTomlFrontmatter(tomlSource: string): ParsedFrontmatter {
  return readMapping(() => withDatesAsText(parseToml(tomlSource)));
}

/** Never throws. `jsonSource` is a whole JSON object, so a syntax error cannot happen here; `fm: null` and an `error` come back if it does. */
export function parseJsonFrontmatter(jsonSource: string): ParsedFrontmatter {
  return readMapping(() => JSON.parse(jsonSource));
}

function readMapping(parseDocument: () => unknown): ParsedFrontmatter {
  try {
    const parsed = parseDocument();
    if (parsed === null || parsed === undefined) {
      return { fm: {} };
    }
    if (typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { fm: null, error: 'Frontmatter must be a mapping of keys to values' };
    }
    return { fm: parsed as Record<string, unknown> };
  } catch (error) {
    const firstLine = (error instanceof Error ? error.message : String(error)).split('\n')[0] ?? '';
    return { fm: null, error: firstLine };
  }
}

function withDatesAsText(value: unknown): unknown {
  if (value instanceof Date) {
    return value.toISOString().replace('.000Z', 'Z');
  }
  if (Array.isArray(value)) {
    return value.map(withDatesAsText);
  }
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, withDatesAsText(entry)]));
  }
  return value;
}

/** Returns the index just past the closing brace of a leading JSON object, or -1 if it is not valid JSON. */
function findJsonObjectEnd(text: string): number {
  let depth = 0;
  let insideString = false;
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (insideString) {
      if (character === '\\') {
        index++;
      } else if (character === '"') {
        insideString = false;
      }
    } else if (character === '"') {
      insideString = true;
    } else if (character === '{') {
      depth++;
    } else if (character === '}' && --depth === 0) {
      return isJsonObject(text.slice(0, index + 1)) ? index + 1 : -1;
    }
  }
  return -1;
}

function isJsonObject(jsonText: string): boolean {
  try {
    const parsed: unknown = JSON.parse(jsonText);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed);
  } catch {
    return false;
  }
}
