import { buildSeasonInfo } from '@/data/seasons';
import { computeSeasonStats, seasonStatusMap } from '@/data/stats';
import { readPeople, readSeasons, readSettings, readTickets } from '@/db/queries';
import { formatDate, fullName } from '@/lib/format';
import { comparePeople, searchPeople } from '@/lib/search';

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
  ].join(' ');
}
