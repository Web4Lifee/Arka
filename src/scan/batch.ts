import { applyDraft, planPayment, type Claimed } from '@/ai/drafts';
import { buildSeasonInfo } from '@/data/seasons';
import { addPerson } from '@/db/actions';
import { readPeople, readSeasons, readSettings } from '@/db/queries';
import { capitalize, parseAmount } from '@/lib/format';

import { matchName } from './match';
import type { ReadLine } from './parse';

export type NewPerson = { firstName: string; fatherName: string; lastName: string };

export type ScanRow = {
  key: string;
  line: string;
  name: string;
  amountText: string;
  kind: 'yearly' | 'extra';
  personId?: string;
  options: string[];
  fuzzy: boolean;
  checkAmount: boolean;
  newPerson?: NewPerson;
  include: boolean;
};

export type RowPlan =
  | { state: 'skip' }
  | { state: 'blocked'; reason: string }
  | { state: 'ready'; amount: number; title: string; note?: string };

export type SaveResult = {
  saved: number;
  created: number;
  total: number;
  failed: { name: string; message: string }[];
};

const NOTE = 'Nga lista e skanuar';

export function toRows(lines: (ReadLine & { checkAmount?: boolean })[]): ScanRow[] {
  const people = readPeople();
  const stamp = Date.now().toString(36);
  return lines.map((l, i) => {
    const m = matchName(l.name, people);
    return {
      key: `${stamp}-${i}`,
      line: l.line,
      name: l.name,
      amountText: String(l.amount).replace('.', ','),
      kind: l.kind,
      personId: m.personId,
      options: m.options,
      fuzzy: m.fuzzy,
      checkAmount: !!l.checkAmount,
      include: true,
    };
  });
}

export function guessNewPerson(name: string): NewPerson {
  const words = name.trim().split(/\s+/).filter(Boolean).map(capitalize);
  if (words.length >= 3) return { firstName: words[0], fatherName: words[1], lastName: words.slice(2).join(' ') };
  return { firstName: words[0] ?? '', fatherName: '', lastName: words.slice(1).join(' ') };
}

const complete = (p: NewPerson) => !!(p.firstName.trim() && p.fatherName.trim() && p.lastName.trim());

export function planRows(rows: ScanRow[]): RowPlan[] {
  const info = buildSeasonInfo(readSeasons(), readSettings());
  const claimed: Claimed = { tickets: new Set(), newAnnual: new Set() };

  return rows.map((row): RowPlan => {
    if (!row.include) return { state: 'skip' };
    const amount = parseAmount(row.amountText);
    if (!(amount > 0)) return { state: 'blocked', reason: 'Shkruani një shumë të vlefshme' };

    if (row.newPerson) {
      if (!complete(row.newPerson)) return { state: 'blocked', reason: 'Plotësoni emrin, emrin e babait dhe mbiemrin' };
      const what = row.kind === 'yearly' ? `Tarifa vjetore ${info.label(info.active)}` : 'Pagesë shtesë';
      return { state: 'ready', amount, title: `Person i ri · ${what}` };
    }
    if (!row.personId) {
      return { state: 'blocked', reason: row.options.length ? 'Zgjidhni personin ose regjistrojeni si të ri' : 'Nuk u gjet mes personave' };
    }

    let res = planPayment({ personId: row.personId, amount, type: row.kind, claimed });
    let switched = false;
    if (!res.ok && row.kind === 'yearly') {
      res = planPayment({ personId: row.personId, amount, type: 'extra', claimed });
      switched = res.ok;
    }
    if (!res.ok || res.draft.kind !== 'payment') return { state: 'blocked', reason: 'Kjo pagesë nuk mund të përgatitet' };

    const d = res.draft;
    if (d.settleTicketId) claimed.tickets.add(d.settleTicketId);
    else if (d.annual) claimed.newAnnual.add(row.personId);
    return {
      state: 'ready',
      amount,
      title: d.annual ? `Tarifa vjetore ${d.seasonLabel}${d.settleTicketId ? ' · mbyll fletën e hapur' : ''}` : 'Pagesë shtesë',
      note: switched ? 'E ka paguar tarifën, ruhet si pagesë shtesë' : undefined,
    };
  });
}

export function saveRows(rows: ScanRow[]): SaveResult {
  const plans = planRows(rows);
  const result: SaveResult = { saved: 0, created: 0, total: 0, failed: [] };

  rows.forEach((row, i) => {
    const plan = plans[i];
    if (plan.state !== 'ready') return;
    try {
      let personId = row.personId;
      if (row.newPerson) {
        personId = addPerson(row.newPerson).id;
        result.created++;
      }
      if (!personId) return;
      let res = planPayment({ personId, amount: plan.amount, type: row.kind, note: NOTE });
      if (!res.ok && row.kind === 'yearly') res = planPayment({ personId, amount: plan.amount, type: 'extra', note: NOTE });
      if (!res.ok) throw new Error(res.error);
      applyDraft(res.draft);
      result.saved++;
      result.total += plan.amount;
    } catch (e) {
      result.failed.push({ name: row.name, message: e instanceof Error ? e.message : String(e) });
    }
  });
  return result;
}
