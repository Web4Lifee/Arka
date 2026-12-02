import { computeChart, type ChartKind, type ChartSpec } from '@/charts/analyses';
import { readPeople } from '@/db/queries';
import { openIssues } from '@/guard/store';
import { formatMoney } from '@/lib/format';
import { normalize, searchPeople } from '@/lib/search';

import { planPayment, planPerson, type Draft } from './drafts';
import { findPeople, recentPayments, seasonSummary, unpaidPeople } from './facts';

export type Reply = { text: string; drafts: Draft[]; charts?: ChartSpec[] };

type Lang = 'sq' | 'en';

const EN_WORDS =
  /\b(how|who|what|which|paid|pay|pays|add|show|much|many|recent|latest|unpaid|owe|owes|summary|total|people|register|new|person|hasn|haven|for|from|the|is|are|anything|wrong|check|should|there|any|chart|compare|season|will|we)\b/g;
const SQ_WORDS = /\b(sa|kush|pagoi|paguar|paguan|shto|regjistro|fundit|kemi|mbledhur|persona|personin|nga|per|pagese|pagesa|tarifa)\b/g;

const STOP = new Set(
  (
    'per nga te tek i e se si pagoi paguan paguaj pagese pagesa pagesen shto regjistro vjetore tarifa tarifen tarifes shtese euro eur ' +
    'me ka sa ne dhe pageses ia u qe nje para donacion dhurate sot add a an the for from to paid pay pays payment yearly fee extra ' +
    'euros record of has with donation please pls paguar kush cili cila eshte jane info how much did does is was what who show tell me about'
  ).split(' '),
);

function detectLang(n: string): Lang {
  const en = n.match(EN_WORDS)?.length ?? 0;
  const sq = n.match(SQ_WORDS)?.length ?? 0;
  return en > sq ? 'en' : 'sq';
}

function findAmount(n: string): number | undefined {
  const m = n.match(/(\d+(?:[.,]\d{1,2})?)\s*(?:€|eur|euro|euros)?/);
  if (!m) return undefined;
  const value = Number(m[1].replace(',', '.'));
  return value > 0 && value < 100000 ? value : undefined;
}

