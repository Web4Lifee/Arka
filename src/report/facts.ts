import type { ChartInput } from '@/charts/analyses';
import { computeFund, seasonExpenses, type CategoryTotal } from '@/data/fund';
import { buildSeasonInfo } from '@/data/seasons';
import { computeSeasonStats } from '@/data/stats';
import { formatDate, formatMoney, fullName } from '@/lib/format';
import { comparePeople } from '@/lib/search';

export type ReportFacts = {
  organization: string;
  adminName: string;
  season: number;
  seasonLabel: string;
  range: string;
  asOf?: string;
  opening: number;
  collected: number;
  extras: number;
  spent: number;
  balance: number;
  goal: number;
  categories: CategoryTotal[];
  expenses: { date: string; paidTo: string; category: string; amount: number }[];
  people: number;
  paid: number;
  unpaid: number;
  outstanding: number;
  unpaidNames: string[];
};

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

export function buildReportFacts(input: ChartInput, season: number, now = new Date()): ReportFacts {
  const { people, tickets, settings, seasons, expenses } = input;
  const info = buildSeasonInfo(seasons, settings);
  const month = seasons.find((s) => s.year === season)?.month ?? settings.seasonStartMonth;
  const ends = new Date(season, month + 12, 1);
  const fund = computeFund(people, tickets, expenses, season);
  const stats = computeSeasonStats(people, tickets, settings, season);
  const byId = new Map(people.map((p) => [p.id, p]));
  const unpaidPeople = tickets
    .filter((t) => t.season === season && t.kind === 'annual' && t.status === 'unpaid' && byId.has(t.personId))
    .map((t) => byId.get(t.personId)!)
    .sort(comparePeople);

  return {
    organization: settings.organization,
    adminName: settings.adminName,
    season,
    seasonLabel: info.label(season),
    range: info.range(season),
    asOf: now < ends ? formatDate(now) : undefined,
    opening: fund.opening,
    collected: fund.collected,
    extras: Math.round(stats.extra * 100) / 100,
    spent: fund.spent,
    balance: fund.balance,
    goal: settings.goal,
    categories: fund.categories,
    expenses: seasonExpenses(expenses, season)
      .reverse()
      .map((e) => ({ date: formatDate(e.spentAt), paidTo: e.vendor || '—', category: e.category, amount: e.amount })),
    people: stats.totalPeople,
    paid: stats.paidPeople,
    unpaid: stats.unpaidCount,
    outstanding: Math.round(stats.outstanding * 100) / 100,
    unpaidNames: [...new Set(unpaidPeople.map((p) => fullName(p)))],
  };
}

export function factsText(f: ReportFacts): string {
  const lines = [
    `Season: ${f.seasonLabel} (${f.range})${f.asOf ? `, still running, numbers as of ${f.asOf}` : ', finished'}.`,
    f.opening >= 0
      ? `Carried over from earlier seasons: ${formatMoney(f.opening)}.`
      : `Earlier seasons spent ${formatMoney(-f.opening)} more than they collected, so this season started that much short.`,
    `Collected this season: ${formatMoney(f.collected)}, of which ${formatMoney(f.extras)} were extra payments on top of the yearly fee.`,
    `Spent this season: ${formatMoney(f.spent)} on ${f.expenses.length} expenses.`,
  ];
  if (f.categories.length) {
    lines.push(`Spending by category: ${f.categories.map((c) => `${c.category} ${formatMoney(c.amount)} (${pct(c.amount, f.spent)}%)`).join(', ')}.`);
  }
  lines.push(
    `Left in the fund: ${formatMoney(f.balance)}.`,
    `People: ${f.people}. Paid the yearly fee: ${f.paid} (${pct(f.paid, f.people)}%). Unpaid yearly fees: ${f.unpaid}, worth ${formatMoney(f.outstanding)}.`,
  );
  return lines.join('\n');
}

const carried = (opening: number) =>
  opening > 0
    ? `With ${formatMoney(opening)} carried over from earlier seasons, `
    : opening < 0
      ? `Earlier seasons spent ${formatMoney(-opening)} more than they collected, so `
      : '';

export function templateSummary(f: ReportFacts): string {
  const top = f.categories[0];
  const parts = [
    `In season ${f.seasonLabel}${f.asOf ? ' so far' : ''}, ${formatMoney(f.collected)} came in, and ${f.paid} of ${f.people} people paid the yearly fee.`,
    f.spent > 0
      ? `We spent ${formatMoney(f.spent)}${top ? `, most of it on ${top.category} (${formatMoney(top.amount)})` : ''}.`
      : 'Nothing has been spent yet.',
    `${carried(f.opening)}${formatMoney(f.balance)} is left in the fund.`,
    f.unpaid ? `${f.unpaid} yearly fees (${formatMoney(f.outstanding)}) are still open.` : 'Every yearly fee is paid. Thank you!',
  ];
  return parts.join(' ');
}

function allowed(f: ReportFacts): number[] {
  const money = [f.opening, f.collected, f.extras, f.spent, f.balance, f.goal, f.outstanding, ...f.categories.map((c) => c.amount)];
  const counts = [f.people, f.paid, f.unpaid, f.expenses.length, ...f.categories.map((c) => c.count)];
  const shares = [pct(f.paid, f.people), pct(f.unpaid, f.people), pct(f.collected, f.goal), pct(f.spent, f.collected + f.opening)];
  shares.push(...f.categories.map((c) => pct(c.amount, f.spent)));
  const years = [f.season, f.season + 1, (f.season + 1) % 100, f.season % 100];
  return [...money, ...counts, ...shares, ...shares.map((s) => s + 1), ...shares.map((s) => s - 1), ...years];
}

// Every number the model writes must come from the facts.
export function unknownNumbers(text: string, f: ReportFacts): string[] {
  const ok = allowed(f);
  const found = text.match(/\d[\d,]*(?:\.\d+)?/g) ?? [];
  return found.filter((raw) => {
    const value = Number(raw.replace(/,(?=\d{3}\b)/g, '').replace(/,/g, ''));
    return !ok.some((n) => Math.abs(Math.abs(n) - value) < 0.005);
  });
}
