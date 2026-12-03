import { dropAllPhotos, dropPhoto } from '@/expenses/photos';
import { capitalize } from '@/lib/format';
import { activeSeasonYear, currentSeason, nextSeasonDate, nextSeasonYear, seasonOfDate } from '@/lib/season';
import type { Expense, ExpenseInput, Person, PersonInput, Settings, Ticket } from '@/lib/types';

import { db } from './client';
import { changed } from './live';
import { isSkipped, readExpense, readPerson, readSeasons, readSettings, readTicket, toCents } from './queries';

export class DataError extends Error {}

export type NewPayment = {
  personId: string;
  amount: number;
  reasons: string[];
  note?: string;
  settleTicketId?: string;
  asAnnual?: boolean;
};

const now = () => new Date().toISOString();

export function newId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

function cleanPerson(input: PersonInput): PersonInput {
  return {
    firstName: capitalize(input.firstName),
    fatherName: capitalize(input.fatherName),
    lastName: capitalize(input.lastName),
  };
}

function insertTicket(t: Omit<Ticket, 'number'>): Ticket {
  const res = db.runSync(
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
    t.note?.trim() || null,
    t.createdAt,
    t.paidAt ?? null,
  );
  return { ...t, number: res.lastInsertRowId };
}

function hasAnnual(personId: string, season: number) {
  return !!db.getFirstSync("SELECT 1 FROM tickets WHERE person_id = ? AND season = ? AND kind = 'annual'", personId, season);
}

function openAnnual(personId: string, season: number, settings: Settings) {
  if (hasAnnual(personId, season) || isSkipped(personId, season)) return false;
  insertTicket({
    id: newId(),
    personId,
    kind: 'annual',
    season,
    amount: settings.annualFee,
    due: settings.annualFee,
    reasons: settings.reasons.slice(0, 1),
    status: 'unpaid',
    createdAt: now(),
  });
  return true;
}

export function addPerson(input: PersonInput): Person {
  const p = cleanPerson(input);
  const person: Person = { id: newId(), ...p, createdAt: now() };
  db.withTransactionSync(() => {
    db.runSync(
      'INSERT INTO people (id, first_name, father_name, last_name, created_at) VALUES (?, ?, ?, ?, ?)',
      person.id,
      person.firstName,
      person.fatherName,
      person.lastName,
      person.createdAt,
    );
    const season = currentSeason(readSeasons());
    if (season) openAnnual(person.id, season.year, readSettings());
  });
  changed();
  return person;
}

export function updatePerson(id: string, input: PersonInput) {
  const p = cleanPerson(input);
  db.runSync(
    'UPDATE people SET first_name = ?, father_name = ?, last_name = ? WHERE id = ?',
    p.firstName,
    p.fatherName,
    p.lastName,
    id,
  );
  changed();
}

export function deletePerson(id: string) {
  db.runSync('DELETE FROM people WHERE id = ?', id);
  changed();
}

export function createPayment(input: NewPayment): Ticket {
  if (!readPerson(input.personId)) throw new DataError('This person no longer exists.');
  if (!(input.amount > 0)) throw new DataError('The amount must be more than 0.');

  const paidAt = now();
  const note = input.note?.trim() || undefined;
  let ticket: Ticket;

  if (input.settleTicketId) {
    const open = readTicket(input.settleTicketId);
    if (!open || open.status === 'paid') throw new DataError('This receipt is already paid.');
    db.runSync(
      "UPDATE tickets SET status = 'paid', amount_cents = ?, reasons = ?, note = ?, paid_at = ? WHERE id = ?",
      toCents(input.amount),
      JSON.stringify(input.reasons),
      note ?? null,
      paidAt,
      open.id,
    );
    ticket = { ...open, status: 'paid', amount: input.amount, reasons: input.reasons, note, paidAt };
  } else {
    const settings = readSettings();
    const season = activeSeasonYear(readSeasons(), settings);
    if (input.asAnnual && hasAnnual(input.personId, season)) {
      throw new DataError('This person already has the yearly fee for this season.');
    }
    ticket = insertTicket({
      id: newId(),
      personId: input.personId,
      kind: input.asAnnual ? 'annual' : 'payment',
      season,
      amount: input.amount,
      due: input.asAnnual ? settings.annualFee : undefined,
      reasons: input.reasons,
      status: 'paid',
      note,
      createdAt: paidAt,
      paidAt,
    });
  }
  changed();
  return ticket;
}

export function markPaid(ticketId: string, amount?: number) {
  const t = readTicket(ticketId);
  if (!t) return;
  db.runSync(
    "UPDATE tickets SET status = 'paid', amount_cents = ?, paid_at = ? WHERE id = ?",
    toCents(amount ?? t.amount),
    now(),
    ticketId,
  );
  changed();
}

export function updateTicketAmount(ticketId: string, amount: number) {
  if (!(amount > 0)) throw new DataError('The amount must be more than 0.');
  db.runSync('UPDATE tickets SET amount_cents = ? WHERE id = ?', toCents(amount), ticketId);
  changed();
}

export function markUnpaid(ticketId: string) {
  const t = readTicket(ticketId);
  if (!t || t.kind !== 'annual') return;
  db.runSync(
    "UPDATE tickets SET status = 'unpaid', amount_cents = ?, paid_at = NULL WHERE id = ?",
    toCents(t.due ?? t.amount),
    ticketId,
  );
  changed();
}

