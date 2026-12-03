import { router } from 'expo-router';
import { useMemo } from 'react';

import { loadChartInput } from '@/charts/analyses';
import { deleteExpense, deleteTicket, updateExpenseAmount, updateTicketAmount } from '@/db/actions';
import { readExpenses, useExpenses, usePeople, useSeasons, useSettings, useTickets } from '@/db/queries';
import { formatMoney, receiptNumber } from '@/lib/format';
import { attempt, confirm, haptic } from '@/lib/platform';
import type { Expense } from '@/lib/types';

import { checkNewExpense, checkNewPayment, runChecks, type Issue, type IssueAction } from './checks';
import { useDismissed } from './store';

export { dismissIssue } from './store';

export function useIssues(): Issue[] {
  const people = usePeople();
  const tickets = useTickets();
  const settings = useSettings();
  const seasons = useSeasons();
  const expenses = useExpenses();
  const dismissed = useDismissed();
  return useMemo(
    () => runChecks({ people, tickets, settings, seasons, expenses }).filter((i) => !dismissed.has(i.id)),
    [people, tickets, settings, seasons, expenses, dismissed],
  );
}

export function actionLabel(a: IssueAction): string {
  switch (a.type) {
    case 'fixAmount':
    case 'fixExpense':
      return `Change to ${formatMoney(a.to)}`;
    case 'deleteTicket':
    case 'deleteExpense':
      return 'Delete the second';
    case 'openPerson':
      return 'Open person';
    case 'openTicket':
    case 'openExpense':
      return 'View';
  }
}

async function changeAmount(from: number, to: number, apply: () => void) {
  const ok = await confirm({
    title: `Change the amount to ${formatMoney(to)}?`,
    message: `From ${formatMoney(from)} to ${formatMoney(to)}.`,
    confirmText: 'Change',
  });
  if (!ok) return;
  attempt(() => {
    apply();
    haptic.success();
  });
}

async function remove(title: string, message: string, apply: () => void) {
  const ok = await confirm({ title, message: `${message} This can’t be undone.`, confirmText: 'Delete', destructive: true });
  if (!ok) return;
  attempt(() => {
    apply();
    haptic.warning();
  });
}

export async function runAction(a: IssueAction) {
  switch (a.type) {
    case 'openPerson':
      return router.push(`/person/${a.personId}`);
    case 'openTicket':
      return router.push(`/ticket/${a.ticketId}`);
    case 'openExpense':
      return router.push({ pathname: '/expense/[id]', params: { id: a.expenseId } });
    case 'fixAmount':
      return changeAmount(a.from, a.to, () => updateTicketAmount(a.ticketId, a.to));
    case 'fixExpense':
      return changeAmount(a.from, a.to, () => updateExpenseAmount(a.expenseId, a.to));
    case 'deleteTicket':
      return remove(`Delete ${receiptNumber(a.number)}?`, `The ${formatMoney(a.amount)} payment is deleted.`, () =>
        deleteTicket(a.ticketId),
      );
    case 'deleteExpense':
      return remove(`Delete this expense?`, `${a.label} · ${formatMoney(a.amount)} is deleted.`, () => deleteExpense(a.expenseId));
  }
}

function confirmWarnings(warnings: string[]): Promise<boolean> {
  if (!warnings.length) return Promise.resolve(true);
  const shown = warnings.slice(0, 4).join('\n\n') + (warnings.length > 4 ? `\n\n…and ${warnings.length - 4} more.` : '');
  return confirm({ title: 'Check before saving', message: shown, confirmText: 'Save anyway' });
}

export function confirmPayments(payments: { personId: string; amount: number }[], windowMinutes = 15): Promise<boolean> {
  const input = loadChartInput();
  return confirmWarnings(payments.flatMap((p) => checkNewPayment(input, p, windowMinutes)));
}

export function confirmExpense(input: Pick<Expense, 'amount' | 'category' | 'vendor' | 'spentAt'>, ignoreId?: string): Promise<boolean> {
  return confirmWarnings(checkNewExpense(readExpenses(), input, ignoreId));
}
