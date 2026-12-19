// Its own module so the main thread can read it without bundling the parser.
/**
 * Part of the cache's parse settings key. Raise it whenever a parser change alters the records it
 * returns for the same file, so every cached record is parsed again. A change to the shape of the
 * record needs a cache schema bump instead.
 */
export const PARSER_VERSION = 3;
