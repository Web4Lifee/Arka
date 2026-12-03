import {
  createSessionAsync,
  getAvailabilityAsync,
  LanguageModelError,
  prepareAsync,
  schema,
  type LanguageModelSession,
  type ModelAvailability,
} from 'expo-ai';
import { Platform } from 'react-native';

import { CHART_KINDS, computeChart, type ChartSpec } from '@/charts/analyses';
import { openIssues } from '@/guard/store';

import { CHANGE_ACTIONS, describeDraft, planChange, planExpense, planPayment, planPerson, type ChangeInput, type Draft } from './drafts';
import { contextLine, findExpenses, findPeople, recentPayments, seasonSummary, unpaidPeople } from './facts';

export type DeviceModel =
  | { status: 'checking' }
  | { status: 'ready'; name: string; contextTokens: number | null; readsPhotos: boolean }
  | { status: 'downloadable' | 'downloading'; progress: number | null }
  | { status: 'off'; reason: string };

export const modelName = Platform.OS === 'ios' ? 'Apple Intelligence' : 'Gemini Nano';

const REASONS: Record<string, string> = {
  'module-unavailable': 'This build doesn’t include the expo-ai module (for example Expo Go). A development build is needed.',
  'unsupported-os-version':
    Platform.OS === 'ios' ? 'Needs iOS 26 or newer.' : 'This Android version doesn’t support the on-device model.',
  'unsupported-os': 'This system has no on-device AI model.',
  'unsupported-device':
    Platform.OS === 'ios'
      ? 'This iPhone doesn’t have Apple Intelligence. It needs an iPhone 15 Pro, any iPhone 16 or 17, or iPhone Air.'
      : 'This phone doesn’t have Gemini Nano (Pixel 9/10 and Galaxy S25/S26 do, for example).',
  'intelligence-disabled': 'Apple Intelligence is turned off. Turn it on in Settings → Apple Intelligence & Siri.',
  'model-unavailable': 'The system model isn’t ready yet (it may still be downloading). Try again a bit later.',
  'unsupported-language': 'The phone’s language isn’t supported by Apple Intelligence. Set the iPhone and Siri language to English.',
  'language-support-unknown': 'It isn’t known whether the model supports this language.',
};

export const reasonText = (reason: string) => REASONS[reason] ?? `The on-device model isn’t available (${reason}).`;

function toState(a: ModelAvailability): DeviceModel {
  if (a.status === 'available') {
    const c = a.capabilities;
    const readsPhotos = Platform.OS === 'ios' ? c.imageTools === 'supported' : c.images !== 'unsupported';
    return { status: 'ready', name: modelName, contextTokens: c.contextTokens, readsPhotos };
  }
  if (a.status === 'unavailable') return { status: 'off', reason: a.reason };
  if (a.status === 'not-ready') return { status: 'off', reason: 'model-unavailable' };
  return { status: a.status, progress: a.progress };
}

export async function checkDeviceModel(): Promise<DeviceModel> {
  try {
    return toState(await getAvailabilityAsync());
  } catch {
    return { status: 'off', reason: 'module-unavailable' };
  }
}

export async function downloadDeviceModel(onProgress: (p: number | null) => void): Promise<DeviceModel> {
  return toState(await prepareAsync({ allowDownload: true, onProgress }));
}

const INSTRUCTIONS = `You are the assistant inside Arka, an app that collects a yearly yard-maintenance fee and extra payments from a group of people, and records what the money is spent on. Money is in euros.
Rules:
- Always use the tools to get numbers and names. Never guess them.
- To add a payment: call findPeople to get the person's id, then call preparePayment. If several people match, ask which one.
- If the person does not exist, offer to register them with prepareNewPerson (it needs first name, father's name and last name).
- Money the group spends (gardener, cleaning, tools, repairs, electricity) is an expense: call prepareExpense. Money a person pays in is a payment.
- For spending questions use findExpenses or seasonSummary (spent, carried over, left in the fund).
- For a season report for the neighbors, call prepareChange with seasonReport.
- To delete or change an expense, call findExpenses for its id, then prepareChange with deleteExpense or editExpense.
- To delete a person or a payment, change a payment's amount, start the next season, move the season start month, set the first season's year, or change the yearly fee or the goal: call prepareChange. Get person ids and payment ids from findPeople or recentPayments first.
- preparePayment, prepareExpense, prepareNewPerson and prepareChange do not change anything. They show a card that the user confirms. Never say something was saved, deleted or changed.
- Keep replies short: one to four sentences, plain text, no tables, no markdown.
- For trends, comparisons, rankings, forecasts or "show me" questions, call showChart and then say in one or two sentences what it shows.
- When asked if something is wrong, what to check, or what to do next, call checkIssues and explain the most important points.
- Always reply in English.`;

export type DraftSink = { drafts: Draft[]; charts: ChartSpec[] };

