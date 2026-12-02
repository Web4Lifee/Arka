import type { LanguageModelSession } from 'expo-ai';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { computeChart, type ChartKind } from '@/charts/analyses';
import { confirmPayments } from '@/guard/guard';
import { attempt, haptic } from '@/lib/platform';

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
  ERR_UNSUPPORTED_LANGUAGE:
    'Apple Intelligence nuk e kupton ende shqipen, prandaj u përgjigj asistenti lokal. Për modelin në pajisje shkruani në anglisht.',
  ERR_MODEL_REFUSAL: 'Modeli në pajisje e refuzoi kërkesën, prandaj u përgjigj asistenti lokal.',
  ERR_RATE_LIMITED: 'Modeli në pajisje është i zënë për momentin, prandaj u përgjigj asistenti lokal.',
  ERR_APP_BACKGROUND: 'Aplikacioni doli në sfond dhe modeli u ndal, prandaj u përgjigj asistenti lokal.',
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
              saveMessage({ role: 'assistant', text: 'U ndal.', engine: 'device', drafts: [] });
              return;
            }
            if (code === 'ERR_CONTEXT_WINDOW_EXCEEDED' && round === 0) continue;
            const key = code ?? 'unknown';
            if (!noted.current.has(key)) {
              noted.current.add(key);
              note = FALLBACK_NOTES[key] ?? `Modeli në pajisje dështoi (${key}), prandaj u përgjigj asistenti lokal.`;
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
    if (draft.kind === 'payment' && !(await confirmPayments([{ personId: draft.personId, amount: draft.amount }]))) return;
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
