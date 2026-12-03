import { computeFund } from '@/data/fund';
import { buildSeasonInfo } from '@/data/seasons';
import { computeSeasonStats, knownSeasons } from '@/data/stats';
import { readExpenses, readPeople, readSeasons, readSettings, readTickets } from '@/db/queries';
import { formatDate, formatMoney, fullName, MONTHS, MONTHS_SHORT } from '@/lib/format';
import type { Expense, Person, SeasonRecord, Settings, Ticket } from '@/lib/types';

export const CHART_KINDS = ['season', 'monthly', 'compare', 'top', 'extras', 'pace', 'unpaid', 'fund', 'spending', 'cashflow'] as const;
export type ChartKind = (typeof CHART_KINDS)[number];
export type ChartSpec = { kind: ChartKind; season?: number };

export type Bar = { label: string; value: number; sub?: string; highlight?: boolean; faded?: boolean; personId?: string };
export type FlowBar = { label: string; income: number; spent: number; faded?: boolean };

type Base = { title: string; subtitle: string; insight?: string; brief: string };

export type ChartData = Base &
  (
    | { type: 'bars'; bars: Bar[]; goal?: number }
    | { type: 'ranking'; rows: Bar[] }
    | {
        type: 'compare';
        seasons: { label: string; collected: number; paid: number; total: number; outstanding: number; current: boolean }[];
        goal: number;
      }
    | { type: 'summary'; collected: number; goal: number; progress: number; paid: number; total: number; unpaid: number; outstanding: number; extra: number }
    | { type: 'fund'; opening: number; collected: number; spent: number; balance: number; openingLabel?: string }
    | { type: 'flow'; bars: FlowBar[] }
    | { type: 'empty' }
  );

export type ChartInput = { people: Person[]; tickets: Ticket[]; settings: Settings; seasons: SeasonRecord[]; expenses: Expense[] };

export const QUICK_CHARTS: { kind: ChartKind; label: string }[] = [
  { kind: 'season', label: 'This season' },
  { kind: 'fund', label: 'What’s in the fund' },
  { kind: 'spending', label: 'Where the money went' },
  { kind: 'cashflow', label: 'Money in and out' },
  { kind: 'monthly', label: 'By month' },
  { kind: 'compare', label: 'Compare seasons' },
  { kind: 'pace', label: 'Will we reach the goal?' },
  { kind: 'top', label: 'Top payers' },
  { kind: 'extras', label: 'Extra payments' },
  { kind: 'unpaid', label: 'Who hasn’t paid' },
];

const DAY = 86_400_000;
const money = (n: number) => formatMoney(Math.round(n * 100) / 100);

export function loadChartInput(): ChartInput {
  return {
    people: readPeople(),
    tickets: readTickets(),
    settings: readSettings(),
    seasons: readSeasons(),
    expenses: readExpenses(),
  };
}

