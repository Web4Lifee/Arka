import { computeFund } from '@/data/fund';
import { buildSeasonInfo } from '@/data/seasons';
import { computeSeasonStats, seasonStatusMap } from '@/data/stats';
import { readExpenses, readPeople, readSeasons, readSettings, readTickets } from '@/db/queries';
import { formatDate, fullName, receiptNumber } from '@/lib/format';
import { comparePeople, normalize, searchPeople } from '@/lib/search';

function load() {
  const people = readPeople();
  const tickets = readTickets();
  const settings = readSettings();
  const info = buildSeasonInfo(readSeasons(), settings);
  return { people, tickets, settings, info };
}

const euros = (n: number) => Math.round(n * 100) / 100;

export function seasonSummary() {
  const { people, tickets, settings, info } = load();
  const s = computeSeasonStats(people, tickets, settings, info.active);
  const f = computeFund(people, tickets, readExpenses(), info.active);
  return {
    season: info.label(info.active),
    started: !!info.current,
    collectedEuros: euros(s.collected),
    goalEuros: euros(s.goal),
    remainingEuros: euros(s.remaining),
    percentOfGoal: Math.round(s.progress * 100),
    peoplePaidYearlyFee: s.paidPeople,
    peopleRegistered: s.totalPeople,
    unpaidYearlyFees: s.unpaidCount,
    outstandingEuros: euros(s.outstanding),
    extraEuros: euros(s.extra),
    paymentsCount: s.paymentsCount,
    yearlyFeeEuros: settings.annualFee,
    spentEuros: f.spent,
    carriedOverEuros: f.opening,
    leftInFundEuros: f.balance,
  };
}

export function findExpenses(query = '', limit = 8) {
  const { info } = load();
  const words = normalize(query).split(/s+/).filter((w) => w.length > 1);
  const all = readExpenses();
  const hits = words.length
    ? all.filter((e) => {
        const text = normalize(`${e.vendor} ${e.category} ${e.note ?? ''}`);
        return words.every((w) => text.includes(w));
      })
    : all.filter((e) => e.season === info.active);
  return {
    matched: hits.length,
    totalEuros: euros(hits.reduce((a, e) => a + e.amount, 0)),
    expenses: hits.slice(0, limit).map((e) => ({
      expenseId: e.id,
      paidTo: e.vendor || '—',
      category: e.category,
      amountEuros: e.amount,
      date: formatDate(e.spentAt),
      season: info.label(e.season),
    })),
  };
}

export function findPeople(query: string, limit = 5) {
  const { people, tickets, info } = load();
  const status = seasonStatusMap(tickets, info.active);
  return searchPeople(people, query, limit).map((p) => {
    const own = tickets.filter((t) => t.personId === p.id);
    return {
      id: p.id,
      name: fullName(p),
      fatherName: p.fatherName,
      yearlyFee: status.get(p.id) ?? 'none',
      totalPaidEuros: euros(own.filter((t) => t.status === 'paid').reduce((a, t) => a + t.amount, 0)),
      openTickets: own
        .filter((t) => t.status === 'unpaid')
        .map((t) => ({ season: info.label(t.season), amountEuros: t.amount })),
      payments: [...own]
        .sort((a, b) => (b.paidAt ?? b.createdAt).localeCompare(a.paidAt ?? a.createdAt))
        .slice(0, 6)
        .map((t) => ({
          paymentId: t.id,
          receipt: receiptNumber(t.number),
          amountEuros: t.amount,
          type: t.kind === 'annual' ? `yearly fee ${info.label(t.season)}` : 'extra',
          status: t.status,
          date: formatDate(t.paidAt ?? t.createdAt),
        })),
    };
  });
}

export function unpaidPeople(limit = 15) {
  const { people, tickets, info } = load();
  const open = tickets.filter((t) => t.kind === 'annual' && t.status === 'unpaid' && t.season === info.active);
  const byId = new Map(people.map((p) => [p.id, p]));
  const list = open
    .map((t) => ({ person: byId.get(t.personId), amount: t.amount }))
    .filter((x) => !!x.person)
    .sort((a, b) => comparePeople(a.person!, b.person!));
  return {
    season: info.label(info.active),
    count: list.length,
    outstandingEuros: euros(list.reduce((a, x) => a + x.amount, 0)),
    people: list.slice(0, limit).map((x) => ({ id: x.person!.id, name: fullName(x.person!), amountEuros: x.amount })),
  };
}

export function recentPayments(count = 5) {
  const { people, tickets, info } = load();
  const byId = new Map(people.map((p) => [p.id, p]));
  return tickets
    .filter((t) => t.status === 'paid' && t.paidAt && byId.has(t.personId))
    .sort((a, b) => (b.paidAt ?? '').localeCompare(a.paidAt ?? ''))
    .slice(0, count)
    .map((t) => ({
      paymentId: t.id,
      receipt: receiptNumber(t.number),
      personId: t.personId,
      name: fullName(byId.get(t.personId)!),
      amountEuros: t.amount,
      date: formatDate(t.paidAt!),
      type: t.kind === 'annual' ? `yearly fee ${info.label(t.season)}` : 'extra',
    }));
}

export function contextLine() {
  const { people, settings, info } = load();
  return [
    `Today is ${formatDate(new Date())}.`,
    `Active season: ${info.label(info.active)}${info.current ? '' : ' (not started yet)'}.`,
    `Yearly fee: ${settings.annualFee} euros per person. Season goal: ${settings.goal} euros.`,
    `Registered people: ${people.length}.`,
    `Expense categories: ${settings.expenseCategories.join(', ')}.`,
  ].join(' ');
}
