import { buildSeasonInfo } from '@/data/seasons';
import {
  addExpense,
  addPerson,
  createPayment,
  deleteExpense,
  deletePerson,
  deleteTicket,
  startSeason,
  updateExpenseAmount,
  updateSettings,
  updateTicketAmount,
} from '@/db/actions';
import { readExpense, readPeople, readPerson, readSeasons, readSettings, readTicket, readTickets } from '@/db/queries';
import { guessCategory, parseDay } from '@/expenses/parse';
import { capitalize, formatDate, formatMoney, fullName, MONTHS, receiptNumber } from '@/lib/format';
import { seasonStart, seasonStartLabel } from '@/lib/season';
import { normalize } from '@/lib/search';

export type PaymentDraft = {
  kind: 'payment';
  personId: string;
  personName: string;
  amount: number;
  annual: boolean;
  settleTicketId?: string;
  seasonLabel: string;
  reasons: string[];
  note?: string;
};

export type PersonDraft = {
  kind: 'person';
  firstName: string;
  fatherName: string;
  lastName: string;
};

export type DeletePersonDraft = {
  kind: 'deletePerson';
  personId: string;
  personName: string;
  tickets: number;
  paidTotal: number;
};

export type DeletePaymentDraft = {
  kind: 'deletePayment';
  ticketId: string;
  number: number;
  personName: string;
  amount: number;
  what: string;
  date: string;
};

export type EditPaymentDraft = {
  kind: 'editPayment';
  ticketId: string;
  number: number;
  personName: string;
  from: number;
  to: number;
  what: string;
};

export type SeasonDraft = {
  kind: 'season';
  action: 'start' | 'month' | 'year';
  title: string;
  detail: string;
  month?: number;
  year?: number;
};

export type SettingDraft = {
  kind: 'setting';
  key: 'annualFee' | 'goal';
  from: number;
  to: number;
};

export type ExpenseDraft = {
  kind: 'expense';
  amount: number;
  category: string;
  vendor: string;
  note?: string;
  spentAt: string;
};

export type DeleteExpenseDraft = {
  kind: 'deleteExpense';
  expenseId: string;
  amount: number;
  label: string;
  category: string;
  date: string;
};

export type EditExpenseDraft = {
  kind: 'editExpense';
  expenseId: string;
  label: string;
  date: string;
  from: number;
  to: number;
};

export type ReportDraft = {
  kind: 'report';
  season: number;
  seasonLabel: string;
};

export type Draft = (
  | PaymentDraft
  | PersonDraft
  | DeletePersonDraft
  | DeletePaymentDraft
  | EditPaymentDraft
  | SeasonDraft
  | SettingDraft
  | ExpenseDraft
  | DeleteExpenseDraft
  | EditExpenseDraft
  | ReportDraft
) & {
  id: string;
  state: 'pending' | 'saved' | 'dismissed';
  savedId?: string;
};

export const CHANGE_ACTIONS = [
  'deletePerson',
  'deletePayment',
  'editPayment',
  'startSeason',
  'setSeasonMonth',
  'setFirstSeasonYear',
  'setYearlyFee',
  'setGoal',
  'deleteExpense',
  'editExpense',
  'seasonReport',
] as const;

export type ChangeInput = {
  action: (typeof CHANGE_ACTIONS)[number];
  personId?: string;
  paymentId?: string;
  expenseId?: string;
  amount?: number;
  month?: number;
  year?: number;
};

type Result<T> = { ok: true; draft: T } | { ok: false; error: string };

const draftId = () => Math.random().toString(36).slice(2, 10);

export type Claimed = { tickets: Set<string>; newAnnual: Set<string> };