export function deleteTicket(ticketId: string) {
  const t = readTicket(ticketId);
  if (!t) return;
  db.withTransactionSync(() => {
    db.runSync('DELETE FROM tickets WHERE id = ?', ticketId);
    if (t.kind === 'annual') {
      db.runSync('INSERT OR IGNORE INTO skipped_annual (person_id, season) VALUES (?, ?)', t.personId, t.season);
    }
  });
  changed();
}

export function updateSettings(patch: Partial<Settings>) {
  db.withTransactionSync(() => {
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) continue;
      db.runSync('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', key, JSON.stringify(value));
    }
  });
  changed();
}

export function addReason(reason: string): boolean {
  const value = reason.trim();
  const { reasons } = readSettings();
  if (!value || reasons.some((r) => r.toLowerCase() === value.toLowerCase())) return false;
  updateSettings({ reasons: [...reasons, value] });
  return true;
}

export function removeReason(reason: string) {
  updateSettings({ reasons: readSettings().reasons.filter((r) => r !== reason) });
}

function startNextSeason(): { season: number; created: number } {
  const settings = readSettings();
  const year = nextSeasonYear(readSeasons(), settings);
  let created = 0;
  db.withTransactionSync(() => {
    db.runSync('INSERT INTO seasons (year, month, started_at) VALUES (?, ?, ?)', year, settings.seasonStartMonth, now());
    const ids = db.getAllSync<{ id: string }>('SELECT id FROM people');
    for (const { id } of ids) if (openAnnual(id, year, settings)) created++;
  });
  return { season: year, created };
}

export function startSeason() {
  const result = startNextSeason();
  changed();
  return result;
}

export function startDueSeasons(): number {
  let started = 0;
  while (started < 12 && nextSeasonDate(readSeasons(), readSettings()) <= new Date()) {
    startNextSeason();
    started++;
  }
  if (started) changed();
  return started;
}

const DAY = 86_400_000;

function cleanExpense(input: ExpenseInput) {
  const amount = Math.round(input.amount * 100) / 100;
  if (!(amount > 0)) throw new DataError('The amount must be more than 0.');
  const category = input.category.trim();
  if (!category) throw new DataError('Pick a category.');
  const at = new Date(input.spentAt);
  if (Number.isNaN(at.getTime())) throw new DataError('The date isn’t valid.');
  if (at.getTime() > Date.now() + DAY) throw new DataError('The date is in the future.');
  return {
    amount,
    category,
    vendor: input.vendor.trim(),
    note: input.note?.trim() || undefined,
    spentAt: at.toISOString(),
    season: seasonOfDate(at, readSeasons(), readSettings()),
  };
}

export function addExpense(input: ExpenseInput): Expense {
  const e = cleanExpense(input);
  const expense: Expense = { id: newId(), ...e, photo: input.photo, source: input.source ?? 'manual', createdAt: now() };
  db.runSync(
    `INSERT INTO expenses (id, season, amount_cents, category, vendor, note, spent_at, photo, source, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    expense.id,
    expense.season,
    toCents(expense.amount),
    expense.category,
    expense.vendor,
    expense.note ?? null,
    expense.spentAt,
    expense.photo ?? null,
    expense.source,
    expense.createdAt,
  );
  changed();
  return expense;
}

export function updateExpense(id: string, input: ExpenseInput) {
  const old = readExpense(id);
  if (!old) throw new DataError('This expense no longer exists.');
  const e = cleanExpense(input);
  const photo = input.photo === undefined ? old.photo : input.photo || undefined;
  db.runSync(
    'UPDATE expenses SET season = ?, amount_cents = ?, category = ?, vendor = ?, note = ?, spent_at = ?, photo = ? WHERE id = ?',
    e.season,
    toCents(e.amount),
    e.category,
    e.vendor,
    e.note ?? null,
    e.spentAt,
    photo ?? null,
    id,
  );
  if (old.photo && old.photo !== photo) dropPhoto(old.photo);
  changed();
}

export function updateExpenseAmount(id: string, amount: number) {
  if (!(amount > 0)) throw new DataError('The amount must be more than 0.');
  db.runSync('UPDATE expenses SET amount_cents = ? WHERE id = ?', toCents(amount), id);
  changed();
}

export function deleteExpense(id: string) {
  const old = readExpense(id);
  if (!old) return;
  db.runSync('DELETE FROM expenses WHERE id = ?', id);
  dropPhoto(old.photo);
  changed();
}

export function addCategory(name: string): boolean {
  const value = name.trim();
  const { expenseCategories } = readSettings();
  if (!value || expenseCategories.some((c) => c.toLowerCase() === value.toLowerCase())) return false;
  updateSettings({ expenseCategories: [...expenseCategories, value] });
  return true;
}

export function removeCategory(name: string) {
  updateSettings({ expenseCategories: readSettings().expenseCategories.filter((c) => c !== name) });
}

export function wipeEverything() {
  db.withTransactionSync(() => {
    db.execSync(`
      DELETE FROM tickets;
      DELETE FROM skipped_annual;
      DELETE FROM people;
      DELETE FROM seasons;
      DELETE FROM settings;
      DELETE FROM chat;
      DELETE FROM expenses;
      DELETE FROM sqlite_sequence WHERE name = 'tickets';
    `);
  });
  dropAllPhotos();
  changed();
}
