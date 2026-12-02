import { router } from 'expo-router';
import { useMemo } from 'react';

import { loadChartInput } from '@/charts/analyses';
import { deleteTicket, updateTicketAmount } from '@/db/actions';
import { usePeople, useSeasons, useSettings, useTickets } from '@/db/queries';
import { formatMoney, receiptNumber } from '@/lib/format';
import { attempt, confirm, haptic } from '@/lib/platform';

import { checkNewPayment, runChecks, type Issue, type IssueAction } from './checks';
import { useDismissed } from './store';

export { dismissIssue } from './store';

export function useIssues(): Issue[] {
  const people = usePeople();
  const tickets = useTickets();
  const settings = useSettings();
  const seasons = useSeasons();
  const dismissed = useDismissed();
  return useMemo(
    () => runChecks({ people, tickets, settings, seasons }).filter((i) => !dismissed.has(i.id)),
    [people, tickets, settings, seasons, dismissed],
  );
}

export function actionLabel(a: IssueAction): string {
  switch (a.type) {
    case 'fixAmount':
      return `Ndrysho në ${formatMoney(a.to)}`;
    case 'deleteTicket':
      return 'Fshi të dytën';
    case 'openPerson':
      return 'Hap kartelën';
    case 'openTicket':
      return 'Shiko';
  }
}

export async function runAction(a: IssueAction) {
  if (a.type === 'openPerson') return router.push(`/person/${a.personId}`);
  if (a.type === 'openTicket') return router.push(`/ticket/${a.ticketId}`);
  if (a.type === 'fixAmount') {
    const ok = await confirm({
      title: `Të ndryshohet shuma në ${formatMoney(a.to)}?`,
      message: `Nga ${formatMoney(a.from)} në ${formatMoney(a.to)}.`,
      confirmText: 'Ndrysho',
    });
    if (!ok) return;
    attempt(() => {
      updateTicketAmount(a.ticketId, a.to);
      haptic.success();
    });
    return;
  }
  const ok = await confirm({
    title: `Të fshihet ${receiptNumber(a.number)}?`,
    message: `Pagesa prej ${formatMoney(a.amount)} fshihet. Nuk kthehet mbrapsht.`,
    confirmText: 'Fshij',
    destructive: true,
  });
  if (!ok) return;
  attempt(() => {
    deleteTicket(a.ticketId);
    haptic.warning();
  });
}

export async function confirmPayments(payments: { personId: string; amount: number }[], windowMinutes = 15): Promise<boolean> {
  const input = loadChartInput();
  const warnings = payments.flatMap((p) => checkNewPayment(input, p, windowMinutes));
  if (!warnings.length) return true;
  const shown = warnings.slice(0, 4).join('\n\n') + (warnings.length > 4 ? `\n\n…dhe ${warnings.length - 4} të tjera.` : '');
  return confirm({ title: 'Kontrolloni para se të ruhet', message: shown, confirmText: 'Ruaje gjithsesi' });
}
