import type { Expense, Person, SeasonRecord, Settings, Ticket } from '@/lib/types';

import { db } from './client';
import { liveQuery } from './live';

export const DEFAULT_SETTINGS: Settings = {
  adminName: 'Admin',
  organization: 'Yard Maintenance',
  goal: 2500,
  annualFee: 35,
  seasonStartMonth: 9,
  seasonStartYear: 2027,
  reasons: ['Yard maintenance', 'Grass mowing', 'Cleaning'],
  expenseCategories: ['Grass mowing', 'Cleaning', 'Tools & supplies', 'Repairs', 'Electricity', 'Other'],
  paperWidth: 58,
};

type ExpenseRow = {
  id: string;
  season: number;
  amount_cents: number;
  category: string;
  vendor: string;
  note: string | null;
  spent_at: string;
  photo: string | null;
  source: Expense['source'];
  created_at: string;
};

type PersonRow = {
  id: string;
  first_name: string;
  father_name: string;
  last_name: string;
  created_at: string;
};

type TicketRow = {
  id: string;
  number: number;
  person_id: string;
  kind: Ticket['kind'];
  season: number;
  amount_cents: number;
  due_cents: number | null;
  reasons: string;
  status: Ticket['status'];
  note: string | null;
  created_at: string;
  paid_at: string | null;
};

export const toCents = (euros: number) => Math.round(euros * 100);
const toEuros = (cents: number) => cents / 100;

function parseList(json: string): string[] {
  try {
    const value = JSON.parse(json);
    return Array.isArray(value) ? value.filter((v) => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

const mapPerson = (r: PersonRow): Person => ({
  id: r.id,
  firstName: r.first_name,
  fatherName: r.father_name,
  lastName: r.last_name,
  createdAt: r.created_at,
});

const mapTicket = (r: TicketRow): Ticket => ({
  id: r.id,
  number: r.number,
  personId: r.person_id,
  kind: r.kind,
  season: r.season,
  amount: toEuros(r.amount_cents),
  due: r.due_cents === null ? undefined : toEuros(r.due_cents),
  reasons: parseList(r.reasons),
  status: r.status,
  note: r.note ?? undefined,
  createdAt: r.created_at,
  paidAt: r.paid_at ?? undefined,
});

export function readPeople(): Person[] {
  return db.getAllSync<PersonRow>('SELECT * FROM people ORDER BY first_name, last_name').map(mapPerson);
}

export function readPerson(id: string): Person | undefined {
  const row = db.getFirstSync<PersonRow>('SELECT * FROM people WHERE id = ?', id);
  return row ? mapPerson(row) : undefined;
}

export function readTickets(): Ticket[] {
  return db.getAllSync<TicketRow>('SELECT * FROM tickets ORDER BY number').map(mapTicket);
}

export function readTicket(id: string): Ticket | undefined {
  const row = db.getFirstSync<TicketRow>('SELECT * FROM tickets WHERE id = ?', id);
  return row ? mapTicket(row) : undefined;
}

const mapExpense = (r: ExpenseRow): Expense => ({
  id: r.id,
  season: r.season,
  amount: toEuros(r.amount_cents),
  category: r.category,
  vendor: r.vendor,
  note: r.note ?? undefined,
  spentAt: r.spent_at,
  photo: r.photo ?? undefined,
  source: r.source,
  createdAt: r.created_at,
});

export function readExpenses(): Expense[] {
  return db.getAllSync<ExpenseRow>('SELECT * FROM expenses ORDER BY spent_at DESC, created_at DESC').map(mapExpense);
}

export function readExpense(id: string): Expense | undefined {
  const row = db.getFirstSync<ExpenseRow>('SELECT * FROM expenses WHERE id = ?', id);
  return row ? mapExpense(row) : undefined;
}

export function readSeasons(): SeasonRecord[] {
  return db
    .getAllSync<{ year: number; month: number; started_at: string }>('SELECT * FROM seasons ORDER BY year')
    .map((r) => ({ year: r.year, month: r.month, startedAt: r.started_at }));
}

export function readSettings(): Settings {
  const rows = db.getAllSync<{ key: string; value: string }>('SELECT key, value FROM settings');
  const saved: Record<string, unknown> = {};
  for (const { key, value } of rows) {
    try {
      saved[key] = JSON.parse(value);
    } catch {}
  }
  return { ...DEFAULT_SETTINGS, ...(saved as Partial<Settings>) };
}

export function isSkipped(personId: string, season: number): boolean {
  return !!db.getFirstSync('SELECT 1 FROM skipped_annual WHERE person_id = ? AND season = ?', personId, season);
}

export const usePeople = liveQuery(readPeople);
export const useTickets = liveQuery(readTickets);
export const useSeasons = liveQuery(readSeasons);
export const useSettings = liveQuery(readSettings);
export const useExpenses = liveQuery(readExpenses);
