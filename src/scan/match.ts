import type { Person } from '@/lib/types';
import { normalize } from '@/lib/search';

export type Match = {
  personId?: string;
  options: string[];
  fuzzy: boolean;
};

function distance(a: string, b: string): number {
  if (a === b) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const up = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = up;
    }
  }
  return prev[b.length];
}

// Camera text often reads "m" as "rn", "w" as "vv", "o" as "0", or swaps a letter (q→g).
const canon = (s: string) => s.replace(/rn/g, 'm').replace(/vv/g, 'w').replace(/0/g, 'o').replace(/1/g, 'l');

function close(token: string, word: string) {
  const a = canon(token);
  const b = canon(word);
  const limit = b.length <= 3 ? 0 : b.length <= 5 ? 1 : 2;
  return (a === b && a !== token) || (limit > 0 && Math.abs(a.length - b.length) <= limit && distance(a, b) <= limit);
}

type Scored = { person: Person; score: number; fuzzy: boolean; exact: boolean };

function score(person: Person, tokens: string[]): Scored | null {
  const first = normalize(person.firstName);
  const last = normalize(person.lastName);
  const father = normalize(person.fatherName);
  let total = 0;
  let fuzzy = false;
  let exact = true;
  for (const t of tokens) {
    if (t === first || t === last) total += 3;
    else if (first.startsWith(t) || last.startsWith(t)) {
      total += 2;
      exact = false;
    } else if (t === father || father.startsWith(t)) total += 1;
    else if (close(t, first) || close(t, last)) {
      total += 1.5;
      fuzzy = true;
      exact = false;
    } else return null;
  }
  return { person, score: total, fuzzy, exact };
}

export function matchName(name: string, people: Person[]): Match {
  const tokens = normalize(name.replace(/[^A-Za-zÀ-ÖØ-öø-ÿĀ-ž\s'-]/g, ' '))
    .split(/\s+/)
    .filter((t) => t.length > 1);
  if (!tokens.length) return { options: [], fuzzy: false };

  const hits = people
    .map((p) => score(p, tokens))
    .filter((s): s is Scored => !!s)
    .sort((a, b) => b.score - a.score);

  if (hits.length === 0) {
    const partial = people
      .map((p) => ({ id: p.id, n: tokens.filter((t) => t === normalize(p.firstName) || t === normalize(p.lastName)).length }))
      .filter((x) => x.n > 0 && tokens.length > 1)
      .sort((a, b) => b.n - a.n)
      .slice(0, 4)
      .map((x) => x.id);
    return { options: partial, fuzzy: false };
  }
  const [top, next] = hits;
  const lonelyGuess = tokens.length === 1 && top.fuzzy;
  const clearWinner = !lonelyGuess && (!next || (tokens.length >= 2 && top.exact && top.score > next.score));
  if (clearWinner) return { personId: top.person.id, options: [], fuzzy: top.fuzzy };
  return { options: hits.slice(0, 4).map((h) => h.person.id), fuzzy: false };
}
