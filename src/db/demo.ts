import { addPerson, createPayment, startSeason } from './actions';
import { db } from './client';
import { changed } from './live';
import { readSeasons, readSettings, readTickets } from './queries';

const NAMES: [string, string, string][] = [
  ['Arben', 'Ismet', 'Krasniqi'],
  ['Drita', 'Halil', 'Gashi'],
  ['Fatmir', 'Rexhep', 'Berisha'],
  ['Valbona', 'Sami', 'Hoxha'],
  ['Besnik', 'Agim', 'Çelaj'],
  ['Mimoza', 'Fadil', 'Shala'],
  ['Ilir', 'Bajram', 'Morina'],
  ['Teuta', 'Naim', 'Kelmendi'],
  ['Gëzim', 'Ramadan', 'Rama'],
  ['Shpresa', 'Xhevdet', 'Bytyqi'],
  ['Luan', 'Hysen', 'Thaçi'],
  ['Arta', 'Skender', 'Zeqiri'],
];

export function seedDemoData() {
  const people = NAMES.map(([firstName, fatherName, lastName]) => addPerson({ firstName, fatherName, lastName }));
  if (readSeasons().length === 0) startSeason();

  const settings = readSettings();
  const open = readTickets().filter((t) => t.kind === 'annual' && t.status === 'unpaid');
  const day = 86_400_000;

  open.slice(0, 7).forEach((t, i) => {
    const amount = i === 2 ? settings.annualFee + 15 : settings.annualFee;
    const ticket = createPayment({
      personId: t.personId,
      amount,
      reasons: settings.reasons.slice(0, 1),
      settleTicketId: t.id,
    });
    db.runSync('UPDATE tickets SET paid_at = ? WHERE id = ?', new Date(Date.now() - (i * 3 + 1) * day).toISOString(), ticket.id);
  });

  createPayment({ personId: people[0].id, amount: 20, reasons: settings.reasons.slice(1, 2), note: 'Për kositjen e verës' });
  createPayment({ personId: people[5].id, amount: 50, reasons: settings.reasons.slice(2, 3) });
  changed();
}
