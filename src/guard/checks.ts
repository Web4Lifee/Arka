import type { ChartInput } from '@/charts/analyses';
import { computeFund } from '@/data/fund';
import { buildSeasonInfo } from '@/data/seasons';
import { computeSeasonStats } from '@/data/stats';
import { formatDate, formatMoney, fullName, receiptNumber } from '@/lib/format';
import { normalize } from '@/lib/search';
import type { Expense, Ticket } from '@/lib/types';

export type IssueAction =
  | { type: 'fixAmount'; ticketId: string; from: number; to: number }
  | { type: 'deleteTicket'; ticketId: string; number: number; amount: number }
  | { type: 'openPerson'; personId: string }
  | { type: 'openTicket'; ticketId: string }
  | { type: 'fixExpense'; expenseId: string; from: number; to: number }
  | { type: 'deleteExpense'; expenseId: string; amount: number; label: string }
  | { type: 'openExpense'; expenseId: string };

export type Issue = {
  id: string;
  kind: 'typo' | 'duplicate' | 'debt' | 'usual' | 'pace' | 'quiet' | 'expenseDup' | 'expenseBig' | 'runway';
  tone: 'danger' | 'warning' | 'info';
  title: string;
  detail: string;
  brief: string;
  actions: IssueAction[];
  people?: { id: string; name: string }[];
};

const MINUTE = 60_000;
const DAY = 86_400_000;
const COMMON = [10, 15, 20, 25, 30, 35, 40, 45, 50, 60, 70, 100];
const money = (n: number) => formatMoney(Math.round(n * 100) / 100);
const when = (t: Ticket) => new Date(t.paidAt ?? t.createdAt).getTime();

export function likelyTypo(amount: number, fee: number): number | undefined {
  if (amount < fee * 5) return undefined;
  if (amount === fee * 10 || amount === fee * 100) return fee;
  const tenth = amount / 10;
  if (COMMON.includes(tenth)) return tenth;
  const hundredth = amount / 100;
  if (COMMON.includes(hundredth)) return hundredth;
  return undefined;
}