function buildTools(sink: DraftSink) {
  return [
    {
      name: 'checkIssues',
      description:
        'Problems the app found in the data: possible typos in amounts, double entries, people who owe several seasons, people who usually pay by now, risk of missing the goal.',
      inputSchema: schema.object({}),
      execute: () => {
        const issues = openIssues();
        return issues.length ? issues.map((i) => `- ${i.brief}`).join('\n') : 'Nothing to check, the data looks fine.';
      },
    },
    {
      name: 'showChart',
      description:
        'Show a chart in the chat. season = totals of a season, monthly = money collected per month, compare = seasons side by side, top = who paid the most, extras = extra payments by reason, pace = progress toward the goal with a forecast, unpaid = who still owes, fund = money in, spent and left, spending = expenses by category, cashflow = money in and out per month.',
      inputSchema: schema.object({
        chart: schema.enum(CHART_KINDS),
        season: schema.optional(schema.integer({ minimum: 2000, maximum: 2100, description: 'Start year of the season, e.g. 2026 for 2026/27. Omit for the active season.' })),
      }),
      execute: ({ chart, season }: { chart: ChartSpec['kind']; season?: number }) => {
        const spec: ChartSpec = { kind: chart, season };
        sink.charts.push(spec);
        return `Chart shown to the user. Data: ${computeChart(spec).brief}`;
      },
    },
    {
      name: 'seasonSummary',
      description: 'Totals for the active season: collected, goal, who paid, what is still owed, spent, carried over and left in the fund.',
      inputSchema: schema.object({}),
      execute: () => seasonSummary(),
    },
    {
      name: 'findPeople',
      description: 'Search registered people by name. Returns id, yearly fee status, totals and their latest payments with paymentId.',
      inputSchema: schema.object({ name: schema.string({ description: 'First name, last name, or both' }) }),
      execute: ({ name }: { name: string }) => {
        const found = findPeople(name);
        return found.length ? found : `Nobody called "${name}" is registered.`;
      },
    },
    {
      name: 'unpaidPeople',
      description: 'People who still have not paid the yearly fee for the active season.',
      inputSchema: schema.object({}),
      execute: () => unpaidPeople(),
    },
    {
      name: 'recentPayments',
      description: 'The most recent payments, with their paymentId.',
      inputSchema: schema.object({ count: schema.optional(schema.integer({ minimum: 1, maximum: 10 })) }),
      execute: ({ count }: { count?: number }) => recentPayments(count ?? 5),
    },
    {
      name: 'findExpenses',
      description: 'Search expenses by shop, category or note. Empty query = this season. Returns expenseId, amount, date and the total.',
      inputSchema: schema.object({ query: schema.optional(schema.string()) }),
      execute: ({ query }: { query?: string }) => findExpenses(query ?? ''),
    },
    {
      name: 'prepareExpense',
      description: 'Prepare an expense (money the group spent). The user confirms it on a card.',
      inputSchema: schema.object({
        amount: schema.number({ minimum: 0.01, maximum: 100000, description: 'Euros' }),
        category: schema.string({ description: 'One of the expense categories' }),
        vendor: schema.optional(schema.string({ description: 'Who was paid' })),
        date: schema.optional(schema.string({ description: 'YYYY-MM-DD, omit for today' })),
        note: schema.optional(schema.string()),
      }),
      execute: (input: { amount: number; category: string; vendor?: string; date?: string; note?: string }) => {
        const res = planExpense(input);
        if (!res.ok) return res.error;
        sink.drafts.push(res.draft);
        return `Card shown: ${describeDraft(res.draft)}. Tell the user to check it and tap Confirm.`;
      },
    },
    {
      name: 'preparePayment',
      description: 'Prepare a payment for one registered person. The user confirms it on a card.',
      inputSchema: schema.object({
        personId: schema.string({ description: 'id returned by findPeople' }),
        amount: schema.number({ minimum: 0.01, maximum: 100000, description: 'Amount in euros' }),
        type: schema.enum(['yearly', 'extra'], {
          description: 'yearly = the yearly fee, extra = any other payment or donation',
        }),
        note: schema.optional(schema.string()),
      }),
      execute: (input: { personId: string; amount: number; type: 'yearly' | 'extra'; note?: string }) => {
        const res = planPayment(input);
        if (!res.ok) return res.error;
        sink.drafts.push(res.draft);
        return `Card shown: ${describeDraft(res.draft)}. Tell the user to check it and tap Confirm.`;
      },
    },
    {
      name: 'prepareChange',
      description:
        'Prepare a change the user confirms on a card: deletePerson (personId), deletePayment (paymentId), editPayment (paymentId, amount), deleteExpense (expenseId), editExpense (expenseId, amount), startSeason, setSeasonMonth (month 1-12), setFirstSeasonYear (year), setYearlyFee (amount), setGoal (amount), seasonReport (year optional).',
      inputSchema: schema.object({
        action: schema.enum(CHANGE_ACTIONS),
        personId: schema.optional(schema.string({ description: 'id from findPeople' })),
        paymentId: schema.optional(schema.string({ description: 'paymentId from findPeople or recentPayments' })),
        expenseId: schema.optional(schema.string({ description: 'expenseId from findExpenses' })),
        amount: schema.optional(schema.number({ minimum: 0.01, maximum: 1000000, description: 'Euros' })),
        month: schema.optional(schema.integer({ minimum: 1, maximum: 12, description: '1 = January' })),
        year: schema.optional(schema.integer({ minimum: 2000, maximum: 2100 })),
      }),
      execute: (input: ChangeInput) => {
        const res = planChange(input);
        if (!res.ok) return res.error;
        sink.drafts.push(res.draft);
        return `Card shown: ${describeDraft(res.draft)}. Tell the user to check it and confirm.`;
      },
    },
    {
      name: 'prepareNewPerson',
      description: 'Prepare registering a new person. The user confirms it on a card.',
      inputSchema: schema.object({
        firstName: schema.string(),
        fatherName: schema.string(),
        lastName: schema.string(),
      }),
      execute: (input: { firstName: string; fatherName: string; lastName: string }) => {
        const res = planPerson(input);
        if (!res.ok) return res.error;
        sink.drafts.push(res.draft);
        return `Card shown: ${describeDraft(res.draft)}. Tell the user to tap Confirm.`;
      },
    },
  ] as const;
}

export function openSession(sink: DraftSink): Promise<LanguageModelSession> {
  return createSessionAsync({
    instructions: `${INSTRUCTIONS}\n${contextLine()}`,
    tools: buildTools(sink),
  });
}

export function errorCode(e: unknown) {
  return e instanceof LanguageModelError ? e.code : undefined;
}