function nameWords(n: string) {
  return n
    .replace(/(\d+(?:[.,]\d{1,2})?)/g, ' ')
    .replace(/[€.,!?;:()"]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !STOP.has(w));
}

const say = (lang: Lang, sq: string, en: string) => (lang === 'en' ? en : sq);

function summaryReply(lang: Lang): string {
  const s = seasonSummary();
  if (s.peopleRegistered === 0) return say(lang, 'Ende nuk ka asnjë person të regjistruar.', 'Nobody is registered yet.');
  return say(
    lang,
    `Sezoni ${s.season}: janë mbledhur ${formatMoney(s.collectedEuros)} nga ${formatMoney(s.goalEuros)} (${s.percentOfGoal}%). ` +
      `${s.peoplePaidYearlyFee} nga ${s.peopleRegistered} persona e kanë paguar tarifën vjetore. ` +
      (s.unpaidYearlyFees ? `Mungojnë ende ${s.unpaidYearlyFees} pagesa, gjithsej ${formatMoney(s.outstandingEuros)}.` : 'Asnjë tarifë nuk mungon.'),
    `Season ${s.season}: ${formatMoney(s.collectedEuros)} collected out of ${formatMoney(s.goalEuros)} (${s.percentOfGoal}%). ` +
      `${s.peoplePaidYearlyFee} of ${s.peopleRegistered} people paid the yearly fee. ` +
      (s.unpaidYearlyFees ? `${s.unpaidYearlyFees} fees are still open, ${formatMoney(s.outstandingEuros)} in total.` : 'No fees are missing.'),
  );
}

function unpaidReply(lang: Lang): string {
  const u = unpaidPeople(12);
  if (u.count === 0) {
    return say(
      lang,
      `Askush nuk ka tarifë të papaguar për sezonin ${u.season}.`,
      `Nobody has an unpaid yearly fee for ${u.season}.`,
    );
  }
  const names = u.people.map((p) => p.name).join(', ');
  const more = u.count > u.people.length ? say(lang, ` dhe ${u.count - u.people.length} të tjerë`, ` and ${u.count - u.people.length} more`) : '';
  return say(
    lang,
    `${u.count} persona s’e kanë paguar tarifën ${u.season} (${formatMoney(u.outstandingEuros)}): ${names}${more}.`,
    `${u.count} people still owe the ${u.season} fee (${formatMoney(u.outstandingEuros)}): ${names}${more}.`,
  );
}

function recentReply(lang: Lang): string {
  const list = recentPayments(5);
  if (!list.length) return say(lang, 'Ende nuk ka pagesa.', 'There are no payments yet.');
  const lines = list.map((p) => `• ${p.name} · ${formatMoney(p.amountEuros)} · ${p.date}`).join('\n');
  return say(lang, `Pagesat e fundit:\n${lines}`, `Latest payments:\n${lines}`);
}

function personReply(lang: Lang, query: string): string | undefined {
  const found = findPeople(query, 4);
  if (!found.length) return undefined;
  if (found.length > 1 && !query.includes(' ')) {
    const names = found.map((x) => x.name).join(', ');
    return say(lang, `Cilin keni parasysh: ${names}?`, `Which one do you mean: ${names}?`);
  }
  const p = found[0];
  const fee = {
    paid: say(lang, 'e ka paguar tarifën vjetore', 'has paid the yearly fee'),
    unpaid: say(lang, 'nuk e ka paguar ende tarifën vjetore', 'has not paid the yearly fee yet'),
    none: say(lang, 'nuk ka tarifë vjetore për këtë sezon', 'has no yearly fee this season'),
  }[p.yearlyFee];
  const open = p.openTickets.length
    ? say(lang, ` Pa paguar: ${p.openTickets.map((t) => `${t.season} ${formatMoney(t.amountEuros)}`).join(', ')}.`, ` Open: ${p.openTickets.map((t) => `${t.season} ${formatMoney(t.amountEuros)}`).join(', ')}.`)
    : '';
  return say(lang, `${p.name} ${fee}. Gjithsej ka paguar ${formatMoney(p.totalPaidEuros)}.${open}`, `${p.name} ${fee}. Paid ${formatMoney(p.totalPaidEuros)} in total.${open}`);
}

function paymentReply(lang: Lang, n: string, amount: number): Reply {
  const words = nameWords(n);
  if (!words.length) {
    return { text: say(lang, 'Për kë është pagesa? Shkruani emrin e personit.', 'Who is the payment for? Write the person’s name.'), drafts: [] };
  }
  const matches = searchPeople(readPeople(), words.join(' '), 4);
  if (!matches.length) {
    return {
      text: say(
        lang,
        `Nuk gjeta askënd me emrin “${words.join(' ')}”. Regjistrojeni me “shto personin Emri Babai Mbiemri”.`,
        `I couldn’t find “${words.join(' ')}”. Register them with “add person First Father Last”.`,
      ),
      drafts: [],
    };
  }
  if (matches.length > 1 && words.length < 2) {
    const names = matches.map((p) => `${p.firstName} ${p.lastName}`).join(', ');
    return { text: say(lang, `Cilin keni parasysh: ${names}?`, `Which one do you mean: ${names}?`), drafts: [] };
  }

  const person = matches[0];
  const extra = /\b(shtese|extra|donacion|donation|dhurate)\b/.test(n);
  let res = planPayment({ personId: person.id, amount, type: extra ? 'extra' : 'yearly' });
  let switched = false;
  if (!res.ok && !extra) {
    res = planPayment({ personId: person.id, amount, type: 'extra' });
    switched = res.ok;
  }
  if (!res.ok) return { text: res.error, drafts: [] };

  const name = `${person.firstName} ${person.lastName}`;
  const note = switched
    ? say(lang, ` ${name} e ka paguar tarifën vjetore, ndaj e përgatita si pagesë shtesë.`, ` ${name} already paid the yearly fee, so I set it up as an extra payment.`)
    : '';
  return {
    text: say(lang, `E përgatita pagesën. Kontrollojeni dhe shtypni “Konfirmo”.${note}`, `Payment ready. Check it and tap “Confirm”.${note}`),
    drafts: [res.draft],
  };
}

function personDraftReply(lang: Lang, n: string): Reply {
  const words = nameWords(n.replace(/\b(personin|person|ri|new|register|regjistro|shto)\b/g, ' '));
  if (words.length < 3) {
    return {
      text: say(lang, 'Më duhen tre emra: emri, emri i babait dhe mbiemri.', "I need three names: first name, father's name and last name."),
      drafts: [],
    };
  }
  const [firstName, fatherName, ...rest] = words;
  const res = planPerson({ firstName, fatherName, lastName: rest.join(' ') });
  if (!res.ok) return { text: res.error, drafts: [] };
  return { text: say(lang, 'Kontrollojeni personin dhe shtypni “Konfirmo”.', 'Check the details and tap “Confirm”.'), drafts: [res.draft] };
}

function chartIntent(n: string): ChartKind | undefined {
  if (/\b(muaj|muajve|mujore?|month|months|monthly)\b/.test(n)) return 'monthly';
  if (/krahas|compare|\bvs\b|sezonin e kaluar|vitin e kaluar|last season|last year/.test(n)) return 'compare';
  if (/ritm|parashik|mbulojme|mbulohet|\bpace\b|forecast|reach the goal|on track|will we/.test(n)) return 'pace';
  if (/me shume|me se shumti|kryeson|\btop\b|\bmost\b|biggest|largest/.test(n)) return 'top';
  if (/\b(shtesat|pagesat shtese|extras|extra payments|donacion|donacionet|arsyet?)\b/.test(n)) return 'extras';
  if (/grafik|chart|graph|diagram/.test(n)) return 'season';
  return undefined;
}

function chartReply(lang: Lang, kind: ChartKind): Reply {
  const data = computeChart({ kind });
  return { text: say(lang, data.insight ?? data.title, 'Here is the chart.'), drafts: [], charts: [{ kind }] };
}

function helpText(lang: Lang) {
  return say(
    lang,
    'Mund të më pyesni p.sh.:\n• Sa kemi mbledhur këtë sezon?\n• Kush s’ka paguar ende?\n• Grafik sipas muajve\n• Krahaso me sezonin e kaluar\n• Arben Krasniqi pagoi 35 €\n• Shto personin Emri Babai Mbiemri',
    'Try for example:\n• How much have we collected?\n• Who hasn’t paid yet?\n• Monthly chart\n• Compare with last season\n• Arben Krasniqi paid 35 €\n• Add person First Father Last',
  );
}

export function offlineReply(message: string): Reply {
  const n = normalize(message.replace(/[’‘`´]/g, "'")).replace(/'/g, ' ');
  const lang = detectLang(n);
  const amount = findAmount(n);
  const reply = (text: string): Reply => ({ text, drafts: [] });

  if (amount !== undefined && /\b(pagoi|paguan|paguaj|pagese|pagesa|shto|regjistro|dha|paid|pay|pays|add|record|payment|gave)\b/.test(n)) {
    return paymentReply(lang, n, amount);
  }
  if (/\b(shto|regjistro) (nje )?person|person (te |i )?ri|add (a )?(new )?person|new person|register\b/.test(n)) {
    return personDraftReply(lang, n);
  }
  if (/gabim|kontroll|problem|kujdes|cfare duhet|\bcheck\b|issues?\b|wrong|mistake|anything off|what should i do/.test(n)) {
    const issues = openIssues();
    if (!issues.length) return reply(say(lang, 'Kujdestari nuk gjeti asgjë për t’u kontrolluar.', 'The guardian found nothing to check.'));
    const lines = issues.slice(0, 5).map((i) => `• ${say(lang, i.title, i.brief)}`).join('\n');
    return reply(say(lang, `Kujdestari gjeti ${issues.length}:\n${lines}`, `The guardian found ${issues.length}:\n${lines}`));
  }
  const chart = chartIntent(n);
  if (chart) return chartReply(lang, chart);
  if (/\b(s ?ka|nuk ka|nuk kane|s ?kane) paguar|pa paguar|papaguar|borxh|unpaid|not paid|hasn t paid|haven t paid|still owe|who owes/.test(n)) {
    const owe = unpaidPeople();
    return { ...reply(unpaidReply(lang)), charts: owe.count > 0 ? [{ kind: 'unpaid' }] : undefined };
  }
  if (/fundit|recent|latest|last payments/.test(n)) return reply(recentReply(lang));
  if (/sa persona|sa veta|how many people/.test(n)) {
    const s = seasonSummary();
    return reply(say(lang, `Janë ${s.peopleRegistered} persona të regjistruar.`, `${s.peopleRegistered} people are registered.`));
  }

  const words = nameWords(n);
  if (words.length) {
    const about = personReply(lang, words.join(' '));
    if (about) return reply(about);
  }
  if (/mbledh|gjithsej|total|collected|how much|summary|gjendja|statistik|sa para|sa kemi|sezon|season/.test(n)) {
    return { ...reply(summaryReply(lang)), charts: [{ kind: 'season' }] };
  }
  return reply(helpText(lang));
}
