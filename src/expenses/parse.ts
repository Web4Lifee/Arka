import { formatDate, formatMoney } from '@/lib/format';
import { normalize } from '@/lib/search';

export type ModelReceipt = {
  lines: string[];
  vendor: string;
  total: number;
  date: string;
  items: string;
  category: string;
};

export type Check = { ok: boolean; text: string };

export type ReceiptRead = {
  amount: number;
  vendor: string;
  spentAt: string;
  category: string;
  note: string;
  checks: Check[];
};

const DAY = 86_400_000;
const DATES = /\b\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b|\b\d{4}-\d{2}-\d{2}\b/g;
const TIMES = /\b\d{1,2}:\d{2}(?::\d{2})?\b/g;
const PERCENT = /\d+(?:[.,]\d+)?\s?%/g;

// Receipts come in whatever language the shop prints, so the total line is matched in a few.
const TOTAL = /\b(grand total|total|totali|totale|gesamt|gesamtbetrag|summe|shuma|gjithsej|amount due|to pay|per pagese)\b/;
const NOT_TOTAL = /\b(sub ?-?total|subtotali?|nentotali?|zwischensumme|subtotale|tvsh|vat|tax|mwst|iva|discount|zbritje)\b/;

function toAmount(token: string): number {
  const last = Math.max(token.lastIndexOf('.'), token.lastIndexOf(','));
  if (last < 0) return Number(token);
  const tail = token.length - last - 1;
  if (tail === 3) return Number(token.replace(/[.,]/g, ''));
  const whole = token.slice(0, last).replace(/[.,]/g, '');
  return Number(`${whole}.${token.slice(last + 1)}`);
}

export function amountsOnLine(line: string): number[] {
  const cleaned = line.replace(DATES, ' ').replace(TIMES, ' ').replace(PERCENT, ' ');
  return [...cleaned.matchAll(/\d+(?:[.,]\d+)*/g)]
    .map((m) => toAmount(m[0]))
    .filter((n) => Number.isFinite(n) && n > 0 && n < 1_000_000)
    .map((n) => Math.round(n * 100) / 100);
}

export function findTotal(lines: string[]): { amount: number; line: string } | undefined {
  let best: { amount: number; line: string } | undefined;
  lines.forEach((line, i) => {
    const flat = normalize(line);
    if (!TOTAL.test(flat) || NOT_TOTAL.test(flat)) return;
    let values = amountsOnLine(line);
    let shown = line;
    if (!values.length && i + 1 < lines.length) {
      values = amountsOnLine(lines[i + 1]);
      shown = `${line} ${lines[i + 1]}`;
    }
    const amount = values[values.length - 1];
    if (amount !== undefined && (!best || amount > best.amount)) best = { amount, line: shown.trim() };
  });
  return best;
}

const noon = (y: number, m: number, d: number) => {
  const date = new Date(y, m - 1, d, 12);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d ? date : undefined;
};

const plausible = (d: Date | undefined, now: Date) =>
  d && d.getTime() <= now.getTime() + DAY && d.getTime() >= now.getTime() - 730 * DAY ? d : undefined;

export function dateOnReceipt(lines: string[], now = new Date()): Date | undefined {
  for (const line of lines) {
    const iso = line.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
    if (iso) {
      const d = plausible(noon(+iso[1], +iso[2], +iso[3]), now);
      if (d) return d;
    }
    for (const m of line.matchAll(/\b(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})\b/g)) {
      let day = +m[1];
      let month = +m[2];
      const year = m[3].length === 2 ? 2000 + +m[3] : +m[3];
      if (month > 12 && day <= 12) [day, month] = [month, day];
      const d = plausible(noon(year, month, day), now);
      if (d) return d;
    }
  }
  return undefined;
}

export function parseDay(value: string, now = new Date()): Date | undefined {
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? plausible(noon(+m[1], +m[2], +m[3]), now) : undefined;
}

const HINTS: [RegExp, string[]][] = [
  [/\b(mow\w*|grass|lawn|gardener|trim\w*|hedge)\b/, ['mowing', 'grass', 'garden']],
  [/\b(clean\w*|detergent|broom|trash|garbage|bags?|soap|bleach|leaves|sweep\w*)\b/, ['clean']],
  [/\b(tools?|hardware|paint|seeds?|fertili[sz]er|hose|sprinkler|rake|shovel|suppl\w*|nails|screws)\b/, ['tool', 'suppl']],
  [/\b(repair\w*|fix\w*|plumb\w*|weld\w*|bench\w*|fence|gate|lock|replac\w*)\b/, ['repair']],
  [/\b(electric\w*|power|kwh|lights?|bulbs?|lamps?)\b/, ['electric', 'light']],
];

export function guessCategory(text: string, categories: string[]): string {
  const list = categories.length ? categories : ['Other'];
  const flat = normalize(text);
  for (const [re, keys] of HINTS) {
    if (!re.test(flat)) continue;
    const hit = list.find((c) => keys.some((k) => normalize(c).includes(k)));
    if (hit) return hit;
  }
  const named = list.find((c) => {
    const word = normalize(c).split(/[^a-z]+/)[0];
    return word.length > 3 && flat.includes(word);
  });
  return named ?? list.find((c) => normalize(c) === 'other') ?? list[list.length - 1];
}

export function settleReceipt(model: ModelReceipt, categories: string[], now = new Date()): ReceiptRead {
  const lines = model.lines.map((l) => l.trim()).filter(Boolean);
  const checks: Check[] = [];
  const printed = new Set(lines.flatMap(amountsOnLine));
  const read = Math.round(model.total * 100) / 100;
  const marked = findTotal(lines);

  let amount = read;
  if (marked) {
    amount = marked.amount;
    checks.push(
      marked.amount === read || !(read > 0)
        ? { ok: true, text: `${formatMoney(amount)} is on the total line: “${marked.line}”.` }
        : { ok: false, text: `The AI read ${formatMoney(read)}, but the total line says ${formatMoney(marked.amount)}. Using ${formatMoney(marked.amount)}.` },
    );
  } else if (read > 0 && printed.has(read)) {
    checks.push({ ok: true, text: `${formatMoney(read)} is printed on the receipt.` });
  } else if (read > 0) {
    checks.push({ ok: false, text: `${formatMoney(read)} isn’t printed on the receipt. Check the amount.` });
  } else {
    checks.push({ ok: false, text: 'No total found. Enter the amount.' });
  }

  const text = lines.join(' ');
  const modelDate = parseDay(model.date, now);
  const grounded =
    modelDate && text.includes(String(modelDate.getDate())) && text.includes(String(modelDate.getFullYear()).slice(2));
  const date = dateOnReceipt(lines, now) ?? (grounded ? modelDate : undefined);
  if (date) checks.push({ ok: true, text: `Date ${formatDate(date)} is on the receipt.` });
  else checks.push({ ok: false, text: 'No date found on the receipt, so it’s set to today.' });

  const vendor = model.vendor.trim() || lines.find((l) => /[a-z]{3}/i.test(l) && !/\d/.test(l)) || '';
  const note = model.items.trim();
  const category = categories.includes(model.category)
    ? model.category
    : guessCategory(`${vendor} ${note} ${text}`, categories);

  return {
    amount: amount > 0 ? amount : 0,
    vendor: vendor.slice(0, 60),
    spentAt: (date ?? new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12)).toISOString(),
    category,
    note: note.slice(0, 120),
    checks,
  };
}
