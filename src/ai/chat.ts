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
  createdAt: string;
};

type Row = {
  id: string;
  role: ChatMessage['role'];
  text: string;
  engine: Engine | null;
  proposals: string | null;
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

function readChat(): ChatMessage[] {
  return db.getAllSync<Row>('SELECT * FROM chat ORDER BY created_at, rowid').map((r) => ({
    id: r.id,
    role: r.role,
    text: r.text,
    engine: r.engine ?? undefined,
    drafts: parseDrafts(r.proposals),
    createdAt: r.created_at,
  }));
}

export const useChat = liveQuery(readChat);

export function saveMessage(m: Omit<ChatMessage, 'id' | 'createdAt'>): ChatMessage {
  const msg: ChatMessage = {
    ...m,
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    createdAt: new Date().toISOString(),
  };
  db.runSync(
    'INSERT INTO chat (id, role, text, engine, proposals, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    msg.id,
    msg.role,
    msg.text,
    msg.engine ?? null,
    msg.drafts.length ? JSON.stringify(msg.drafts) : null,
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
