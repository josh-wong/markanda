// Writes fixtures/edge-cases/oversized.md, a file just over the 2 MB parser
// limit. It is generated instead of committed so clones stay small.
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PARSER_SIZE_LIMIT_BYTES = 2 * 1024 * 1024;
export const OVERSIZED_FIXTURE_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'fixtures',
  'edge-cases',
  'oversized.md',
);

export function buildOversizedContent() {
  const header = '---\ntitle: Oversized note\n---\n\n';
  const line = 'This line repeats until the file passes the parser size limit.\n';
  const lineCount = Math.ceil(PARSER_SIZE_LIMIT_BYTES / Buffer.byteLength(line)) + 1;
  return header + line.repeat(lineCount);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await writeFile(OVERSIZED_FIXTURE_PATH, buildOversizedContent());
  console.log(`Wrote ${OVERSIZED_FIXTURE_PATH}`);
}
