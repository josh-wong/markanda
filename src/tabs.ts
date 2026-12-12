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
