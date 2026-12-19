/**
 * Part of the cache's parse settings key. Raise it whenever a parser change alters the records it
 * returns for the same file, so every cached record is parsed again. A change to the shape of the
 * record needs a cache schema bump instead.
 *
 * Kept in its own module so main-thread code can read it without bundling the parser. Import it
 * from here, never from `parseNote`.
 */
export const PARSER_VERSION = 3;
