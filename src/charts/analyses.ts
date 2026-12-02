import { buildSeasonInfo } from '@/data/seasons';
import { computeSeasonStats, knownSeasons } from '@/data/stats';
import { readPeople, readSeasons, readSettings, readTickets } from '@/db/queries';
import { formatDate, formatMoney, fullName, MONTHS, MONTHS_SHORT } from '@/lib/format';
import type { Person, SeasonRecord, Settings, Ticket } from '@/lib/types';

export const CHART_KINDS = ['season', 'monthly', 'compare', 'top', 'extras', 'pace', 'unpaid'] as const;
export type ChartKind = (typeof CHART_KINDS)[number];
export type ChartSpec = { kind: ChartKind; season?: number };

export type Bar = { label: string; value: number; sub?: string; highlight?: boolean; faded?: boolean; personId?: string };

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
    | { type: 'empty' }
  );

export type ChartInput = { people: Person[]; tickets: Ticket[]; settings: Settings; seasons: SeasonRecord[] };

export const QUICK_CHARTS: { kind: ChartKind; label: string }[] = [
  { kind: 'season', label: 'Ky sezon' },
  { kind: 'monthly', label: 'Sipas muajve' },
  { kind: 'compare', label: 'Krahaso sezonet' },
  { kind: 'pace', label: 'A e mbulojmë koston?' },
  { kind: 'top', label: 'Kush pagoi më shumë' },
  { kind: 'extras', label: 'Pagesat shtesë' },
  { kind: 'unpaid', label: 'Kush s’ka paguar' },
];

const DAY = 86_400_000;
const money = (n: number) => formatMoney(Math.round(n * 100) / 100);

export function loadChartInput(): ChartInput {
  return { people: readPeople(), tickets: readTickets(), settings: readSettings(), seasons: readSeasons() };
}

