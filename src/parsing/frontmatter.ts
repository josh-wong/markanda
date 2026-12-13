import { parse as parseYaml } from 'yaml';
import type { UnsupportedFrontmatter } from './parsedNote';

export type FrontmatterSplit =
  | { kind: 'none'; body: string }
  | { kind: 'yaml'; yamlSource: string; body: string }
  | { kind: 'unsupported'; format: UnsupportedFrontmatter; body: string };

export interface ParsedFrontmatter {
  fm: Record<string, unknown> | null;
  error?: string;
}

const YAML_FENCE = /^---[ \t]*\n(?:([\s\S]*?)\n)?(?:---|\.\.\.)[ \t]*(?:\n|$)/;
const TOML_FENCE = /^\+\+\+[ \t]*\n(?:[\s\S]*?\n)?\+\+\+[ \t]*(?:\n|$)/;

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
    return { kind: 'unsupported', format: 'toml', body: text.slice(tomlFence[0].length) };
  }
  const jsonEnd = text.startsWith('{') ? findJsonObjectEnd(text) : -1;
  if (jsonEnd !== -1) {
    return { kind: 'unsupported', format: 'json', body: text.slice(jsonEnd) };
  }
  return { kind: 'none', body: text };
}

/**
 * Never throws. Empty frontmatter gives `{}`. A document that is not a mapping, or a
 * YAML syntax error, gives `fm: null` and a one-line `error`.
 */
export function parseYamlFrontmatter(yamlSource: string): ParsedFrontmatter {
  try {
    const parsed: unknown = parseYaml(yamlSource, { logLevel: 'error' });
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
