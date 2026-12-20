export const TAB_NAMES = [
  'Overview',
  'Time',
  'Frontmatter',
  'Tags',
  'Words',
  'Links',
  'Content',
  'Hygiene',
  'Notes',
] as const;

export type TabName = (typeof TAB_NAMES)[number];

/** A plain-language line under each tab heading, for readers who don't know the term yet. */
export const TAB_SUMMARIES: Record<TabName, string> = {
  Overview: 'How many notes, words and bytes the folder holds, and how the notes spread across folders.',
  Time: 'When notes were created and changed, using only dates you can trust.',
  Frontmatter: 'The metadata block at the top of a note, such as tags, dates and status: which keys exist and how often they are filled in.',
  Tags: 'Which tags you use, how often, and which ones appear together.',
  Words: 'The words and short phrases you use most.',
  Links: 'Which notes link to each other, which links are broken, and which sites you link to.',
  Content: 'What notes contain besides text: tasks, code blocks, images, tables and headings.',
  Hygiene: 'Notes that may need tidying, such as empty notes, very long notes and duplicate titles.',
  Notes: 'The matching notes as a table you can sort, with details for each one.',
};
