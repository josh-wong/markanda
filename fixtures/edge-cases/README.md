# Edge-case fixtures

Each file exercises one parser rule from the design doc. Do not tidy them: the
byte order mark, CRLF line endings and invalid YAML are deliberate.

`oversized.md` is not committed. Run `npm run fixtures:generate-oversized` to
write it, because the parser skips files over 2 MB and a committed file that
large would bloat every clone.
