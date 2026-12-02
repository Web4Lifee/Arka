import type { ChartInput } from '@/charts/analyses';
import { buildSeasonInfo } from '@/data/seasons';
import { computeSeasonStats } from '@/data/stats';
import { formatMoney, fullName, receiptNumber } from '@/lib/format';
import type { Ticket } from '@/lib/types';

export type IssueAction =
  | { type: 'fixAmount'; ticketId: string; from: number; to: number }
  | { type: 'deleteTicket'; ticketId: string; number: number; amount: number }
  | { type: 'openPerson'; personId: string }
  | { type: 'openTicket'; ticketId: string };

export type Issue = {
  id: string;
  kind: 'typo' | 'duplicate' | 'debt' | 'usual' | 'pace' | 'quiet';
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
  const { people, tickets, settings, seasons } = input;
  if (!people.length) return [];
  const info = buildSeasonInfo(seasons, settings);
  const fee = settings.annualFee;
  const t0 = now.getTime();
  const byId = new Map(people.map((p) => [p.id, p]));
  const paid = tickets.filter((t) => t.status === 'paid' && byId.has(t.personId));
  const issues: Issue[] = [];

  for (const t of paid) {
    if (t.season !== info.active && t0 - when(t) > 90 * DAY) continue;
    const fix = likelyTypo(t.amount, fee);
    if (fix === undefined) continue;
    const name = fullName(byId.get(t.personId)!);
    issues.push({
      id: `typo:${t.id}:${t.amount}`,
      kind: 'typo',
      tone: 'danger',
      title: `${money(t.amount)} nga ${name}, mos është ${money(fix)}?`,
      detail: `${receiptNumber(t.number)} është ${Math.round(t.amount / fix)} herë më shumë se zakonisht.`,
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
        title: `Pagesa e ${name} duket e regjistruar dy herë`,
        detail: `${money(a.amount)} dy herë brenda ${minutes} ${minutes === 1 ? 'minute' : 'minutave'} (${receiptNumber(a.number)} dhe ${receiptNumber(b.number)}).`,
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
      title: `${name} ka borxh ${list.length} sezone`,
      detail: `${labels.join(', ')} · ${money(total)} gjithsej.`,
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
      const shown = names.slice(0, 3).join(', ') + (names.length > 3 ? ` dhe ${names.length - 3} të tjerë` : '');
      const week = Math.floor(t0 / (7 * DAY));
      issues.push({
        id: `usual:${info.active}:${week}`,
        kind: 'usual',
        tone: 'info',
        title: `Zakonisht kanë paguar deri tani: ${shown}`,
        detail: 'Sezonin e kaluar e kishin paguar tarifën deri në këtë kohë, këtë sezon jo ende.',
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
          title: `Me këtë ritëm mungojnë rreth ${money(Math.round(short / 10) * 10)} në fund të sezonit`,
          detail: `Deri tani ${money(stats.collected)} nga ${money(settings.goal)}. ${stats.unpaidCount} tarifa të papaguara vlejnë ${money(stats.outstanding)}.`,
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
        title: `Asnjë pagesë në ${Math.floor(quietDays)} ditë`,
        detail: `${stats.unpaidCount} persona e kanë ende tarifën të papaguar.`,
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
    const ago = minutes < 60 ? `${minutes} ${minutes === 1 ? 'minutë' : 'minuta'}` : `${Math.round(minutes / 60)} orë`;
    warnings.push(`${fullName(person)} pagoi ${money(payment.amount)} para ${ago} (${receiptNumber(twin.number)}).`);
  }
  const fix = likelyTypo(payment.amount, input.settings.annualFee);
  if (fix !== undefined) warnings.push(`${money(payment.amount)} duket shumë. Mos është ${money(fix)}?`);
  return warnings;
}
