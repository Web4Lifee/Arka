import type { LanguageModelSession } from 'expo-ai';
import { useCallback, useEffect, useRef, useState } from 'react';
import { router } from 'expo-router';
import { AppState } from 'react-native';

import { computeChart, type ChartKind } from '@/charts/analyses';
import { confirmExpense, confirmPayments } from '@/guard/guard';
import { attempt, confirm, haptic } from '@/lib/platform';

import { clearChat, saveMessage, updateDraft } from './chat';
import {
  checkDeviceModel,
  downloadDeviceModel,
  errorCode,
  openSession,
  type DeviceModel,
  type DraftSink,
} from './device';
import { applyDraft, type Draft } from './drafts';
import { offlineReply } from './offline';

export type Pending = { text: string; tool?: string };

const FALLBACK_NOTES: Record<string, string> = {
  ERR_UNSUPPORTED_LANGUAGE: 'The on-device model didn’t understand the language of that message, so the local assistant answered.',
  ERR_MODEL_REFUSAL: 'The on-device model declined that request, so the local assistant answered.',
  ERR_RATE_LIMITED: 'The on-device model is busy right now, so the local assistant answered.',
  ERR_APP_BACKGROUND: 'The app went to the background and the model stopped, so the local assistant answered.',
};

export function useAssistant() {
  const [model, setModel] = useState<DeviceModel>({ status: 'checking' });
  const [pending, setPending] = useState<Pending | null>(null);
  const session = useRef<LanguageModelSession | null>(null);
  const sink = useRef<DraftSink>({ drafts: [], charts: [] });
  const controller = useRef<AbortController | null>(null);
  const noted = useRef(new Set<string>());

  const recheck = useCallback(() => {
    checkDeviceModel().then(setModel);
  }, []);

  useEffect(() => {
    recheck();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') recheck();
    });
    return () => {
      sub.remove();
      controller.current?.abort();
      session.current?.dispose();
    };
  }, [recheck]);

  const dropSession = () => {
    session.current?.dispose();
    session.current = null;
  };

  const askDevice = async (text: string) => {
    sink.current.drafts = [];
    sink.current.charts = [];
    session.current ??= await openSession(sink.current);
    const ctrl = new AbortController();
    controller.current = ctrl;
    let answer = '';
    for await (const ev of session.current.generateStream(text, { signal: ctrl.signal, maximumToolCalls: 6 })) {
      if (ev.type === 'text') {
        answer = ev.text;
        setPending({ text: ev.text });
      } else if (ev.type === 'tool-start') {
        setPending((p) => ({ text: p?.text ?? '', tool: ev.toolName }));
      } else if (ev.type === 'tool-end') {
        setPending((p) => ({ text: p?.text ?? '' }));
      } else {
        answer = ev.result.value;
      }
    }
    return { text: answer.trim(), drafts: [...sink.current.drafts], charts: [...sink.current.charts] };
  };

  const send = async (raw: string) => {
    const text = raw.trim();
    if (!text || pending) return;
    saveMessage({ role: 'user', text, drafts: [] });
    setPending({ text: '' });

    let note = '';
    try {
      if (model.status === 'ready') {
        for (let round = 0; round < 2; round++) {
          try {
            const r = await askDevice(text);
            const fallback = r.charts.length ? '' : '…';
            saveMessage({ role: 'assistant', text: r.text || fallback, engine: 'device', drafts: r.drafts, charts: r.charts });
            return;
          } catch (e) {
            const code = errorCode(e);
            dropSession();
            if (code === 'ERR_ABORTED') {
              saveMessage({ role: 'assistant', text: 'Stopped.', engine: 'device', drafts: [] });
              return;
            }
            if (code === 'ERR_CONTEXT_WINDOW_EXCEEDED' && round === 0) continue;
            const key = code ?? 'unknown';
            if (!noted.current.has(key)) {
              noted.current.add(key);
              note = FALLBACK_NOTES[key] ?? `The on-device model failed (${key}), so the local assistant answered.`;
            }
            break;
          }
        }
      }
      const r = offlineReply(text);
      saveMessage({
        role: 'assistant',
        text: note ? `${r.text}\n\n${note}` : r.text,
        engine: 'local',
        drafts: r.drafts,
        charts: r.charts,
      });
    } finally {
      controller.current = null;
      setPending(null);
    }
  };

  const stop = () => controller.current?.abort();

  const quickChart = (kind: ChartKind, label: string) => {
    if (pending) return;
    haptic.tap();
    const data = computeChart({ kind });
    saveMessage({ role: 'user', text: label, drafts: [] });
    saveMessage({ role: 'assistant', text: data.insight ?? '', drafts: [], charts: [{ kind }] });
  };

  const clear = () => {
    stop();
    dropSession();
    clearChat();
  };

  const confirmDraft = async (messageId: string, draft: Draft) => {
    if (draft.kind === 'report') {
      updateDraft(messageId, draft.id, { state: 'saved', savedId: String(draft.season) });
      router.push({ pathname: '/report', params: { season: String(draft.season) } });
      return;
    }
    if (draft.kind === 'payment' && !(await confirmPayments([{ personId: draft.personId, amount: draft.amount }]))) return;
    if (draft.kind === 'expense' && !(await confirmExpense(draft))) return;
    if (draft.kind === 'deletePerson' && draft.tickets > 0) {
      const sure = await confirm({
        title: `Delete ${draft.personName}?`,
        message: `Their ${draft.tickets} receipts are deleted too. This can’t be undone.`,
        confirmText: 'Delete',
        destructive: true,
      });
      if (!sure) return;
    }
    attempt(() => {
      const savedId = applyDraft(draft);
      updateDraft(messageId, draft.id, { state: 'saved', savedId });
      haptic.success();
    });
  };

  const dismissDraft = (messageId: string, draft: Draft) => updateDraft(messageId, draft.id, { state: 'dismissed' });

  const download = () => {
    setModel({ status: 'downloading', progress: null });
    downloadDeviceModel((progress) => setModel({ status: 'downloading', progress }))
      .then(setModel)
      .catch(recheck);
  };

  return { model, pending, send, stop, clear, confirmDraft, dismissDraft, download, quickChart };
}
