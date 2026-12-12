// Writes synthetic note folders of 1,000, 5,000 and 20,000 notes so the
// performance budget is measured on realistic input. Output is deterministic
// and lands in a git-ignored folder; pass a folder size to generate only one.
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FOLDER_SIZES = [1000, 5000, 20000];
export const OUTPUT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'bench-output',
);

const TOPIC_FOLDER_COUNT = 50;
const TAG_POOL = [
  'project', 'idea', 'meeting', 'reading', 'journal', 'research', 'draft',
  'archive', 'todo', 'recipe', 'travel', 'finance', 'health', 'code', 'design',
  'writing', 'learning', 'garden', 'music', 'review',
];
const STATUS_POOL = ['draft', 'active', 'done', 'archived'];
// Early words repeat most, which gives the word counts a realistic long tail.
const WORD_POOL = [
  'the', 'note', 'about', 'with', 'there', 'year', 'plan', 'idea', 'later',
  'system', 'people', 'build', 'small', 'project', 'review', 'memory', 'garden',
  'reading', 'weekly', 'budget', 'meeting', 'travel', 'recipe', 'history',
  'design', 'simple', 'question', 'answer', 'result', 'summary', 'outline',
  'detail', 'example', 'pattern', 'process', 'feeling', 'morning', 'evening',
  '日本語', 'ノート', '今日', '計画',
];

// Mulberry32: a small seeded generator, so every run writes identical files.
export function createRandom(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

function pickSkewed(pool, random) {
  return pool[Math.floor(random() ** 2 * pool.length)];
}

function formatDate(daysSinceEpoch) {
  return new Date(daysSinceEpoch * 86400000).toISOString().slice(0, 10);
}

// Every tenth note carries a date in its file name. The date comes from the
// index, not the random stream, so links to the note can spell the same name.
function noteBaseName(noteIndex) {
  if (noteIndex % 10 !== 0) return `note-${noteIndex}`;
  return `${formatDate(18650 + ((noteIndex * 37) % 1800))} note-${noteIndex}`;
}

// Returns the relative path and file content of note `noteIndex`, linking to
// other notes in the same folder size so the link graph resolves.
export function buildNote(noteIndex, noteCount, random) {
  const topicFolder = `topic-${noteIndex % TOPIC_FOLDER_COUNT}`;
  const day = 18650 + Math.floor(random() * 1800);
  const hasDateInFileName = noteIndex % 10 === 0;

  const tagCount = Math.floor(random() * 4);
  const tags = Array.from({ length: tagCount }, () => pickSkewed(TAG_POOL, random));
  const hasFrontmatter = noteIndex % 8 !== 0;
  const frontmatter = [
    '---',
    `title: Note ${noteIndex}`,
    ...(tagCount > 0 ? [`tags: [${[...new Set(tags)].join(', ')}]`] : []),
    ...(random() < 0.7 ? [`status: ${pickSkewed(STATUS_POOL, random)}`] : []),
    ...(random() < 0.6 && !hasDateInFileName ? [`created: ${formatDate(day)}`] : []),
    '---',
    '',
  ];

  const paragraphs = Array.from({ length: 2 + Math.floor(random() * 4) }, () =>
    Array.from({ length: 20 + Math.floor(random() * 60) }, () =>
      pickSkewed(WORD_POOL, random),
    ).join(' '),
  );
  const linkTargets = Array.from({ length: Math.floor(random() * 5) }, () => {
    const targetIndex = Math.floor(random() * noteCount);
    return random() < 0.9 ? `[[${noteBaseName(targetIndex)}]]` : `[[missing-${targetIndex}]]`;
  });
  const inlineTag = random() < 0.4 ? `#${pickSkewed(TAG_POOL, random)}` : '';

  const body = [
    `# Note ${noteIndex}`,
    '',
    ...paragraphs.flatMap((paragraph) => [paragraph, '']),
    ...(linkTargets.length > 0 ? [`See ${linkTargets.join(', ')}.`, ''] : []),
    ...(inlineTag ? [inlineTag, ''] : []),
  ];

  return {
    relativePath: path.join(topicFolder, `${noteBaseName(noteIndex)}.md`),
    content: [...(hasFrontmatter ? frontmatter : []), ...body].join('\n'),
  };
}

// Notes land in a sibling folder that is renamed once complete, so an
// interrupted run never leaves a partial folder under the final name.
export async function writeFolder(noteCount, outputDir = OUTPUT_DIR) {
  const folderPath = path.join(outputDir, `notes-${noteCount}`);
  const unfinishedFolderPath = `${folderPath}.unfinished`;
  await rm(folderPath, { recursive: true, force: true });
  await rm(unfinishedFolderPath, { recursive: true, force: true });
  const random = createRandom(noteCount);
  const createdFolders = new Set();

  for (let noteIndex = 0; noteIndex < noteCount; noteIndex += 1) {
    const { relativePath, content } = buildNote(noteIndex, noteCount, random);
    const notePath = path.join(unfinishedFolderPath, relativePath);
    const noteFolder = path.dirname(notePath);
    if (!createdFolders.has(noteFolder)) {
      await mkdir(noteFolder, { recursive: true });
      createdFolders.add(noteFolder);
    }
    await writeFile(notePath, content);
  }
  await rename(unfinishedFolderPath, folderPath);
  console.log(`Wrote ${noteCount} notes to ${folderPath}`);
}

async function main() {
  const requestedSize = process.argv[2];
  const sizes = requestedSize ? [Number(requestedSize)] : FOLDER_SIZES;
  if (!sizes.every((size) => FOLDER_SIZES.includes(size))) {
    console.error(`Folder size must be one of ${FOLDER_SIZES.join(', ')}.`);
    process.exitCode = 1;
    return;
  }
  for (const size of sizes) {
    await writeFolder(size);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
