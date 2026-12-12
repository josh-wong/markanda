import { expect, test } from 'vitest';
import {
  PARSER_SIZE_LIMIT_BYTES,
  buildOversizedContent,
} from './generate-oversized-fixture.mjs';

test('oversized content is larger than the parser size limit', () => {
  const sizeBytes = Buffer.byteLength(buildOversizedContent());

  expect(sizeBytes).toBeGreaterThan(PARSER_SIZE_LIMIT_BYTES);
});
