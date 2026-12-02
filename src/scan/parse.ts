import { normalize } from '@/lib/search';

export type ReadLine = {
  line: string;
  name: string;
  amount: number;
  kind: 'yearly' | 'extra';
};

const EXTRA = /\b(shtese|extra|donacion|donation|dhurate|kositje|kositja|pastrim|pastrimi)\b/;
const SKIP = /\b(total|totali|gjithsej|shuma|sum|data|date|lista|faqja|page)\b/;
const NOISE = new Set(
  'pagoi paguan paguar pagese tarifa tarifen vjetore shtese extra donacion dhurate euro eur per nga dhe me ka te e i'.split(' '),
);
const DATE = /\b\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b/g;
const MONEY = /(\d{1,6}(?:[.,]\d{1,2})?)\s*(?:€|euros?\b|eur\b)?/gi;

const toNumber = (s: string) => Number(s.replace(',', '.'));

export function amountsIn(text: string): number[] {
  return [...text.replace(DATE, ' ').matchAll(MONEY)].map((m) => toNumber(m[1])).filter((n) => n > 0);
}

export function parseLine(raw: string): ReadLine | null {
  const line = raw.trim();
  if (!line) return null;
  const flat = normalize(line);
  if (SKIP.test(flat)) return null;

  const cleaned = line.replace(DATE, ' ').replace(/^\s*(?:\d{1,3}[.)]|[-•*·])\s+/, '');
  const money = [...cleaned.matchAll(MONEY)];
  if (!money.length) return null;
  const pick = money[money.length - 1];
  const amount = toNumber(pick[1]);
  if (!(amount > 0)) return null;

  const words = cleaned
    .replace(pick[0], ' ')
    .replace(/[0-9€:;,.()\-–—/|]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !NOISE.has(normalize(w)));
  const name = words.join(' ').trim();
  if (name.replace(/[^A-Za-zÀ-ÖØ-öø-ÿĀ-ž]/g, '').length < 2) return null;

  return { line, name, amount, kind: EXTRA.test(flat) ? 'extra' : 'yearly' };
}

export function parseList(text: string): ReadLine[] {
  return text
    .split(/\r?\n/)
    .map(parseLine)
    .filter((l): l is ReadLine => !!l);
}
