# Fixtures

Sample folders for each note dialect (`obsidian`, `logseq`, `hugo` and `plain`),
for parser edge cases (`edge-cases`) and for a tree nested twenty levels deep with long
names (`deep-tree`), which the narrow-window layout test opens. This file sits
outside those folders so it never counts as a note when a test opens one of them.

## Edge cases

Each file in `edge-cases/` exercises one parser rule from the design doc. Do not
tidy them: the byte order mark, CRLF line endings and invalid YAML are
deliberate.

`edge-cases/oversized.md` is not committed. Run `npm run fixtures:generate-oversized`
to write it, because the parser skips files over 2 MB and a committed file that
large would bloat every clone.

## Analytics markers

Every folder name, file name, title, tag, frontmatter key and value, and word in
`analytics-markers/` contains `zqmark`, a string no fixed analytics label does.
The analytics leak tests open this folder and fail if `zqmark` or the folder's
own name appears in any analytics event or any request to Google.
