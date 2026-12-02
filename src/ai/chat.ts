import { CHART_KINDS, type ChartSpec } from '@/charts/analyses';
import { db } from '@/db/client';
import { changed, liveQuery } from '@/db/live';

import type { Draft } from './drafts';

export type Engine = 'device' | 'local';

export type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  engine?: Engine;
  drafts: Draft[];
  charts: ChartSpec[];
  createdAt: string;
};

type Row = {
  id: string;
  role: ChatMessage['role'];
  text: string;
  engine: Engine | null;
  proposals: string | null;
  charts: string | null;
  created_at: string;
};

function parseDrafts(json: string | null): Draft[] {
  if (!json) return [];
  try {
    const value = JSON.parse(json);
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function parseCharts(json: string | null): ChartSpec[] {
  if (!json) return [];
  try {
    const value = JSON.parse(json);
    return Array.isArray(value) ? value.filter((c) => CHART_KINDS.includes(c?.kind)) : [];
  } catch {
    return [];
  }
}

function readChat(): ChatMessage[] {
  return db.getAllSync<Row>('SELECT * FROM chat ORDER BY created_at, rowid').map((r) => ({
    id: r.id,
    role: r.role,
    text: r.text,
    engine: r.engine ?? undefined,
    drafts: parseDrafts(r.proposals),
    charts: parseCharts(r.charts),
    createdAt: r.created_at,
  }));
}

export const useChat = liveQuery(readChat);

export function saveMessage(m: Omit<ChatMessage, 'id' | 'createdAt' | 'charts'> & { charts?: ChartSpec[] }): ChatMessage {
  const msg: ChatMessage = {
    ...m,
    charts: m.charts ?? [],
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    createdAt: new Date().toISOString(),
  };
  db.runSync(
    'INSERT INTO chat (id, role, text, engine, proposals, charts, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    msg.id,
    msg.role,
    msg.text,
    msg.engine ?? null,
    msg.drafts.length ? JSON.stringify(msg.drafts) : null,
    msg.charts.length ? JSON.stringify(msg.charts) : null,
    msg.createdAt,
  );
  changed();
  return msg;
}

export function updateDraft(messageId: string, draftId: string, patch: Partial<Draft>) {
  const row = db.getFirstSync<{ proposals: string | null }>('SELECT proposals FROM chat WHERE id = ?', messageId);
  const drafts = parseDrafts(row?.proposals ?? null).map((d) => (d.id === draftId ? ({ ...d, ...patch } as Draft) : d));
  db.runSync('UPDATE chat SET proposals = ? WHERE id = ?', JSON.stringify(drafts), messageId);
  changed();
}

export function clearChat() {
  db.runSync('DELETE FROM chat');
  changed();
}
