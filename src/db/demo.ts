import type { Expense, Ticket } from '@/lib/types';

import { newId } from './actions';
import { db } from './client';
import { changed } from './live';
import { DEFAULT_SETTINGS, readSettings, toCents } from './queries';

const FIRST = [
  'Arben', 'Drita', 'Fatmir', 'Valbona', 'Besnik', 'Mimoza', 'Ilir', 'Teuta', 'Gëzim', 'Shpresa', 'Luan', 'Arta',
  'Blerim', 'Lirie', 'Agron', 'Vjosa', 'Dardan', 'Elira', 'Kushtrim', 'Merita', 'Driton', 'Fitore', 'Bekim', 'Nora',
];
const FATHER = ['Ismet', 'Halil', 'Rexhep', 'Sami', 'Agim', 'Fadil', 'Bajram', 'Naim', 'Ramadan', 'Xhevdet', 'Hysen', 'Skender', 'Adem', 'Shaban'];
const LAST = [
  'Krasniqi', 'Gashi', 'Berisha', 'Hoxha', 'Çelaj', 'Shala', 'Morina', 'Kelmendi', 'Rama', 'Bytyqi', 'Thaçi', 'Zeqiri',
  'Hasani', 'Ahmeti', 'Kastrati', 'Mustafa', 'Sylejmani', 'Osmani',
];
const NOTES = ['Paid in cash', 'For the yard lights', 'Gift for the new benches', 'Also covered last year', 'Will bring the invoice'];

const DAY = 86_400_000;
const random = (min: number, max: number) => min + Math.random() * (max - min);
const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];
const chance = (p: number) => Math.random() < p;
const iso = (ms: number) => new Date(ms).toISOString();
const seasonStart = (year: number) => new Date(year, 9, 1, 9).getTime();

type Row = Omit<Ticket, 'number'>;

function makeExpenses(year: number, now: number, categories: string[]): Expense[] {
  const list: Expense[] = [];
  const cat = (name: string) => categories.find((c) => c.toLowerCase() === name.toLowerCase()) ?? categories[0] ?? name;
  const add = (month: number, day: number, amount: number, category: string, vendor: string, note: string) => {
    const at = new Date(year, 9 + month, day, 9 + Math.floor(random(0, 8)), Math.floor(random(0, 60))).getTime();
    if (at > now) return;
    list.push({
      id: newId(),
      season: year,
      amount,
      category: cat(category),
      vendor,
      note,
      spentAt: iso(at),
      source: 'manual',
      createdAt: iso(at + random(60_000, 6 * 3_600_000)),
    });
  };
  add(0, 10 + Math.floor(random(0, 10)), pick([40, 45]), 'Cleaning', 'Clean Yard Co.', 'Autumn leaf cleanup');
  add(1, 8 + Math.floor(random(0, 10)), pick([40, 45]), 'Cleaning', 'Clean Yard Co.', 'Leaf cleanup');
  for (const m of [0, 3, 6, 9]) add(m, 2 + Math.floor(random(0, 20)), pick([12, 14.5, 16, 18.9]), 'Cleaning', 'Corner Market', 'Trash bags and detergent');
  for (const m of [1, 3, 5, 7, 9, 11]) add(m, 18 + Math.floor(random(0, 8)), pick([11.4, 12.8, 13.6]), 'Electricity', 'Power company', 'Yard lights');
  for (const m of [7, 8, 9, 10, 11]) add(m, 3 + Math.floor(random(0, 12)), 40, 'Grass mowing', 'Gardener Blerim', 'Mowing');
  add(5, 15 + Math.floor(random(0, 10)), 35, 'Tools & supplies', 'Hardware Store', 'Hose and sprinkler');
  add(6, 1 + Math.floor(random(0, 6)), 28, 'Tools & supplies', 'Hardware Store', 'Grass seed');
  add(7, 10 + Math.floor(random(0, 10)), 60, 'Repairs', 'Fix-it Ilir', 'Bench repair');
  return list;
}

function makePeople(count: number, firstSeason: number, lastSeason: number) {
  const used = new Set<string>();
  const people: { id: string; firstName: string; fatherName: string; lastName: string; createdAt: number }[] = [];
  const now = Date.now();
  const lateFrom = seasonStart(lastSeason) + 5 * DAY;
  const lateTo = now - DAY;
  while (people.length < count) {
    const firstName = pick(FIRST);
    const lastName = pick(LAST);
    const key = `${firstName} ${lastName}`;
    if (used.has(key)) continue;
    used.add(key);
    const late = people.length >= count - 3 && lateTo > lateFrom;
    const createdAt = late
      ? random(lateFrom, lateTo)
      : random(seasonStart(firstSeason) - 40 * DAY, seasonStart(firstSeason) - DAY);
    people.push({ id: newId(), firstName, fatherName: pick(FATHER), lastName, createdAt });
  }
  return people;
}

