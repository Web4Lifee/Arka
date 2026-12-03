import { computeChart, type ChartKind, type ChartSpec } from '@/charts/analyses';
import { buildSeasonInfo } from '@/data/seasons';
import { readExpenses, readPeople, readSeasons, readSettings, readTickets } from '@/db/queries';
import { dateOnReceipt } from '@/expenses/parse';
import { openIssues } from '@/guard/store';
import { capitalize, formatDate, formatMoney, fullName, MONTHS } from '@/lib/format';
import { seasonStartLabel } from '@/lib/season';
import { normalize, searchPeople } from '@/lib/search';
import type { Expense, Person, Ticket } from '@/lib/types';

import { planChange, planExpense, planPayment, planPerson, type ChangeInput, type Draft } from './drafts';
import { findPeople, recentPayments, seasonSummary, unpaidPeople } from './facts';

export type Reply = { text: string; drafts: Draft[]; charts?: ChartSpec[] };

const STOP = new Set(
  (
    'a an the for from to of by on in at with and or is are was were be do does did has have had i me my we our us you it this that ' +
    'please pls can could would should will just now today add record register new person people payment payments pay pays paid gave ' +
    'yearly annual fee fees extra donation euro euros eur delete remove erase change edit correct update fix set make move last latest ' +
    'recent receipt no number amount season start first year goal target total much many how who what which when show tell about his her their'
  ).split(' '),
);

const reply = (text: string, extra: Partial<Reply> = {}): Reply => ({ text, drafts: [], ...extra });