export function planPayment(input: {
  personId: string;
  amount: number;
  type: 'yearly' | 'extra';
  note?: string;
  reason?: string;
  claimed?: Claimed;
}): Result<Draft> {
  const person = readPerson(input.personId);
  if (!person) return { ok: false, error: 'No person with that id. Call findPeople first and use the id it returns.' };
  if (!(input.amount > 0)) return { ok: false, error: 'The amount must be more than 0.' };

  const settings = readSettings();
  const info = buildSeasonInfo(readSeasons(), settings);
  const own = readTickets().filter((t) => t.personId === person.id && t.kind === 'annual');
  const reason = settings.reasons.find((r) => input.reason && normalize(r) === normalize(input.reason));
  const reasons = reason ? [reason] : settings.reasons.slice(0, 1);
  const base = {
    id: draftId(),
    state: 'pending' as const,
    kind: 'payment' as const,
    personId: person.id,
    personName: fullName(person),
    amount: Math.round(input.amount * 100) / 100,
    reasons,
    note: input.note?.trim() || undefined,
  };

  if (input.type === 'extra') {
    return { ok: true, draft: { ...base, annual: false, seasonLabel: info.label(info.active) } };
  }

  const open = own
    .filter((t) => t.status === 'unpaid' && !input.claimed?.tickets.has(t.id))
    .sort((a, b) => a.season - b.season)[0];
  if (open) {
    return { ok: true, draft: { ...base, annual: true, settleTicketId: open.id, seasonLabel: info.label(open.season) } };
  }
  if (own.some((t) => t.season === info.active) || input.claimed?.newAnnual.has(person.id)) {
    return {
      ok: false,
      error: `${base.personName} already paid the yearly fee for ${info.label(info.active)}. Suggest an extra payment instead.`,
    };
  }
  return { ok: true, draft: { ...base, annual: true, seasonLabel: info.label(info.active) } };
}

export function planPerson(input: { firstName: string; fatherName: string; lastName: string }): Result<Draft> {
  const firstName = capitalize(input.firstName);
  const fatherName = capitalize(input.fatherName);
  const lastName = capitalize(input.lastName);
  if (!firstName || !fatherName || !lastName) {
    return { ok: false, error: "Ask for the first name, the father's name and the last name." };
  }
  const key = [firstName, fatherName, lastName].map(normalize).join('|');
  const twin = readPeople().find((p) => [p.firstName, p.fatherName, p.lastName].map(normalize).join('|') === key);
  if (twin) return { ok: false, error: `${fullName(twin)} is already registered (id ${twin.id}).` };
  return { ok: true, draft: { id: draftId(), state: 'pending', kind: 'person', firstName, fatherName, lastName } };
}

const base = () => ({ id: draftId(), state: 'pending' as const });

export function planExpense(input: { amount: number; category?: string; vendor?: string; date?: string; note?: string }): Result<Draft> {
  const amount = Math.round(input.amount * 100) / 100;
  if (!(amount > 0)) return { ok: false, error: 'The amount must be more than 0.' };
  const { expenseCategories } = readSettings();
  const vendor = (input.vendor ?? '').trim();
  const note = input.note?.trim() || undefined;
  const named = expenseCategories.find((c) => input.category && normalize(c) === normalize(input.category));
  const category = named ?? guessCategory(`${input.category ?? ''} ${vendor} ${note ?? ''}`, expenseCategories);
  let day: Date | undefined;
  if (input.date) {
    day = parseDay(input.date);
    if (!day) return { ok: false, error: 'Give the date as YYYY-MM-DD, not in the future and not older than two years.' };
  }
  const now = new Date();
  const spentAt = (day ?? new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12)).toISOString();
  return { ok: true, draft: { ...base(), kind: 'expense', amount, category, vendor, note, spentAt } };
}
const isPast = (year: number, month: number) => seasonStart(year, month) <= new Date();