export function runChecks(input: ChartInput, now = new Date()): Issue[] {
  const { people, tickets, settings, seasons, expenses } = input;
  if (!people.length && !expenses.length) return [];
  const info = buildSeasonInfo(seasons, settings);
  const fee = settings.annualFee;
  const t0 = now.getTime();
  const byId = new Map(people.map((p) => [p.id, p]));
  const paid = tickets.filter((t) => t.status === 'paid' && byId.has(t.personId));
  const issues: Issue[] = [...expenseIssues(input, now)];

  for (const t of paid) {
    if (t.season !== info.active && t0 - when(t) > 90 * DAY) continue;
    const fix = likelyTypo(t.amount, fee);
    if (fix === undefined) continue;
    const name = fullName(byId.get(t.personId)!);
    issues.push({
      id: `typo:${t.id}:${t.amount}`,
      kind: 'typo',
      tone: 'danger',
      title: `${money(t.amount)} from ${name}, should it be ${money(fix)}?`,
      detail: `${receiptNumber(t.number)} is ${Math.round(t.amount / fix)} times the usual amount.`,
      brief: `Receipt ${receiptNumber(t.number)}: ${name} paid ${money(t.amount)}, which looks like a typo for ${money(fix)}.`,
      actions: [
        { type: 'fixAmount', ticketId: t.id, from: t.amount, to: fix },
        { type: 'openTicket', ticketId: t.id },
      ],
    });
  }

  const byPerson = new Map<string, Ticket[]>();
  for (const t of paid) byPerson.set(t.personId, [...(byPerson.get(t.personId) ?? []), t]);
  for (const [personId, list] of byPerson) {
    const sorted = [...list].sort((a, b) => when(a) - when(b));
    for (let i = 1; i < sorted.length; i++) {
      const a = sorted[i - 1];
      const b = sorted[i];
      if (a.amount !== b.amount || when(b) - when(a) > 15 * MINUTE) continue;
      const extra = [a, b].find((t) => t.kind === 'payment') ?? b;
      const minutes = Math.max(1, Math.round((when(b) - when(a)) / MINUTE));
      const name = fullName(byId.get(personId)!);
      issues.push({
        id: `dup:${extra.id}`,
        kind: 'duplicate',
        tone: 'danger',
        title: `${name}’s payment looks recorded twice`,
        detail: `${money(a.amount)} twice within ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} (${receiptNumber(a.number)} and ${receiptNumber(b.number)}).`,
        brief: `${name} has two payments of ${money(a.amount)} ${minutes} minutes apart (${receiptNumber(a.number)}, ${receiptNumber(b.number)}). Possibly a double entry.`,
        actions: [
          { type: 'deleteTicket', ticketId: extra.id, number: extra.number, amount: extra.amount },
          { type: 'openTicket', ticketId: extra.id },
        ],
      });
    }
  }

  const open = tickets.filter((t) => t.kind === 'annual' && t.status === 'unpaid' && byId.has(t.personId));
  const openBy = new Map<string, Ticket[]>();
  for (const t of open) openBy.set(t.personId, [...(openBy.get(t.personId) ?? []), t]);
  for (const [personId, list] of openBy) {
    if (list.length < 2) continue;
    const name = fullName(byId.get(personId)!);
    const labels = [...list].sort((a, b) => a.season - b.season).map((t) => info.label(t.season));
    const total = list.reduce((a, t) => a + t.amount, 0);
    issues.push({
      id: `debt:${personId}:${list.length}`,
      kind: 'debt',
      tone: 'warning',
      title: `${name} owes for ${list.length} seasons`,
      detail: `${labels.join(', ')} · ${money(total)} in total.`,
      brief: `${name} owes the yearly fee for ${list.length} seasons (${labels.join(', ')}), ${money(total)} in total.`,
      actions: [{ type: 'openPerson', personId }],
    });
  }

  const current = info.current;
  const prev = seasons.find((s) => s.year === info.active - 1);
  if (current && prev) {
    const start = new Date(current.year, current.month, 1).getTime();
    const prevStart = new Date(prev.year, prev.month, 1).getTime();
    const elapsed = t0 - start;
    const owes = new Set(open.filter((t) => t.season === info.active).map((t) => t.personId));
    const usual = tickets
      .filter((t) => t.season === prev.year && t.kind === 'annual' && t.status === 'paid' && owes.has(t.personId) && t.paidAt)
      .filter((t) => when(t) - prevStart <= elapsed + 7 * DAY)
      .map((t) => byId.get(t.personId)!)
      .filter(Boolean);
    if (usual.length) {
      const names = usual.map((p) => p.firstName);
      const shown = names.slice(0, 3).join(', ') + (names.length > 3 ? ` and ${names.length - 3} more` : '');
      const week = Math.floor(t0 / (7 * DAY));
      issues.push({
        id: `usual:${info.active}:${week}`,
        kind: 'usual',
        tone: 'info',
        title: `Usually paid by now: ${shown}`,
        detail: 'Last season they had paid the fee by this time. This season they haven’t yet.',
        brief: `${usual.length} people had paid by this time last season but not yet this season: ${usual.map((p) => fullName(p)).join(', ')}.`,
        actions: [],
        people: usual.slice(0, 8).map((p) => ({ id: p.id, name: fullName(p) })),
      });
    }

    const stats = computeSeasonStats(people, tickets, settings, info.active);
    const end = new Date(current.year, current.month + 12, 1).getTime();
    const days = elapsed / DAY;
    if (days >= 14 && stats.remaining > 0 && t0 < end) {
      const projected = stats.collected + (stats.collected / days) * ((end - t0) / DAY);
      const short = settings.goal - projected;
      if (short > 0) {
        issues.push({
          id: `pace:${info.active}:${Math.floor(t0 / (7 * DAY))}`,
          kind: 'pace',
          tone: 'info',
          title: `At this pace you’ll be about ${money(Math.round(short / 10) * 10)} short at the end of the season`,
          detail: `So far ${money(stats.collected)} of ${money(settings.goal)}. ${stats.unpaidCount} unpaid fees are worth ${money(stats.outstanding)}.`,
          brief: `At the current pace the season ends about ${money(short)} short of the ${money(settings.goal)} goal. ${stats.unpaidCount} unpaid fees are worth ${money(stats.outstanding)}.`,
          actions: [],
        });
      }
    }

    const last = paid.filter((t) => t.season === info.active).sort((a, b) => when(b) - when(a))[0];
    const quietDays = last ? (t0 - when(last)) / DAY : days;
    if (quietDays >= 14 && stats.unpaidCount > 0) {
      issues.push({
        id: `quiet:${last?.id ?? info.active}`,
        kind: 'quiet',
        tone: 'info',
        title: `No payments in ${Math.floor(quietDays)} days`,
        detail: `${stats.unpaidCount} people still haven’t paid the fee.`,
        brief: `No payments in ${Math.floor(quietDays)} days while ${stats.unpaidCount} people still owe.`,
        actions: [],
      });
    }
  }

  const rank = { danger: 0, warning: 1, info: 2 };
  return issues.sort((a, b) => rank[a.tone] - rank[b.tone]);
}

