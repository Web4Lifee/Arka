import { buildSeasonInfo } from '@/data/seasons';
import { addPerson, createPayment } from '@/db/actions';
import { readPeople, readPerson, readSeasons, readSettings, readTickets } from '@/db/queries';
import { capitalize, formatMoney, fullName } from '@/lib/format';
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

export type Draft = (PaymentDraft | PersonDraft) & {
  id: string;
  state: 'pending' | 'saved' | 'dismissed';
  savedId?: string;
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

export function describeDraft(d: Draft): string {
  if (d.kind === 'person') return `register ${d.firstName} (${d.fatherName}) ${d.lastName}`;
  const what = d.annual ? `yearly fee ${d.seasonLabel}` : 'extra payment';
  return `${formatMoney(d.amount)} from ${d.personName} (${what})`;
}

export function applyDraft(d: Draft): string {
  if (d.kind === 'person') {
    return addPerson({ firstName: d.firstName, fatherName: d.fatherName, lastName: d.lastName }).id;
  }
  const ticket = createPayment({
    personId: d.personId,
    amount: d.amount,
    reasons: d.reasons,
    note: d.note,
    settleTicketId: d.settleTicketId,
    asAnnual: d.annual && !d.settleTicketId,
  });
  return ticket.id;
}
