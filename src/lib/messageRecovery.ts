/** Keep events received during a fetch, while allowing server-side deletions to reconcile. */
export function reconcileMessages<T extends { id: string; created_at: string }>(
  fetched: T[], current: T[], knownBeforeFetch: Set<string>,
) {
  const rows = new Map(fetched.map(row => [row.id, row]));
  for (const row of current) {
    if (!knownBeforeFetch.has(row.id) && !rows.has(row.id)) rows.set(row.id, row);
  }
  return [...rows.values()].sort((a, b) => a.created_at.localeCompare(b.created_at));
}

/** Reconcile missed events without replacing the page or interrupting the composer. */
export function createMessageRecovery(
  refresh: () => Promise<void>,
  environment = { document, window },
) {
  const { document: doc, window: win } = environment;
  let stopped = false;
  let running = false;
  let queued = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const run = async () => {
    if (stopped) return;
    if (running) { queued = true; return; }
    running = true;
    try { await refresh(); } catch { /* Retry on the next wake/reconnect. */ }
    finally {
      running = false;
      if (queued && !stopped) { queued = false; schedule(); }
    }
  };
  const schedule = () => {
    if (stopped || timer) return;
    timer = setTimeout(() => { timer = undefined; void run(); }, 100);
  };
  const wake = () => { if (doc.visibilityState === 'visible') schedule(); };
  doc.addEventListener('visibilitychange', wake);
  win.addEventListener('focus', wake);
  win.addEventListener('online', schedule);
  // Also recover when a socket silently misses an event without reconnecting.
  const interval = setInterval(wake, 15000);

  return {
    onStatus(status: string) { if (status === 'SUBSCRIBED') schedule(); },
    isStopped: () => stopped,
    stop() {
      stopped = true;
      clearTimeout(timer);
      clearInterval(interval);
      doc.removeEventListener('visibilitychange', wake);
      win.removeEventListener('focus', wake);
      win.removeEventListener('online', schedule);
    },
  };
}