export function checkNewPayment(
  input: Pick<ChartInput, 'people' | 'tickets' | 'settings'>,
  payment: { personId: string; amount: number },
  windowMinutes = 15,
  now = new Date(),
): string[] {
  const warnings: string[] = [];
  const person = input.people.find((p) => p.id === payment.personId);
  if (!person) return warnings;
  const t0 = now.getTime();
  const twin = input.tickets
    .filter((t) => t.personId === person.id && t.status === 'paid' && t.amount === payment.amount)
    .find((t) => t0 - when(t) <= windowMinutes * MINUTE);
  if (twin) {
    const minutes = Math.max(1, Math.round((t0 - when(twin)) / MINUTE));
    const ago = minutes < 60 ? `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}` : `${Math.round(minutes / 60)} hours`;
    warnings.push(`${fullName(person)} paid ${money(payment.amount)} ${ago} ago (${receiptNumber(twin.number)}).`);
  }
  const fix = likelyTypo(payment.amount, input.settings.annualFee);
  if (fix !== undefined) warnings.push(`${money(payment.amount)} looks high. Should it be ${money(fix)}?`);
  return warnings;
}

type Spend = Pick<Expense, 'amount' | 'category' | 'vendor' | 'spentAt'>;

const spentTime = (e: Spend) => new Date(e.spentAt).getTime();
const labelOf = (e: Spend) => e.vendor || e.category;

function sameThing(a: Spend, b: Spend) {
  const va = normalize(a.vendor);
  const vb = normalize(b.vendor);
  return va && vb ? va === vb : !va && !vb && a.category === b.category;
}

