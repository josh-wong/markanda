// Code, strings and MDX comments are matched only so that the search moves past them: a `<!--` in one stays as it is.
const FENCED_CODE = /^(?:[ \t>]|(?:[-*+]|\d{1,9}[.)])[ \t])*(?<fence>`{3,}(?![^\n]*`)|~{3,})[^\n]*(?:\n[\s\S]*?(?:^[ \t>]*\k<fence>[`~]*[ \t]*$|(?![\s\S]))|(?![\s\S]))/;
// A span stays in its block: it ends with a heading line, and before a blank line, heading, list item or comment line.
const SPAN_BREAK = /(?<=^[ \t>]*#{1,6}[ \t].*)\n|\n[ \t>]*(?:\n|#{1,6}[ \t]|[-*+][ \t]|\d{1,9}[.)][ \t]|<!--)/;
const CODE_SPAN = new RegExp(`(?<!\`)(?<ticks>\`+)(?!\`)(?:(?!${SPAN_BREAK.source})[\\s\\S])*?(?<!\`)\\k<ticks>(?!\`)`);
// A quoted string that opens a JSX attribute or an expression.
const JSX_STRING = /(?<=<[A-Za-z][^<>]*=[ \t]*|\{[ \t]*)(?:"[^"\n]*"|'[^'\n]*')/;
const MDX_COMMENT = /\{\/\*[\s\S]*?\*\/\}/;
// An escaped backtick opens no span and an escaped `<` opens no comment.
const ESCAPE = /\\./;
const HTML_COMMENT = /(?<comment><!--[\s\S]*?-->)/;
// Matched with its escaping backslash, as in `\{#id}`. It ends a `#` heading, or the line above a `===` or `---` underline.
const HEADING_ID = /(?<headingId>(?:(?<=^[ \t>]*#{1,6}[ \t].*)\\?\{#[^{}\n]*\}(?=[ \t]*$)|\\?\{#[^{}\n]*\}(?=[ \t]*\n[ \t>]*(?:=+|-+)[ \t]*$)))/;
const CODE_OR_UNSUPPORTED = new RegExp([FENCED_CODE, CODE_SPAN, JSX_STRING, MDX_COMMENT, HTML_COMMENT, HEADING_ID, ESCAPE].map(({ source }) => source).join('|'), 'gm');

/**
 * Blanks HTML comments and `{#heading-id}`, which Docusaurus accepts and the MDX parser rejects.
 * Line breaks are kept and every other character becomes a space, so offsets still line up.
 * A comment that is never closed is left as it is.
 */
export function blankUnsupportedMdx(body: string): string {
  return body.replace(CODE_OR_UNSUPPORTED, (match, ...captures) => {
    const groups = captures[captures.length - 1] as { comment?: string; headingId?: string };
    const isUnsupported = groups.comment !== undefined || groups.headingId !== undefined;
    return isUnsupported ? match.replace(/[^\n]/g, ' ') : match;
  });
}
