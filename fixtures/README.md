# Fixtures

Sample folders for each note dialect (`obsidian`, `logseq`, `hugo` and `plain`)
and for parser edge cases (`edge-cases`). This file sits outside those folders
so it never counts as a note when a test opens one of them.

## Edge cases

Each file in `edge-cases/` exercises one parser rule from the design doc. Do not
tidy them: the byte order mark, CRLF line endings and invalid YAML are
deliberate.

`edge-cases/oversized.md` is not committed. Run `npm run fixtures:generate-oversized`
to write it, because the parser skips files over 2 MB and a committed file that
large would bloat every clone.