export function planChange(input: ChangeInput): Result<Draft> {
  const settings = readSettings();
  const seasons = readSeasons();
  const info = buildSeasonInfo(seasons, settings);

  switch (input.action) {
    case 'deletePerson': {
      const person = input.personId ? readPerson(input.personId) : undefined;
      if (!person) return { ok: false, error: 'No person with that id. Call findPeople first.' };
      const own = readTickets().filter((t) => t.personId === person.id);
      return {
        ok: true,
        draft: {
          ...base(),
          kind: 'deletePerson',
          personId: person.id,
          personName: fullName(person),
          tickets: own.length,
          paidTotal: own.filter((t) => t.status === 'paid').reduce((a, t) => a + t.amount, 0),
        },
      };
    }

    case 'deletePayment':
    case 'editPayment': {
      const ticket = input.paymentId ? readTicket(input.paymentId) : undefined;
      if (!ticket) return { ok: false, error: 'No payment with that id. Use the payment ids from findPeople or recentPayments.' };
      const person = readPerson(ticket.personId);
      const personName = person ? fullName(person) : '—';
      const what = ticket.kind === 'annual' ? `Yearly fee ${info.label(ticket.season)}` : 'Extra payment';
      if (input.action === 'deletePayment') {
        return {
          ok: true,
          draft: {
            ...base(),
            kind: 'deletePayment',
            ticketId: ticket.id,
            number: ticket.number,
            personName,
            amount: ticket.amount,
            what: ticket.status === 'paid' ? what : `${what} (unpaid)`,
            date: formatDate(ticket.paidAt ?? ticket.createdAt),
          },
        };
      }
      if (!(input.amount !== undefined && input.amount > 0)) return { ok: false, error: 'Give the new amount in euros.' };
      if (input.amount === ticket.amount) return { ok: false, error: `That payment is already ${formatMoney(ticket.amount)}.` };
      return {
        ok: true,
        draft: {
          ...base(),
          kind: 'editPayment',
          ticketId: ticket.id,
          number: ticket.number,
          personName,
          from: ticket.amount,
          to: Math.round(input.amount * 100) / 100,
          what,
        },
      };
    }

    case 'deleteExpense':
    case 'editExpense': {
      const expense = input.expenseId ? readExpense(input.expenseId) : undefined;
      if (!expense) return { ok: false, error: 'No expense with that id. Use the expense ids from findExpenses.' };
      const label = expense.vendor || expense.category;
      const date = formatDate(expense.spentAt);
      if (input.action === 'deleteExpense') {
        return {
          ok: true,
          draft: { ...base(), kind: 'deleteExpense', expenseId: expense.id, amount: expense.amount, label, category: expense.category, date },
        };
      }
      if (!(input.amount !== undefined && input.amount > 0)) return { ok: false, error: 'Give the new amount in euros.' };
      if (input.amount === expense.amount) return { ok: false, error: `That expense is already ${formatMoney(expense.amount)}.` };
      return {
        ok: true,
        draft: { ...base(), kind: 'editExpense', expenseId: expense.id, label, date, from: expense.amount, to: Math.round(input.amount * 100) / 100 },
      };
    }

    case 'seasonReport': {
      const known = new Set([info.active, ...readTickets().map((t) => t.season)]);
      const season = input.year !== undefined && known.has(input.year) ? input.year : info.active;
      return { ok: true, draft: { ...base(), kind: 'report', season, seasonLabel: info.label(season) } };
    }

    case 'startSeason': {
      const label = info.label(info.nextYear);
      const people = readPeople().length;
      const closes = info.current ? ` Season ${info.label(info.current.year)} closes.` : '';
      return {
        ok: true,
        draft: {
          ...base(),
          kind: 'season',
          action: 'start',
          title: `Start season ${label} now`,
          detail: `Creates ${people} unpaid receipts (${formatMoney(settings.annualFee)} each).${closes}`,
        },
      };
    }

    case 'setSeasonMonth': {
      const month = (input.month ?? 0) - 1;
      if (month < 0 || month > 11) return { ok: false, error: 'Give the month as a number from 1 to 12.' };
      if (month === settings.seasonStartMonth) return { ok: false, error: `The season already starts in ${MONTHS[month]}.` };
      if (isPast(info.nextYear, month)) {
        return { ok: false, error: `${MONTHS[month]} ${info.nextYear} has already started. Offer to start the season now instead.` };
      }
      return {
        ok: true,
        draft: {
          ...base(),
          kind: 'season',
          action: 'month',
          month,
          title: `Season ${info.label(info.nextYear)} starts on ${seasonStartLabel(info.nextYear, month)}`,
          detail: `Was: ${seasonStartLabel(info.nextYear, settings.seasonStartMonth)}.`,
        },
      };
    }

    case 'setFirstSeasonYear': {
      if (info.current) return { ok: false, error: 'A season has already started, so the year now follows on its own. Only the start month can change.' };
      const year = input.year ?? 0;
      if (year < 2000 || year > 2100) return { ok: false, error: 'Give a year such as 2027.' };
      if (isPast(year, settings.seasonStartMonth)) {
        return { ok: false, error: `${seasonStartLabel(year, settings.seasonStartMonth)} is in the past. Offer to start the season now instead.` };
      }
      return {
        ok: true,
        draft: {
          ...base(),
          kind: 'season',
          action: 'year',
          year,
          title: `First season starts on ${seasonStartLabel(year, settings.seasonStartMonth)}`,
          detail: `Was: ${seasonStartLabel(settings.seasonStartYear, settings.seasonStartMonth)}.`,
        },
      };
    }

    case 'setYearlyFee':
    case 'setGoal': {
      const key = input.action === 'setGoal' ? 'goal' : 'annualFee';
      const to = Math.round((input.amount ?? 0) * 100) / 100;
      if (!(to > 0)) return { ok: false, error: 'Give the new amount in euros.' };
      if (to === settings[key]) return { ok: false, error: `It is already ${formatMoney(to)}.` };
      return { ok: true, draft: { ...base(), kind: 'setting', key, from: settings[key], to } };
    }
  }
}