export function computeChart(spec: ChartSpec, input: ChartInput = loadChartInput(), now = new Date()): ChartData {
  const { people, tickets, settings, seasons, expenses } = input;
  const info = buildSeasonInfo(seasons, settings);
  const known = [...new Set([...knownSeasons(tickets, info.active), ...expenses.map((e) => e.season)])].sort((a, b) => a - b);
  const season = spec.season !== undefined && known.includes(spec.season) ? spec.season : info.active;
  const label = info.label(season);
  const monthOf = (year: number) => seasons.find((s) => s.year === year)?.month ?? settings.seasonStartMonth;
  const start = new Date(season, monthOf(season), 1).getTime();
  const end = new Date(season, monthOf(season) + 12, 1).getTime();
  const ids = new Set(people.map((p) => p.id));
  const byId = new Map(people.map((p) => [p.id, p]));
  const paid = tickets.filter((t) => t.season === season && t.status === 'paid' && ids.has(t.personId));
  const stats = computeSeasonStats(people, tickets, settings, season);
  const subtitle = `Season ${label}`;

  if (!people.length && !expenses.length) {
    return { type: 'empty', title: 'No data yet', subtitle, brief: 'There is no data yet.' };
  }

  switch (spec.kind) {
    case 'fund': {
      const f = computeFund(people, tickets, expenses, season);
      const prevLabel = known.includes(season - 1) ? info.label(season - 1) : undefined;
      const top = f.categories[0];
      return {
        type: 'fund',
        title: 'What’s in the fund',
        subtitle,
        opening: f.opening,
        collected: f.collected,
        spent: f.spent,
        balance: f.balance,
        openingLabel: prevLabel,
        insight:
          f.balance < 0
            ? `${money(-f.balance)} more was spent than collected.`
            : f.spent > 0
              ? `${money(f.balance)} left. The biggest cost is ${top.category} (${money(top.amount)}).`
              : `${money(f.balance)} in the fund, nothing spent yet this season.`,
        brief: `Season ${label}: carried over ${money(f.opening)}, collected ${money(f.collected)}, spent ${money(f.spent)} on ${f.count} expenses, ${money(f.balance)} left in the fund.${f.categories.length ? ` Spending: ${f.categories.map((c) => `${c.category} ${money(c.amount)}`).join(', ')}.` : ''}`,
      };
    }

    case 'spending': {
      const f = computeFund(people, tickets, expenses, season);
      const rows = f.categories.map((c, i) => ({
        label: c.category,
        value: c.amount,
        sub: `${c.count} ${c.count === 1 ? 'expense' : 'expenses'} · ${Math.round((c.amount / f.spent) * 100)}%`,
        highlight: i === 0,
      }));
      return {
        type: 'ranking',
        title: 'Where the money went',
        subtitle: `${subtitle} · ${money(f.spent)} spent`,
        rows,
        insight: rows.length
          ? `Most went to ${rows[0].label}: ${money(rows[0].value)} of ${money(f.spent)}.`
          : 'Nothing spent this season yet.',
        brief: rows.length ? `Spent ${money(f.spent)} in ${label}: ${rows.map((r) => `${r.label} ${money(r.value)}`).join(', ')}.` : 'No expenses this season.',
      };
    }

    case 'cashflow': {
      const firstMonth = monthOf(season);
      const bars: FlowBar[] = Array.from({ length: 12 }, (_, i) => ({
        label: MONTHS_SHORT[(firstMonth + i) % 12],
        income: 0,
        spent: 0,
        faded: new Date(season, firstMonth + i, 1).getTime() > now.getTime(),
      }));
      const slot = (iso: string) => {
        const at = new Date(iso);
        return Math.max(0, Math.min(11, (at.getFullYear() - season) * 12 + at.getMonth() - firstMonth));
      };
      for (const t of paid) bars[slot(t.paidAt ?? t.createdAt)].income += t.amount;
      for (const e of expenses) if (e.season === season) bars[slot(e.spentAt)].spent += e.amount;
      const inTotal = bars.reduce((a, b) => a + b.income, 0);
      const outTotal = bars.reduce((a, b) => a + b.spent, 0);
      const worst = bars.reduce((best, b) => (b.spent > best.spent ? b : best), bars[0]);
      return {
        type: 'flow',
        title: 'Money in and out',
        subtitle: `${subtitle} · in ${money(inTotal)} · out ${money(outTotal)}`,
        bars,
        insight:
          outTotal > 0
            ? `Biggest spending month: ${worst.label} with ${money(worst.spent)}.`
            : inTotal > 0
              ? 'Money has come in, nothing spent yet.'
              : 'No money in or out this season yet.',
        brief: `Per month in ${label}: ${bars.filter((b) => b.income || b.spent).map((b) => `${b.label} in ${money(b.income)} out ${money(b.spent)}`).join('; ') || 'nothing yet'}.`,
      };
    }

    case 'season':
      return {
        type: 'summary',
        title: 'Season status',
        subtitle,
        collected: stats.collected,
        goal: stats.goal,
        progress: stats.progress,
        paid: stats.paidPeople,
        total: stats.totalPeople,
        unpaid: stats.unpaidCount,
        outstanding: stats.outstanding,
        extra: stats.extra,
        insight: stats.remaining > 0 ? `${money(stats.remaining)} still needed to reach the goal.` : 'The season goal is covered.',
        brief: `Season ${label}: ${money(stats.collected)} of ${money(stats.goal)} (${Math.round(stats.progress * 100)}%). ${stats.paidPeople} of ${stats.totalPeople} paid the yearly fee, ${stats.unpaidCount} still owe ${money(stats.outstanding)}. Extras ${money(stats.extra)}.`,
      };

    case 'monthly': {
      const firstMonth = monthOf(season);
      const sums = Array.from({ length: 12 }, () => 0);
      for (const t of paid) {
        const at = new Date(t.paidAt ?? t.createdAt);
        let i = (at.getFullYear() - season) * 12 + at.getMonth() - firstMonth;
        i = Math.max(0, Math.min(11, i));
        sums[i] += t.amount;
      }
      const max = Math.max(...sums);
      const best = sums.indexOf(max);
      const bars = sums.map((value, i) => {
        const monthStart = new Date(season, firstMonth + i, 1).getTime();
        return { label: MONTHS_SHORT[(firstMonth + i) % 12], value, highlight: value > 0 && i === best, faded: monthStart > now.getTime() };
      });
      const bestName = MONTHS[(firstMonth + best) % 12];
      return {
        type: 'bars',
        title: 'Collected by month',
        subtitle,
        bars,
        insight: max > 0 ? `Best month: ${bestName} with ${money(max)}.` : 'No payments this season yet.',
        brief: `Collected per month in ${label}: ${bars.filter((b) => b.value > 0).map((b) => `${b.label} ${money(b.value)}`).join(', ') || 'nothing yet'}. Best month ${bestName}.`,
      };
    }

    case 'compare': {
      const list = known.slice(-4).map((year) => {
        const s = computeSeasonStats(people, tickets, settings, year);
        return {
          label: info.label(year),
          collected: s.collected,
          paid: s.paidPeople,
          total: s.totalPeople,
          outstanding: s.outstanding,
          current: year === info.active,
        };
      });
      const prev = info.active - 1;
      let insight: string | undefined;
      let sameTime = '';
      if (known.includes(prev) && season === info.active) {
        const elapsed = now.getTime() - start;
        const prevStart = new Date(prev, monthOf(prev), 1).getTime();
        const prevByNow = tickets
          .filter((t) => t.season === prev && t.status === 'paid' && ids.has(t.personId))
          .filter((t) => new Date(t.paidAt ?? t.createdAt).getTime() <= prevStart + elapsed)
          .reduce((a, t) => a + t.amount, 0);
        insight = `So far: ${money(stats.collected)} this season, ${money(prevByNow)} by the same point last season.`;
        sameTime = ` By the same point last season they had ${money(prevByNow)}, now ${money(stats.collected)}.`;
      }
      return {
        type: 'compare',
        title: 'Seasons compared',
        subtitle: list.map((s) => s.label).join(' · '),
        seasons: list,
        goal: settings.goal,
        insight,
        brief: list.map((s) => `${s.label}: ${money(s.collected)}, ${s.paid}/${s.total} paid, ${money(s.outstanding)} owed`).join('; ') + '.' + sameTime,
      };
    }

    case 'top': {
      const totals = new Map<string, { all: number; fee: number; extra: number }>();
      for (const t of paid) {
        const row = totals.get(t.personId) ?? { all: 0, fee: 0, extra: 0 };
        row.all += t.amount;
        if (t.kind === 'annual') row.fee += t.amount;
        else row.extra += t.amount;
        totals.set(t.personId, row);
      }
      const rows = [...totals.entries()]
        .sort((a, b) => b[1].all - a[1].all)
        .slice(0, 8)
        .map(([id, v], i) => ({
          label: fullName(byId.get(id)!),
          value: v.all,
          sub: v.extra > 0 ? `${money(v.fee)} fee + ${money(v.extra)} extra` : 'yearly fee',
          highlight: i === 0,
          personId: id,
        }));
      return {
        type: 'ranking',
        title: 'Top payers',
        subtitle,
        rows,
        insight: rows[0] ? `${rows[0].label} leads with ${money(rows[0].value)}.` : undefined,
        brief: rows.map((r) => `${r.label} ${money(r.value)}`).join(', ') || 'No payments yet.',
      };
    }

    case 'extras': {
      const groups = new Map<string, number>();
      for (const t of paid) {
        if (t.kind === 'payment') {
          const key = t.reasons[0] ?? 'No reason';
          groups.set(key, (groups.get(key) ?? 0) + t.amount);
        } else {
          const over = t.amount - (t.due ?? settings.annualFee);
          if (over > 0) groups.set('Above the yearly fee', (groups.get('Above the yearly fee') ?? 0) + over);
        }
      }
      const rows = [...groups.entries()].sort((a, b) => b[1] - a[1]).map(([labelText, value], i) => ({ label: labelText, value, highlight: i === 0 }));
      return {
        type: 'ranking',
        title: 'Extra payments by reason',
        subtitle: `${subtitle} · ${money(stats.extra)} in total`,
        rows,
        insight: rows.length ? `Most extra money goes to “${rows[0].label}”.` : 'No extra payments yet.',
        brief: rows.map((r) => `${r.label} ${money(r.value)}`).join(', ') || 'No extra payments yet.',
      };
    }

    case 'pace': {
      const firstMonth = monthOf(season);
      const cumulative: Bar[] = [];
      let running = 0;
      const sorted = [...paid].sort((a, b) => (a.paidAt ?? a.createdAt).localeCompare(b.paidAt ?? b.createdAt));
      for (let i = 0; i < 12; i++) {
        const monthEnd = new Date(season, firstMonth + i + 1, 1).getTime();
        const monthStart = new Date(season, firstMonth + i, 1).getTime();
        running = sorted
          .filter((t) => new Date(t.paidAt ?? t.createdAt).getTime() < monthEnd || i === 11)
          .reduce((a, t) => a + t.amount, 0);
        cumulative.push({ label: MONTHS_SHORT[(firstMonth + i) % 12], value: running, faded: monthStart > now.getTime() });
      }
      for (const b of cumulative) if (b.faded) b.value = 0;

      let insight: string;
      let brief: string;
      if (stats.collected >= stats.goal) {
        insight = 'The goal is covered. Anything more is surplus.';
        brief = `The goal of ${money(stats.goal)} is already covered (${money(stats.collected)}).`;
      } else if (now.getTime() >= end) {
        insight = `The season ended at ${money(stats.collected)}, ${money(stats.remaining)} short of the goal.`;
        brief = `Season ended at ${money(stats.collected)}, ${money(stats.remaining)} short of the goal.`;
      } else {
        const days = Math.max(1, (now.getTime() - start) / DAY);
        const perDay = stats.collected / days;
        const eta = perDay > 0 ? now.getTime() + (stats.remaining / perDay) * DAY : Infinity;
        const allPay = stats.collected + stats.outstanding >= stats.goal;
        const when = eta < end ? `At this pace the goal is reached around ${formatDate(new Date(eta))}.` : 'At this pace the goal isn’t reached this season.';
        const tip = stats.unpaidCount
          ? ` ${stats.unpaidCount} unpaid fees would bring ${money(stats.outstanding)}${allPay ? ' and cover the goal' : ''}.`
          : '';
        insight = when + tip;
        brief = `${money(stats.collected)} of ${money(stats.goal)} after ${Math.round(days)} days. ${eta < end ? `At this pace the goal is reached around ${new Date(eta).toDateString()}.` : 'At this pace the goal is not reached this season.'} ${stats.unpaidCount} unpaid fees worth ${money(stats.outstanding)}.`;
      }
      return { type: 'bars', title: 'Pace toward the goal', subtitle: `${subtitle} · goal ${money(stats.goal)}`, bars: cumulative, goal: stats.goal, insight, brief };
    }

    case 'unpaid': {
      const rows = tickets
        .filter((t) => t.season === season && t.kind === 'annual' && t.status === 'unpaid' && ids.has(t.personId))
        .map((t) => ({ label: fullName(byId.get(t.personId)!), value: t.amount, personId: t.personId }))
        .sort((a, b) => a.label.localeCompare(b.label));
      return {
        type: 'ranking',
        title: 'Who hasn’t paid',
        subtitle: `${subtitle} · ${rows.length} people · ${money(stats.outstanding)}`,
        rows,
        insight: rows.length ? undefined : 'Everyone has paid the fee.',
        brief: rows.length ? `${rows.length} people owe ${money(stats.outstanding)}: ${rows.map((r) => r.label).join(', ')}.` : 'Everyone has paid.',
      };
    }
  }
}