export function computeChart(spec: ChartSpec, input: ChartInput = loadChartInput(), now = new Date()): ChartData {
  const { people, tickets, settings, seasons } = input;
  const info = buildSeasonInfo(seasons, settings);
  const known = knownSeasons(tickets, info.active);
  const season = spec.season !== undefined && known.includes(spec.season) ? spec.season : info.active;
  const label = info.label(season);
  const monthOf = (year: number) => seasons.find((s) => s.year === year)?.month ?? settings.seasonStartMonth;
  const start = new Date(season, monthOf(season), 1).getTime();
  const end = new Date(season, monthOf(season) + 12, 1).getTime();
  const ids = new Set(people.map((p) => p.id));
  const byId = new Map(people.map((p) => [p.id, p]));
  const paid = tickets.filter((t) => t.season === season && t.status === 'paid' && ids.has(t.personId));
  const stats = computeSeasonStats(people, tickets, settings, season);
  const subtitle = `Sezoni ${label}`;

  if (!people.length) {
    return { type: 'empty', title: 'Ende pa të dhëna', subtitle, brief: 'There is no data yet.' };
  }

  switch (spec.kind) {
    case 'season':
      return {
        type: 'summary',
        title: 'Gjendja e sezonit',
        subtitle,
        collected: stats.collected,
        goal: stats.goal,
        progress: stats.progress,
        paid: stats.paidPeople,
        total: stats.totalPeople,
        unpaid: stats.unpaidCount,
        outstanding: stats.outstanding,
        extra: stats.extra,
        insight: stats.remaining > 0 ? `Mungojnë ${money(stats.remaining)} deri te kostoja.` : 'Kostoja e sezonit është mbuluar.',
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
        title: 'Të mbledhura sipas muajve',
        subtitle,
        bars,
        insight: max > 0 ? `Muaji më i mirë: ${bestName} me ${money(max)}.` : 'Ende s’ka pagesa këtë sezon.',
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
        insight = `Deri më sot: ${money(stats.collected)} këtë sezon, ${money(prevByNow)} në të njëjtën kohë sezonin e kaluar.`;
        sameTime = ` By the same point last season they had ${money(prevByNow)}, now ${money(stats.collected)}.`;
      }
      return {
        type: 'compare',
        title: 'Krahasimi i sezoneve',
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
          sub: v.extra > 0 ? `${money(v.fee)} tarifë + ${money(v.extra)} shtesë` : 'tarifa vjetore',
          highlight: i === 0,
          personId: id,
        }));
      return {
        type: 'ranking',
        title: 'Kush pagoi më shumë',
        subtitle,
        rows,
        insight: rows[0] ? `${rows[0].label} kryeson me ${money(rows[0].value)}.` : undefined,
        brief: rows.map((r) => `${r.label} ${money(r.value)}`).join(', ') || 'No payments yet.',
      };
    }

    case 'extras': {
      const groups = new Map<string, number>();
      for (const t of paid) {
        if (t.kind === 'payment') {
          const key = t.reasons[0] ?? 'Pa arsye';
          groups.set(key, (groups.get(key) ?? 0) + t.amount);
        } else {
          const over = t.amount - (t.due ?? settings.annualFee);
          if (over > 0) groups.set('Mbi tarifën vjetore', (groups.get('Mbi tarifën vjetore') ?? 0) + over);
        }
      }
      const rows = [...groups.entries()].sort((a, b) => b[1] - a[1]).map(([labelText, value], i) => ({ label: labelText, value, highlight: i === 0 }));
      return {
        type: 'ranking',
        title: 'Pagesat shtesë sipas arsyes',
        subtitle: `${subtitle} · gjithsej ${money(stats.extra)}`,
        rows,
        insight: rows.length ? `Shumica e shtesave shkon për “${rows[0].label}”.` : 'Ende s’ka pagesa shtesë.',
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
        insight = 'Kostoja është mbuluar. Çdo pagesë tjetër është tepricë.';
        brief = `The goal of ${money(stats.goal)} is already covered (${money(stats.collected)}).`;
      } else if (now.getTime() >= end) {
        insight = `Sezoni u mbyll me ${money(stats.collected)}, ${money(stats.remaining)} nën koston.`;
        brief = `Season ended at ${money(stats.collected)}, ${money(stats.remaining)} short of the goal.`;
      } else {
        const days = Math.max(1, (now.getTime() - start) / DAY);
        const perDay = stats.collected / days;
        const eta = perDay > 0 ? now.getTime() + (stats.remaining / perDay) * DAY : Infinity;
        const allPay = stats.collected + stats.outstanding >= stats.goal;
        const when = eta < end ? `Me këtë ritëm kostoja mbulohet rreth ${formatDate(new Date(eta))}.` : `Me këtë ritëm kostoja nuk mbulohet brenda sezonit.`;
        const tip = stats.unpaidCount
          ? ` ${stats.unpaidCount} tarifa të papaguara sjellin ${money(stats.outstanding)}${allPay ? ' dhe e mbulojnë koston' : ''}.`
          : '';
        insight = when + tip;
        brief = `${money(stats.collected)} of ${money(stats.goal)} after ${Math.round(days)} days. ${eta < end ? `At this pace the goal is reached around ${new Date(eta).toDateString()}.` : 'At this pace the goal is not reached this season.'} ${stats.unpaidCount} unpaid fees worth ${money(stats.outstanding)}.`;
      }
      return { type: 'bars', title: 'Ritmi drejt kostos', subtitle: `${subtitle} · kostoja ${money(stats.goal)}`, bars: cumulative, goal: stats.goal, insight, brief };
    }

    case 'unpaid': {
      const rows = tickets
        .filter((t) => t.season === season && t.kind === 'annual' && t.status === 'unpaid' && ids.has(t.personId))
        .map((t) => ({ label: fullName(byId.get(t.personId)!), value: t.amount, personId: t.personId }))
        .sort((a, b) => a.label.localeCompare(b.label));
      return {
        type: 'ranking',
        title: 'Kush s’ka paguar',
        subtitle: `${subtitle} · ${rows.length} persona · ${money(stats.outstanding)}`,
        rows,
        insight: rows.length ? undefined : 'Të gjithë e kanë paguar tarifën.',
        brief: rows.length ? `${rows.length} people owe ${money(stats.outstanding)}: ${rows.map((r) => r.label).join(', ')}.` : 'Everyone has paid.',
      };
    }
  }
}
