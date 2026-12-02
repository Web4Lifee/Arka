import { loadChartInput } from '@/charts/analyses';
import { db } from '@/db/client';
import { changed, liveQuery } from '@/db/live';

import { runChecks, type Issue } from './checks';

function readDismissed(): Set<string> {
  const rows = db.getAllSync<{ key: string }>("SELECT key FROM meta WHERE key LIKE 'dismiss:%'");
  return new Set(rows.map((r) => r.key.slice('dismiss:'.length)));
}

export const useDismissed = liveQuery(readDismissed);

export function dismissIssue(id: string) {
  db.runSync('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', `dismiss:${id}`, new Date().toISOString());
  changed();
}

export function openIssues(): Issue[] {
  const dismissed = readDismissed();
  return runChecks(loadChartInput()).filter((i) => !dismissed.has(i.id));
}