function median(list: number[]) {
  const s = [...list].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function unusual(amount: number, others: number[]): { usual: number; fix?: number } | undefined {
  if (others.length < 3) return undefined;
  const usual = median(others);
  if (amount < usual * 4 || amount - usual < 50) return undefined;
  const fix = [amount / 10, amount / 100].find((x) => Math.abs(x - usual) <= usual * 0.5);
  return { usual, fix: fix === undefined ? undefined : Math.round(fix * 100) / 100 };
}

function expenseIssues(input: ChartInput, now: Date): Issue[] {
  const { people, tickets, settings, seasons, expenses } = input;
  if (!expenses.length) return [];
  const info = buildSeasonInfo(seasons, settings);
  const t0 = now.getTime();
  const recent = (e: Expense) => e.season === info.active || t0 - spentTime(e) <= 90 * DAY;
  const issues: Issue[] = [];

  const sorted = [...expenses].sort((a, b) => spentTime(a) - spentTime(b) || a.createdAt.localeCompare(b.createdAt));
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length && spentTime(sorted[j]) - spentTime(sorted[i]) <= 3 * DAY; j++) {
      const a = sorted[i];
      const b = sorted[j];
      if (a.amount !== b.amount || !sameThing(a, b) || !recent(b)) continue;
      const second = a.createdAt > b.createdAt ? a : b;
      issues.push({
        id: `xdup:${second.id}`,
        kind: 'expenseDup',
        tone: 'danger',
        title: `${labelOf(a)} · ${money(a.amount)} looks recorded twice`,
        detail: `Two expenses of ${money(a.amount)}, on ${formatDate(a.spentAt)} and ${formatDate(b.spentAt)}.`,
        brief: `The expense ${labelOf(a)} of ${money(a.amount)} appears twice (${formatDate(a.spentAt)}, ${formatDate(b.spentAt)}). Possibly a double entry.`,
        actions: [
          { type: 'deleteExpense', expenseId: second.id, amount: second.amount, label: labelOf(second) },
          { type: 'openExpense', expenseId: second.id },
        ],
      });
    }
  }

  for (const e of expenses) {
    if (!recent(e)) continue;
    const odd = unusual(
      e.amount,
      expenses.filter((x) => x.id !== e.id && x.category === e.category).map((x) => x.amount),
    );
    if (!odd) continue;
    const actions: IssueAction[] = [{ type: 'openExpense', expenseId: e.id }];
    if (odd.fix) actions.unshift({ type: 'fixExpense', expenseId: e.id, from: e.amount, to: odd.fix });
    issues.push({
      id: `xbig:${e.id}:${e.amount}`,
      kind: 'expenseBig',
      tone: odd.fix ? 'danger' : 'warning',
      title: odd.fix
        ? `${money(e.amount)} for ${e.category}, should it be ${money(odd.fix)}?`
        : `${money(e.amount)} for ${e.category} is far above usual`,
      detail: `${labelOf(e)} on ${formatDate(e.spentAt)}. ${e.category} usually costs about ${money(odd.usual)}.`,
      brief: `The expense ${labelOf(e)} of ${money(e.amount)} (${e.category}) is far above the usual ${money(odd.usual)}${odd.fix ? `, maybe a typo for ${money(odd.fix)}` : ''}.`,
      actions,
    });
  }

  const current = info.current;
  const prev = seasons.find((s) => s.year === info.active - 1);
  if (current && prev) {
    const start = new Date(current.year, current.month, 1).getTime();
    const end = new Date(current.year, current.month + 12, 1).getTime();
    const shift = start - new Date(prev.year, prev.month, 1).getTime();
    const fund = computeFund(people, tickets, expenses, info.active);
    const owed = computeSeasonStats(people, tickets, settings, info.active).outstanding;
    const upcoming = expenses
      .filter((e) => e.season === prev.year)
      .map((e) => ({ at: spentTime(e) + shift, amount: e.amount }))
      .filter((x) => x.at > t0 && x.at < end)
      .sort((a, b) => a.at - b.at);
    const need = upcoming.reduce((s, x) => s + x.amount, 0);
    const id = `runway:${info.active}:${Math.floor(t0 / (7 * DAY))}`;
    const unpaid = owed > 0 ? ` Unpaid fees are worth ${money(owed)}.` : '';

    if (fund.balance < 0) {
      issues.push({
        id,
        kind: 'runway',
        tone: 'warning',
        title: `${money(-fund.balance)} more spent than collected`,
        detail: `This season ${money(fund.collected)} came in and ${money(fund.spent)} went out${fund.opening > 0 ? `, with ${money(fund.opening)} carried over` : fund.opening < 0 ? `, and earlier seasons were already ${money(-fund.opening)} short` : ''}.${unpaid}`,
        brief: `The fund is ${money(-fund.balance)} below zero: ${money(fund.collected)} collected, ${money(fund.spent)} spent, ${money(fund.opening)} carried over.${unpaid}`,
        actions: [],
      });
    } else if (need > 0) {
      let cash = fund.balance;
      let outAt: number | undefined;
      for (const x of upcoming) {
        cash -= x.amount;
        if (cash < 0) {
          outAt = x.at;
          break;
        }
      }
      if (outAt !== undefined) {
        const gap = need - fund.balance;
        const cover =
          owed <= 0
            ? `That’s ${money(gap)} short.`
            : owed >= gap
              ? `The ${money(owed)} in unpaid fees would cover it.`
              : `Even with the ${money(owed)} in unpaid fees it’s ${money(gap - owed)} short.`;
        issues.push({
          id,
          kind: 'runway',
          tone: 'warning',
          title: `Without new payments the fund runs out around ${formatDate(new Date(outAt))}`,
          detail: `Going by last season, about ${money(need)} is still to be spent. The fund has ${money(fund.balance)}. ${cover}`,
          brief: `Based on last season's spending, about ${money(need)} is still to be spent this season and the fund has ${money(fund.balance)}. Without new payments it runs out around ${formatDate(new Date(outAt))}. ${cover}`,
          actions: [],
        });
      }
    }
  }
  return issues;
}

export function checkNewExpense(expenses: Expense[], input: Spend, ignoreId?: string): string[] {
  const warnings: string[] = [];
  const at = spentTime(input);
  const others = expenses.filter((e) => e.id !== ignoreId);
  const twin = others.find((e) => e.amount === input.amount && sameThing(e, input) && Math.abs(spentTime(e) - at) <= 3 * DAY);
  if (twin) warnings.push(`${labelOf(twin)} · ${money(twin.amount)} on ${formatDate(twin.spentAt)} is already recorded.`);
  const odd = unusual(input.amount, others.filter((e) => e.category === input.category).map((e) => e.amount));
  if (odd) {
    warnings.push(
      odd.fix
        ? `${money(input.amount)} looks high for ${input.category}. Should it be ${money(odd.fix)}?`
        : `${money(input.amount)} is far above the usual ${money(odd.usual)} for ${input.category}.`,
    );
  }
  return warnings;
}