export function describeDraft(d: Draft): string {
  switch (d.kind) {
    case 'person':
      return `register ${d.firstName} (${d.fatherName}) ${d.lastName}`;
    case 'payment':
      return `${formatMoney(d.amount)} from ${d.personName} (${d.annual ? `yearly fee ${d.seasonLabel}` : 'extra payment'})`;
    case 'deletePerson':
      return `delete ${d.personName} and their ${d.tickets} receipts`;
    case 'deletePayment':
      return `delete receipt ${receiptNumber(d.number)}, ${formatMoney(d.amount)} from ${d.personName}`;
    case 'editPayment':
      return `change receipt ${receiptNumber(d.number)} of ${d.personName} from ${formatMoney(d.from)} to ${formatMoney(d.to)}`;
    case 'season':
      return d.action === 'start' ? 'start the next season now' : d.action === 'month' ? `season starts in ${MONTHS[d.month ?? 0]}` : `first season in ${d.year}`;
    case 'setting':
      return `${d.key === 'goal' ? 'season goal' : 'yearly fee'} from ${formatMoney(d.from)} to ${formatMoney(d.to)}`;
    case 'expense':
      return `expense of ${formatMoney(d.amount)}${d.vendor ? ` to ${d.vendor}` : ''} for ${d.category} on ${formatDate(d.spentAt)}`;
    case 'deleteExpense':
      return `delete the expense ${d.label} of ${formatMoney(d.amount)} from ${d.date}`;
    case 'editExpense':
      return `change the expense ${d.label} from ${formatMoney(d.from)} to ${formatMoney(d.to)}`;
    case 'report':
      return `open the season report for ${d.seasonLabel}`;
  }
}

export function applyDraft(d: Draft): string {
  switch (d.kind) {
    case 'person':
      return addPerson({ firstName: d.firstName, fatherName: d.fatherName, lastName: d.lastName }).id;
    case 'payment':
      return createPayment({
        personId: d.personId,
        amount: d.amount,
        reasons: d.reasons,
        note: d.note,
        settleTicketId: d.settleTicketId,
        asAnnual: d.annual && !d.settleTicketId,
      }).id;
    case 'deletePerson':
      if (!readPerson(d.personId)) throw new Error('This person was already deleted.');
      deletePerson(d.personId);
      return '';
    case 'deletePayment':
      if (!readTicket(d.ticketId)) throw new Error('This payment was already deleted.');
      deleteTicket(d.ticketId);
      return '';
    case 'editPayment':
      if (!readTicket(d.ticketId)) throw new Error('This payment no longer exists.');
      updateTicketAmount(d.ticketId, d.to);
      return d.ticketId;
    case 'season': {
      if (d.action === 'start') {
        startSeason();
        return '';
      }
      const plan = planChange(
        d.action === 'month' ? { action: 'setSeasonMonth', month: (d.month ?? 0) + 1 } : { action: 'setFirstSeasonYear', year: d.year },
      );
      if (!plan.ok) throw new Error('This change no longer applies. Check the season in Settings.');
      updateSettings(d.action === 'month' ? { seasonStartMonth: d.month } : { seasonStartYear: d.year });
      return '';
    }
    case 'setting':
      updateSettings({ [d.key]: d.to });
      return '';
    case 'expense':
      return addExpense({ amount: d.amount, category: d.category, vendor: d.vendor, note: d.note, spentAt: d.spentAt, source: 'assistant' }).id;
    case 'deleteExpense':
      if (!readExpense(d.expenseId)) throw new Error('This expense was already deleted.');
      deleteExpense(d.expenseId);
      return '';
    case 'editExpense':
      if (!readExpense(d.expenseId)) throw new Error('This expense no longer exists.');
      updateExpenseAmount(d.expenseId, d.to);
      return d.expenseId;
    case 'report':
      return String(d.season);
  }
}
