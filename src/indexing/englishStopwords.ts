/**
 * Common English words that say little about what a collection covers. Lowercase, because the
 * parser lowercases every term. The list is the usual short one (articles, pronouns, auxiliary
 * verbs, prepositions and conjunctions) plus contractions as `Intl.Segmenter` keeps them whole.
 */
const ENGLISH_STOPWORD_LIST = [
  'a', 'about', 'above', 'after', 'again', 'against', 'all', 'am', 'an', 'and', 'any', 'are', 'as', 'at',
  'be', 'because', 'been', 'before', 'being', 'below', 'between', 'both', 'but', 'by',
  'can', 'could', 'did', 'do', 'does', 'doing', 'down', 'during',
  'each', 'few', 'for', 'from', 'further',
  'had', 'has', 'have', 'having', 'he', 'her', 'here', 'hers', 'herself', 'him', 'himself', 'his', 'how',
  'i', 'if', 'in', 'into', 'is', 'it', 'its', 'itself',
  'just', 'me', 'more', 'most', 'my', 'myself',
  'no', 'nor', 'not', 'now',
  'of', 'off', 'on', 'once', 'only', 'or', 'other', 'our', 'ours', 'ourselves', 'out', 'over', 'own',
  'same', 'she', 'should', 'so', 'some', 'such',
  'than', 'that', 'the', 'their', 'theirs', 'them', 'themselves', 'then', 'there', 'these', 'they', 'this', 'those', 'through', 'to', 'too',
  'under', 'until', 'up', 'very',
  'was', 'we', 'were', 'what', 'when', 'where', 'which', 'while', 'who', 'whom', 'why', 'will', 'with', 'would',
  'you', 'your', 'yours', 'yourself', 'yourselves',
  "aren't", "can't", "couldn't", "didn't", "doesn't", "don't", "hadn't", "hasn't", "haven't", "he'd", "he'll", "he's",
  "i'd", "i'll", "i'm", "i've", "isn't", "it's", "let's", "mustn't", "shan't", "she'd", "she'll", "she's", "shouldn't",
  "that's", "there's", "they'd", "they'll", "they're", "they've", "wasn't", "we'd", "we'll", "we're", "we've", "weren't",
  "what's", "where's", "who's", "won't", "wouldn't", "you'd", "you'll", "you're", "you've",
  "ain't", "could've", "it'd", "it'll", "might've", "mightn't", "must've", "needn't", "should've", "that'll", "would've",
];

export const ENGLISH_STOPWORDS: ReadonlySet<string> = new Set(ENGLISH_STOPWORD_LIST);

const TYPOGRAPHIC_APOSTROPHE = /\u2019/g;

/** True for a lowercase word on the list, including a contraction written with a curly apostrophe. */
export function isEnglishStopword(word: string): boolean {
  return ENGLISH_STOPWORDS.has(word.replace(TYPOGRAPHIC_APOSTROPHE, "'"));
}
