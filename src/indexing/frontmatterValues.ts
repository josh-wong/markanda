export type FrontmatterScalar = string | number | boolean | null;

/**
 * The values a frontmatter entry can be matched by: the value itself when it is a scalar,
 * each scalar item when it is a list, and nothing for an object, or for a list's nested
 * lists and objects. `status: draft` gives ['draft']; `aliases: [a, [b]]` gives ['a'].
 */
export function scalarsOf(value: unknown): FrontmatterScalar[] {
  const candidates = Array.isArray(value) ? value : [value];
  return candidates.filter(isScalar);
}

function isScalar(value: unknown): value is FrontmatterScalar {
  return value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
}

/**
 * A string that is equal for two scalars exactly when they are the same value by
 * SameValueZero, the comparison `Array.prototype.includes` uses: the string 'true' and the
 * boolean true differ, NaN equals NaN, and 0 equals -0.
 */
export function scalarKey(value: FrontmatterScalar): string {
  return value === null ? 'null' : `${typeof value}:${String(value)}`;
}

/** A null value and an empty string both print as nothing, so each gets a visible name. */
export function describeScalar(value: FrontmatterScalar): string {
  if (value === null) {
    return '(empty)';
  }
  return value === '' ? '(empty string)' : String(value);
}
