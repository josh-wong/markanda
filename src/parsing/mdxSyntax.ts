// Code is matched only so that the search moves past it: a `<!--` or `{#id}` written in code stays as it is.
const FENCED_CODE = /^(?:[ \t>]|(?:[-*+]|\d{1,9}[.)])[ \t])*(?<fence>`{3,}(?![^\n]*`)|~{3,})[^\n]*(?:\n[\s\S]*?(?:^[ \t>]*\k<fence>[`~]*[ \t]*$|(?![\s\S]))|(?![\s\S]))/;
const CODE_SPAN = /(?<!`)(?<ticks>`+)(?!`)(?:(?!\n[ \t]*\n)[\s\S])*?(?<!`)\k<ticks>(?!`)/;
const HTML_COMMENT = /(?<comment><!--[\s\S]*?-->)/;
// Matched with its escaping backslash, as in `\{#id}`. It ends a `#` heading, or the line above a `===` or `---` underline.
const HEADING_ID = /(?<headingId>(?:(?<=^[ \t>]*#{1,6}[ \t].*)\\?\{#[^{}\n]*\}(?=[ \t]*$)|\\?\{#[^{}\n]*\}(?=[ \t]*\n[ \t>]*(?:=+|-+)[ \t]*$)))/;
const CODE_OR_UNSUPPORTED = new RegExp([FENCED_CODE, CODE_SPAN, HTML_COMMENT, HEADING_ID].map(({ source }) => source).join('|'), 'gm');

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
