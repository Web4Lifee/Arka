import { useSyncExternalStore } from 'react';

let version = 0;
const listeners = new Set<() => void>();

export function changed() {
  version += 1;
  listeners.forEach((fn) => fn());
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

// Each hook keeps the last result and only re-reads SQLite after a write.
export function liveQuery<T>(read: () => T): () => T {
  let seen = -1;
  let value: T;
  const snapshot = () => {
    if (seen !== version) {
      value = read();
      seen = version;
    }
    return value;
  };
  return () => useSyncExternalStore(subscribe, snapshot, snapshot);
}