export function seedDemoData() {
  const settings = readSettings();
  const fee = settings.annualFee;
  const reasons = settings.reasons.length ? settings.reasons : DEFAULT_SETTINGS.reasons;
  const extraReasons = reasons.length > 1 ? reasons.slice(1) : reasons;
  const today = new Date();
  const current = today.getMonth() >= 9 ? today.getFullYear() : today.getFullYear() - 1;
  const years = [current - 1, current];
  const now = Date.now();

  const people = makePeople(22, years[0], current);
  const tickets: Row[] = [];

  for (const year of years) {
    const from = seasonStart(year);
    const to = Math.min(now, seasonStart(year + 1));
    const paidShare = year === current ? 0.55 : 0.9;

    for (const p of people) {
      if (p.createdAt > to) continue;
      const created = Math.max(from, p.createdAt) + random(60_000, 3_600_000);
      const paid = chance(paidShare);
      const amount = paid && chance(0.15) ? pick([40, 45, 50]) : fee;
      tickets.push({
        id: newId(),
        personId: p.id,
        kind: 'annual',
        season: year,
        amount,
        due: fee,
        reasons: reasons.slice(0, 1),
        status: paid ? 'paid' : 'unpaid',
        note: paid && chance(0.1) ? pick(NOTES) : undefined,
        createdAt: iso(created),
        paidAt: paid ? iso(random(created, Math.min(to, created + 120 * DAY))) : undefined,
      });

      if (chance(0.25)) {
        const when = random(Math.max(from, p.createdAt), to);
        tickets.push({
          id: newId(),
          personId: p.id,
          kind: 'payment',
          season: year,
          amount: pick([10, 15, 20, 25, 30, 50]),
          reasons: chance(0.3) ? extraReasons.slice(0, 2) : [pick(extraReasons)],
          status: 'paid',
          note: chance(0.3) ? pick(NOTES) : undefined,
          createdAt: iso(when),
          paidAt: iso(when),
        });
      }
    }
  }

  tickets.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const expenses = years.flatMap((year) => makeExpenses(year, now, settings.expenseCategories));

  db.withTransactionSync(() => {
    db.runSync('DELETE FROM seasons');
    db.runSync('DELETE FROM skipped_annual');
    for (const [key, value] of Object.entries({ seasonStartYear: years[0], seasonStartMonth: 9 })) {
      db.runSync('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', key, JSON.stringify(value));
    }
    for (const year of years) {
      db.runSync('INSERT INTO seasons (year, month, started_at) VALUES (?, 9, ?)', year, iso(seasonStart(year)));
    }
    for (const p of people) {
      db.runSync(
        'INSERT INTO people (id, first_name, father_name, last_name, created_at) VALUES (?, ?, ?, ?, ?)',
        p.id,
        p.firstName,
        p.fatherName,
        p.lastName,
        iso(p.createdAt),
      );
    }
    for (const t of tickets) {
      db.runSync(
        `INSERT INTO tickets (id, person_id, kind, season, amount_cents, due_cents, reasons, status, note, created_at, paid_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        t.id,
        t.personId,
        t.kind,
        t.season,
        toCents(t.amount),
        t.due === undefined ? null : toCents(t.due),
        JSON.stringify(t.reasons),
        t.status,
        t.note ?? null,
        t.createdAt,
        t.paidAt ?? null,
      );
    }
    for (const e of expenses) {
      db.runSync(
        `INSERT INTO expenses (id, season, amount_cents, category, vendor, note, spent_at, photo, source, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
        e.id,
        e.season,
        toCents(e.amount),
        e.category,
        e.vendor,
        e.note ?? null,
        e.spentAt,
        e.source,
        e.createdAt,
      );
    }
  });
  changed();
}

export function seedOnFirstRun() {
  if (db.getFirstSync("SELECT 1 FROM meta WHERE key = 'seeded'")) return;
  const empty = !db.getFirstSync('SELECT 1 FROM people LIMIT 1');
  if (empty) seedDemoData();
  db.runSync("INSERT OR REPLACE INTO meta (key, value) VALUES ('seeded', ?)", new Date().toISOString());
}