function receiptRef(n: string): number | undefined {
  const m = n.match(/#\s?(\d{1,6})\b|\breceipt\s+(?:no\.?\s*)?(\d{1,6})\b|\bno\.?\s?(\d{1,6})\b/);
  const value = m ? Number(m[1] ?? m[2] ?? m[3]) : NaN;
  return Number.isFinite(value) ? value : undefined;
}

function amounts(n: string): number[] {
  const cleaned = n
    .replace(/#\s?\d+|\breceipt\s+(?:no\.?\s*)?\d+|\bno\.?\s?\d+/g, ' ')
    .replace(/\b20\d{2}\b/g, ' ')
    .replace(/(\d),(\d{3})\b/g, '$1$2');
  return [...cleaned.matchAll(/€?\s?(\d+(?:\.\d{1,2})?)\s*(?:€|eur|euros?)?/g)]
    .map((m) => Number(m[1]))
    .filter((v) => v > 0 && v < 1_000_000);
}

function monthIn(n: string): number | undefined {
  const i = MONTHS.findIndex((m) => new RegExp(`\\b(${m.toLowerCase()}|${m.toLowerCase().slice(0, 3)})\\b`).test(n));
  return i >= 0 ? i : undefined;
}

const yearIn = (n: string) => {
  const m = n.match(/\b(20\d{2})\b/);
  return m ? Number(m[1]) : undefined;
};

function nameWords(n: string) {
  return n
    .replace(/#\s?\d+/g, ' ')
    .replace(/(\d+(?:[.,]\d{1,2})?)/g, ' ')
    .replace(/[€.,!?;:()"]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP.has(w));
}

type Who = { person: Person } | { ask: string } | { none: string } | null;

function pickPerson(words: string[]): Who {
  if (!words.length) return null;
  const people = readPeople();
  for (let size = Math.min(words.length, 3); size >= 1; size--) {
    for (let i = 0; i + size <= words.length; i++) {
      const part = words.slice(i, i + size);
      const matches = searchPeople(people, part.join(' '), 4);
      if (!matches.length) continue;
      if (matches.length > 1 && size < 2) {
        return { ask: `Which one do you mean: ${matches.map((p) => fullName(p)).join(', ')}?` };
      }
      return { person: matches[0] };
    }
  }
  return { none: `I couldn’t find anyone called “${words.join(' ')}”.` };
}

const byDate = (a: Ticket, b: Ticket) => (b.paidAt ?? b.createdAt).localeCompare(a.paidAt ?? a.createdAt);

function draftReply(input: ChangeInput, text: string): Reply {
  const res = planChange(input);
  if (!res.ok) return reply(res.error);
  return { text, drafts: [res.draft] };
}

function findTicket(n: string, amount?: number): { ticket: Ticket } | { text: string } {
  const tickets = readTickets();
  const ref = receiptRef(n);
  if (ref !== undefined) {
    const t = tickets.find((x) => x.number === ref);
    return t ? { ticket: t } : { text: `There is no receipt #${String(ref).padStart(5, '0')}.` };
  }
  const who = pickPerson(nameWords(n));
  if (who && 'ask' in who) return { text: who.ask };
  if (who && 'none' in who) return { text: who.none };
  if (who) {
    const own = tickets.filter((t) => t.personId === who.person.id).sort(byDate);
    const paid = own.filter((t) => t.status === 'paid');
    const t = amount !== undefined ? own.find((x) => x.amount === amount) : (paid[0] ?? own[0]);
    if (t) return { ticket: t };
    return {
      text: amount !== undefined
        ? `${fullName(who.person)} has no payment of ${formatMoney(amount)}.`
        : `${fullName(who.person)} has no payments yet.`,
    };
  }
  if (/\blast\b|\blatest\b/.test(n)) {
    const t = tickets.filter((x) => x.status === 'paid').sort(byDate)[0];
    return t ? { ticket: t } : { text: 'There are no payments yet.' };
  }
  return { text: 'Which payment? For example “delete the last payment”, “delete receipt #00045” or “delete Drita Gashi’s payment”.' };
}

function deleteReply(n: string): Reply {
  const aboutPayment = /\b(payment|payments|receipt)\b|#\s?\d/.test(n) || /\blast\b|\blatest\b/.test(n) || amounts(n).length > 0;
  if (aboutPayment) {
    const found = findTicket(n, amounts(n)[0]);
    if ('text' in found) return reply(found.text);
    return draftReply({ action: 'deletePayment', paymentId: found.ticket.id }, 'Check the payment and tap Delete to remove it.');
  }
  const who = pickPerson(nameWords(n));
  if (!who) return reply('Who should I delete? Write the person’s name, or say which payment.');
  if ('ask' in who) return reply(who.ask);
  if ('none' in who) return reply(who.none);
  return draftReply({ action: 'deletePerson', personId: who.person.id }, 'Check the card and tap Delete to remove this person.');
}

function editReply(n: string): Reply {
  const list = amounts(n);
  if (!list.length) return reply('What should the new amount be? For example “change Drita Gashi’s payment to 40”.');
  const to = list[list.length - 1];
  const found = findTicket(n, list.length > 1 ? list[0] : undefined);
  if ('text' in found) return reply(found.text);
  return draftReply({ action: 'editPayment', paymentId: found.ticket.id, amount: to }, 'Check the change and tap Change to save it.');
}

function seasonReply(n: string): Reply | undefined {
  const info = buildSeasonInfo(readSeasons(), readSettings());
  const month = monthIn(n);
  const year = yearIn(n);
  const asking = /\b(when|what)\b/.test(n);

  if (/\bfirst season\b/.test(n) && year !== undefined && !asking) {
    return draftReply({ action: 'setFirstSeasonYear', year }, 'Check the card and confirm to change the first season.');
  }
  if (month !== undefined && !asking && /\b(start|starts|begin|begins|move|change|set)\b/.test(n)) {
    return draftReply({ action: 'setSeasonMonth', month: month + 1 }, 'Check the new start date and confirm.');
  }
  if (asking) {
    const now = info.current ? `Season ${info.label(info.current.year)} is running. ` : 'No season has started yet. ';
    return reply(`${now}The next one, ${info.label(info.nextYear)}, starts on ${seasonStartLabel(info.nextYear, info.nextDate.getMonth())}.`);
  }
  if (/\b(start|begin|open)\b/.test(n)) {
    return draftReply({ action: 'startSeason' }, 'Starting a season creates the yearly receipts for everyone. Confirm on the card.');
  }
  return undefined;
}

function settingReply(n: string): Reply | undefined {
  const value = amounts(n).pop();
  if (value === undefined || /\b(paid|pay|pays|gave)\b/.test(n)) return undefined;
  if (/\b(fee|fees)\b/.test(n) && (/\b(set|change|make|update|raise|lower)\b/.test(n) || /\bfee (is|to|of)\b/.test(n))) {
    return draftReply({ action: 'setYearlyFee', amount: value }, 'Check the new yearly fee and confirm.');
  }
  if (/\b(goal|target)\b/.test(n)) {
    return draftReply({ action: 'setGoal', amount: value }, 'Check the new season goal and confirm.');
  }
  return undefined;
}

function paymentReply(n: string, amount: number): Reply {
  const who = pickPerson(nameWords(n));
  if (!who) return reply('Who is the payment for? Write the person’s name.');
  if ('ask' in who) return reply(who.ask);
  if ('none' in who) return reply(`${who.none} Register them with “add person First Father Last”.`);

  const person = who.person;
  const extra = /\b(extra|donation|gift|bonus)\b/.test(n);
  let res = planPayment({ personId: person.id, amount, type: extra ? 'extra' : 'yearly' });
  let switched = false;
  if (!res.ok && !extra) {
    res = planPayment({ personId: person.id, amount, type: 'extra' });
    switched = res.ok;
  }
  if (!res.ok) return reply(res.error);
  const note = switched ? ` ${fullName(person)} already paid the yearly fee, so I set it up as an extra payment.` : '';
  return { text: `Payment ready. Check it and tap Confirm.${note}`, drafts: [res.draft] };
}

function personDraftReply(n: string): Reply {
  const words = nameWords(n.replace(/\b(add|register|new|person)\b/g, ' '));
  if (words.length < 3) return reply("I need three names: first name, father's name and last name.");
  const [firstName, fatherName, ...rest] = words;
  const res = planPerson({ firstName, fatherName, lastName: rest.join(' ') });
  if (!res.ok) return reply(res.error);
  return { text: 'Check the details and tap Confirm.', drafts: [res.draft] };
}

const EXPENSE_WORDS = /\b(expense|expenses|spent|spend|spending|bought|buy|purchased?|bill|invoice|costs?)\b/;
const SPEND_STOP = new Set(
  'expense expenses spent spend spending bought buy purchase purchased bill invoice cost costs we us our fund money went go'.split(' '),
);

function expenseWords(n: string) {
  return nameWords(n).filter((w) => !SPEND_STOP.has(w));
}

function findExpense(n: string, amount?: number): { expense: Expense } | { text: string } {
  const all = readExpenses();
  if (!all.length) return { text: 'There are no expenses yet.' };
  const words = expenseWords(n);
  const pool = amount !== undefined ? all.filter((e) => e.amount === amount) : all;
  const hits = words.length
    ? pool.filter((e) => {
        const text = normalize(`${e.vendor} ${e.category} ${e.note ?? ''}`);
        return words.every((w) => text.includes(w));
      })
    : pool;
  if (hits[0]) return { expense: hits[0] };
  const what = [words.join(' '), amount !== undefined ? formatMoney(amount) : ''].filter(Boolean).join(' of ');
  return { text: `I couldn’t find an expense${what ? ` matching “${what}”` : ''}.` };
}

function deleteExpenseReply(n: string): Reply {
  const found = findExpense(n, amounts(n)[0]);
  if ('text' in found) return reply(found.text);
  return draftReply({ action: 'deleteExpense', expenseId: found.expense.id }, 'Check the expense and tap Delete to remove it.');
}

function editExpenseReply(n: string): Reply {
  const list = amounts(n);
  if (!list.length) return reply('What should the new amount be? For example “change the last expense to 80”.');
  const found = findExpense(n, list.length > 1 ? list[0] : undefined);
  if ('text' in found) return reply(found.text);
  return draftReply({ action: 'editExpense', expenseId: found.expense.id, amount: list[list.length - 1] }, 'Check the change and tap Change to save it.');
}

function phrase(n: string, re: RegExp): string {
  const m = n.match(re);
  if (!m) return '';
  return m[1]
    .split(/\s+/)
    .filter((w) => w && !/^\d/.test(w))
    .join(' ')
    .trim();
}

function dayIn(n: string): string | undefined {
  const d = new Date();
  const at = (offset: number) => {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() - offset, 12);
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  };
  if (/\byesterday\b/.test(n)) return at(1);
  const ago = n.match(/\b(\d{1,2}) days? ago\b/);
  if (ago) return at(Number(ago[1]));
  const printed = dateOnReceipt([n]);
  return printed ? at(Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12).getTime() - printed.getTime()) / 86_400_000)) : undefined;
}

function expenseReply(n: string, amount: number): Reply {
  const stop = '(?=\\s+(?:for|on|at|from|to|yesterday|today|\\d)|\\s*$)';
  const vendor = phrase(n, new RegExp(`\\b(?:paid|to|at|from)\\s+(?:the\\s+|a\\s+)?([a-z][a-z ]{1,30}?)${stop}`));
  const item = phrase(n, new RegExp(`\\b(?:bought|for|on)\\s+(?:the\\s+|a\\s+|some\\s+)?([a-z][a-z ]{1,40}?)${stop}`));
  const cats = readSettings().expenseCategories;
  const named = cats.find((c) => n.includes(normalize(c)));
  const res = planExpense({
    amount,
    category: named ?? n,
    vendor: vendor && !/^(the|a|it|them|him|her)$/.test(vendor) ? capitalize(vendor) : '',
    note: item ? item.charAt(0).toUpperCase() + item.slice(1) : undefined,
    date: dayIn(n),
  });
  if (!res.ok) return reply(res.error);
  return { text: 'Expense ready. Check the category and tap Confirm.', drafts: [res.draft] };
}

function spendingReply(n: string): Reply {
  const s = seasonSummary();
  const info = buildSeasonInfo(readSeasons(), readSettings());
  const cats = readSettings().expenseCategories;
  const cat = cats.find((c) => {
    const flat = normalize(c);
    const word = flat.split(/[^a-z]+/)[0];
    return n.includes(flat) || (word.length > 3 && n.includes(word));
  });
  if (cat) {
    const list = readExpenses().filter((e) => e.season === info.active && e.category === cat);
    const total = list.reduce((a, e) => a + e.amount, 0);
    if (!list.length) return reply(`Nothing was spent on ${cat} in ${s.season} yet.`);
    const lines = list.slice(0, 5).map((e) => `• ${e.vendor || e.category} · ${formatMoney(e.amount)} · ${formatDate(e.spentAt)}`);
    return reply(`${formatMoney(total)} went to ${cat} in ${s.season} (${list.length} ${list.length === 1 ? 'expense' : 'expenses'}):\n${lines.join('\n')}`);
  }
  if (s.spentEuros === 0) return reply(`Nothing spent in ${s.season} yet. ${formatMoney(s.leftInFundEuros)} is in the fund.`, { charts: [{ kind: 'fund' }] });
  return reply(`${formatMoney(s.spentEuros)} spent in ${s.season}, ${formatMoney(s.leftInFundEuros)} left in the fund.`, { charts: [{ kind: 'spending' }] });
}

function fundText(): string {
  const s = seasonSummary();
  const carried =
    s.carriedOverEuros > 0
      ? `${formatMoney(s.carriedOverEuros)} carried over + `
      : s.carriedOverEuros < 0
        ? `${formatMoney(-s.carriedOverEuros)} short from earlier seasons + `
        : '';
  return `${formatMoney(s.leftInFundEuros)} is in the fund: ${carried}${formatMoney(s.collectedEuros)} collected − ${formatMoney(s.spentEuros)} spent in ${s.season}.`;
}

function chartIntent(n: string): ChartKind | undefined {
  if (/\bcash ?flow\b|money in and out|in and out\b/.test(n)) return 'cashflow';
  if (/\b(month|months|monthly)\b/.test(n)) return 'monthly';
  if (/\b(compare|comparison|vs|versus)\b|last season|last year/.test(n)) return 'compare';
  if (/\b(pace|forecast|on track)\b|reach the goal|will we/.test(n)) return 'pace';
  if (/\b(top|most|biggest|largest)\b/.test(n)) return 'top';
  if (/\b(extras|donations|reasons?)\b|extra payments/.test(n)) return 'extras';
  if (/\b(chart|graph|diagram|plot)\b/.test(n)) return 'season';
  return undefined;
}

function summaryText(): string {
  const s = seasonSummary();
  if (s.peopleRegistered === 0) return 'Nobody is registered yet.';
  return (
    `Season ${s.season}: ${formatMoney(s.collectedEuros)} collected out of ${formatMoney(s.goalEuros)} (${s.percentOfGoal}%). ` +
    `${s.peoplePaidYearlyFee} of ${s.peopleRegistered} people paid the yearly fee. ` +
    (s.unpaidYearlyFees ? `${s.unpaidYearlyFees} fees are still open, ${formatMoney(s.outstandingEuros)} in total.` : 'No fees are missing.')
  );
}

function unpaidText(): string {
  const u = unpaidPeople(12);
  if (u.count === 0) return `Nobody has an unpaid yearly fee for ${u.season}.`;
  const more = u.count > u.people.length ? ` and ${u.count - u.people.length} more` : '';
  return `${u.count} people still owe the ${u.season} fee (${formatMoney(u.outstandingEuros)}): ${u.people.map((p) => p.name).join(', ')}${more}.`;
}

function recentText(): string {
  const list = recentPayments(5);
  if (!list.length) return 'There are no payments yet.';
  return `Latest payments:\n${list.map((p) => `• ${p.name} · ${formatMoney(p.amountEuros)} · ${p.date} · ${p.receipt}`).join('\n')}`;
}

function personText(words: string[]): string | undefined {
  const found = findPeople(words.join(' '), 4);
  if (!found.length) return undefined;
  if (found.length > 1 && words.length < 2) return `Which one do you mean: ${found.map((x) => x.name).join(', ')}?`;
  const p = found[0];
  const fee = { paid: 'has paid the yearly fee', unpaid: 'has not paid the yearly fee yet', none: 'has no yearly fee this season' }[p.yearlyFee];
  const open = p.openTickets.length ? ` Open: ${p.openTickets.map((t) => `${t.season} ${formatMoney(t.amountEuros)}`).join(', ')}.` : '';
  return `${p.name} ${fee}. Paid ${formatMoney(p.totalPaidEuros)} in total.${open}`;
}

const HELP =
  'Try for example:\n• How much have we collected?\n• Who hasn’t paid yet?\n• Arben Krasniqi paid 35\n• We paid the gardener 70 for mowing\n• How much is left in the fund?\n' +
  '• Where did the money go?\n• Delete the last expense\n• Make the season report\n• Add person First Father Last\n• Delete the last payment\n' +
  '• Change Drita Gashi’s payment to 40\n• Start the next season\n• The season starts in November\n• Set the yearly fee to 40';

export function offlineReply(message: string): Reply {
  const n = normalize(message.replace(/[’‘`´']/g, ' '));
  const amount = amounts(n)[0];

  const aboutExpense = /\b(expense|expenses|spending|bill|invoice|purchase)\b/.test(n);
  if (/\b(delete|remove|erase)\b/.test(n)) return aboutExpense ? deleteExpenseReply(n) : deleteReply(n);
  if (/\b(change|edit|correct|fix|update)\b/.test(n) && aboutExpense) return editExpenseReply(n);
  if (/\b(change|edit|correct|fix|update)\b/.test(n) && /\b(payment|receipt)\b|#\s?\d/.test(n)) return editReply(n);

  if (/\breport\b/.test(n)) {
    return draftReply({ action: 'seasonReport', year: yearIn(n) }, 'Open the report to check the summary and share it as a PDF.');
  }
  const spending = EXPENSE_WORDS.test(n) || /\b(we|i) (paid|gave)\b/.test(n) || /^paid (the|a|an|for)\b/.test(n);
  if (amount !== undefined && spending && !/\bhow much\b/.test(n)) return expenseReply(n, amount);

  const setting = settingReply(n);
  if (setting) return setting;
  if (/\bseason\b/.test(n)) {
    const season = seasonReply(n);
    if (season) return season;
  }

  if (amount !== undefined && /\b(paid|pay|pays|add|record|payment|gave)\b/.test(n)) return paymentReply(n, amount);
  if (/\b(add|register|new) (a )?(new )?person\b|\bregister\b/.test(n)) return personDraftReply(n);

  if (/\b(check|issues?|wrong|mistakes?|problems?)\b|anything off|what should i do/.test(n)) {
    const issues = openIssues();
    if (!issues.length) return reply('The guardian found nothing to check.');
    return reply(`The guardian found ${issues.length}:\n${issues.slice(0, 5).map((i) => `• ${i.title}`).join('\n')}`);
  }

  if (/\b(fund|balance)\b|how much (is|do we have) left|money left|left in the/.test(n)) {
    return reply(fundText(), { charts: [{ kind: 'fund' }] });
  }
  if (/where (did|does) (the|our) money go|\b(spent|spend|spending|expenses|costs)\b/.test(n)) return spendingReply(n);

  const chart = chartIntent(n);
  if (chart) {
    const data = computeChart({ kind: chart });
    return reply(data.insight ?? data.title, { charts: [{ kind: chart }] });
  }

  if (/\b(unpaid|owe|owes|owing|debt|debts)\b|not paid|hasn t paid|haven t paid|hasnt paid/.test(n)) {
    return reply(unpaidText(), { charts: unpaidPeople().count > 0 ? [{ kind: 'unpaid' }] : undefined });
  }
  if (/\b(recent|latest)\b|last payments/.test(n)) return reply(recentText());
  if (/how many people/.test(n)) return reply(`${seasonSummary().peopleRegistered} people are registered.`);

  const words = nameWords(n);
  const about = words.length ? personText(words) : undefined;
  if (about) return reply(about);

  if (/\b(collected|total|summary|status|season)\b|how much/.test(n)) return reply(summaryText(), { charts: [{ kind: 'season' }] });
  return reply(HELP);
}
