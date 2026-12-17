import { expect, test } from 'vitest';
import { Vocabulary } from './vocabulary';

test('interning assigns dense ids in first-seen order and reuses them', () => {
  const vocabulary = new Vocabulary();

  const ids = ['garden', 'plan', 'garden'].map((term) => vocabulary.intern(term));

  expect([ids, vocabulary.size, vocabulary.termOf(1)]).toEqual([[0, 1, 0], 2, 'plan']);
});

test('termsFrom returns the terms from that id on, and nothing past the end', () => {
  const vocabulary = new Vocabulary();
  ['garden', 'plan', 'seed'].forEach((term) => vocabulary.intern(term));

  expect([vocabulary.termsFrom(1), vocabulary.termsFrom(3)]).toEqual([['plan', 'seed'], []]);
});

test('lookups for an unknown term or id return undefined', () => {
  const vocabulary = new Vocabulary();

  expect([vocabulary.idOf('garden'), vocabulary.termOf(0)]).toEqual([undefined, undefined]);
});
