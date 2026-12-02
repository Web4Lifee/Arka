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

import { describeDraft, planPayment, planPerson, type Draft } from './drafts';
import { contextLine, findPeople, recentPayments, seasonSummary, unpaidPeople } from './facts';

export type DeviceModel =
  | { status: 'checking' }
  | { status: 'ready'; name: string; contextTokens: number | null; readsPhotos: boolean }
  | { status: 'downloadable' | 'downloading'; progress: number | null }
  | { status: 'off'; reason: string };

export const modelName = Platform.OS === 'ios' ? 'Apple Intelligence' : 'Gemini Nano';

const REASONS: Record<string, string> = {
  'module-unavailable': 'Ky build nuk e ka modulin expo-ai (p.sh. Expo Go). Duhet një development build.',
  'unsupported-os-version':
    Platform.OS === 'ios' ? 'Duhet iOS 26 ose më i ri.' : 'Ky version i Android-it nuk e mbështet modelin në pajisje.',
  'unsupported-os': 'Ky sistem nuk ka model AI në pajisje.',
  'unsupported-device':
    Platform.OS === 'ios'
      ? 'Ky iPhone nuk e ka Apple Intelligence. Duhet iPhone 15 Pro, seria 16, seria 17 ose Air.'
      : 'Ky telefon nuk e ka Gemini Nano (p.sh. Pixel 9/10 ose Galaxy S25/S26 e kanë).',
  'intelligence-disabled': 'Apple Intelligence është i fikur. Aktivizojeni te Settings → Apple Intelligence & Siri.',
  'model-unavailable': 'Modeli i sistemit ende nuk është gati (mund të jetë duke u shkarkuar). Provoni pak më vonë.',
  'unsupported-language':
    'Gjuha e telefonit nuk mbështetet nga Apple Intelligence. Vendosni p.sh. anglishten si gjuhë të telefonit dhe të Siri-t.',
  'language-support-unknown': 'Nuk dihet nëse modeli e mbështet këtë gjuhë.',
};

export const reasonText = (reason: string) => REASONS[reason] ?? `Modeli në pajisje nuk është në dispozicion (${reason}).`;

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

const INSTRUCTIONS = `You are the assistant inside Arka, an app that collects a yearly yard-maintenance fee and extra payments from a group of people. Money is in euros.
Rules:
- Always use the tools to get numbers and names. Never guess them.
- To add a payment: call findPeople to get the person's id, then call preparePayment. If several people match, ask which one.
- If the person does not exist, offer to register them with prepareNewPerson (it needs first name, father's name and last name).
- preparePayment and prepareNewPerson do not save anything. They show a card that the user confirms. Never say a payment was saved.
- Keep replies short: one to four sentences, plain text, no tables, no markdown.
- For trends, comparisons, rankings, forecasts or "show me" questions, call showChart and then say in one or two sentences what it shows.
- When asked if something is wrong, what to check, or what to do next, call checkIssues and explain the most important points.
- Reply in the language the user wrote in.`;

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
        'Show a chart in the chat. season = totals of a season, monthly = money collected per month, compare = seasons side by side, top = who paid the most, extras = extra payments by reason, pace = progress toward the goal with a forecast, unpaid = who still owes.',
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
      description: 'Totals for the active season: collected, goal, remaining, who paid the yearly fee, what is still owed.',
      inputSchema: schema.object({}),
      execute: () => seasonSummary(),
    },
    {
      name: 'findPeople',
      description: 'Search registered people by name. Returns id, yearly fee status, total paid and unpaid tickets.',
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
      description: 'The most recent payments.',
      inputSchema: schema.object({ count: schema.optional(schema.integer({ minimum: 1, maximum: 10 })) }),
      execute: ({ count }: { count?: number }) => recentPayments(count ?? 5),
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
