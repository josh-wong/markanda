import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// These build the real app and check the output, because the README privacy statement
// rests on what ships, not on what contentSecurityPolicy() returns.

// Any Google host, so a new analytics or font domain is caught too, not only the three
// the hosted policy lists. Word boundaries keep Symbol.toStringTag from matching gtag.
const GOOGLE_REFERENCE = /google|\bgtag\b/i;

const BUILD_TIMEOUT_MS = 60_000;

/**
 * Builds the app into a new temporary folder with `GA_MEASUREMENT_ID` set to
 * `measurementId`, or unset when it is undefined, and returns the folder.
 * Restores the variable afterwards.
 */
async function buildWithMeasurementId(measurementId: string | undefined): Promise<string> {
  const outDir = await mkdtemp(join(tmpdir(), 'markanda-build-'));
  const measurementIdBefore = process.env.GA_MEASUREMENT_ID;
  if (measurementId === undefined) delete process.env.GA_MEASUREMENT_ID;
  else process.env.GA_MEASUREMENT_ID = measurementId;
  try {
    await build({ logLevel: 'silent', build: { outDir, emptyOutDir: true } });
  } finally {
    if (measurementIdBefore === undefined) delete process.env.GA_MEASUREMENT_ID;
    else process.env.GA_MEASUREMENT_ID = measurementIdBefore;
  }
  return outDir;
}

async function emittedFiles(outDir: string): Promise<string[]> {
  const entries = await readdir(outDir, { recursive: true, withFileTypes: true });
  return entries.filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name));
}

describe('offline build', () => {
  let outDir: string;

  beforeAll(async () => {
    outDir = await buildWithMeasurementId(undefined);
  }, BUILD_TIMEOUT_MS);

  afterAll(() => rm(outDir, { recursive: true, force: true }));

  it('contains no Google domain or gtag code in any emitted file', async () => {
    const files = await emittedFiles(outDir);
    expect(files.length).toBeGreaterThan(0);

    for (const file of files) {
      const text = await readFile(file, 'utf8');
      expect(text, file).not.toMatch(GOOGLE_REFERENCE);
    }
  });

  it('sets a policy with connect-src none before any script in index.html', async () => {
    const html = await readFile(join(outDir, 'index.html'), 'utf8');
    const policyAt = html.indexOf('http-equiv="Content-Security-Policy"');
    const firstScriptAt = html.indexOf('<script');

    expect(policyAt).toBeGreaterThan(-1);
    expect(policyAt).toBeLessThan(firstScriptAt);
    expect(html).toContain('connect-src &#39;none&#39;');
  });

  it('has no inline script in index.html', async () => {
    const html = await readFile(join(outDir, 'index.html'), 'utf8');
    const scriptTags = html.match(/<script\b[^>]*>/g) ?? [];

    expect(scriptTags.length).toBeGreaterThan(0);
    for (const tag of scriptTags) expect(tag).toMatch(/\ssrc=/);
  });
});

describe('hosted build', () => {
  let outDir: string;

  beforeAll(async () => {
    outDir = await buildWithMeasurementId('G-TEST123');
  }, BUILD_TIMEOUT_MS);

  afterAll(() => rm(outDir, { recursive: true, force: true }));

  it('sets the hosted policy, which allows Google analytics connections', async () => {
    const html = await readFile(join(outDir, 'index.html'), 'utf8');

    expect(html).toContain('https://*.google-analytics.com');
    expect(html).not.toContain('connect-src &#39;none&#39;');
  });

  it('compiles in the analytics module with the measurement ID', async () => {
    const scripts = (await emittedFiles(outDir)).filter((file) => file.endsWith('.js'));
    const bundle = (await Promise.all(scripts.map((file) => readFile(file, 'utf8')))).join('\n');

    expect(bundle).toContain('https://www.googletagmanager.com/gtag/js');
    expect(bundle).toContain('G-TEST123');
  });
});
