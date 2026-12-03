import type { Expense, Person, Ticket } from '@/lib/types';

export type CategoryTotal = { category: string; amount: number; count: number };

export type Fund = {
  season: number;
  opening: number;
  collected: number;
  spent: number;
  balance: number;
  categories: CategoryTotal[];
  count: number;
};

const round = (n: number) => Math.round(n * 100) / 100;

export function computeFund(people: Person[], tickets: Ticket[], expenses: Expense[], season: number): Fund {
  const ids = new Set(people.map((p) => p.id));
  let opening = 0;
  let collected = 0;
  let spent = 0;
  for (const t of tickets) {
    if (t.status !== 'paid' || !ids.has(t.personId)) continue;
    if (t.season < season) opening += t.amount;
    else if (t.season === season) collected += t.amount;
  }
  const groups = new Map<string, CategoryTotal>();
  let count = 0;
  for (const e of expenses) {
    if (e.season < season) opening -= e.amount;
    else if (e.season === season) {
      spent += e.amount;
      count++;
      const g = groups.get(e.category) ?? { category: e.category, amount: 0, count: 0 };
      g.amount += e.amount;
      g.count++;
      groups.set(e.category, g);
    }
  }
  return {
    season,
    opening: round(opening),
    collected: round(collected),
    spent: round(spent),
    balance: round(opening + collected - spent),
    categories: [...groups.values()].map((g) => ({ ...g, amount: round(g.amount) })).sort((a, b) => b.amount - a.amount),
    count,
  };
}

export function seasonExpenses(expenses: Expense[], season: number): Expense[] {
  return expenses.filter((e) => e.season === season).sort((a, b) => b.spentAt.localeCompare(a.spentAt));
}
