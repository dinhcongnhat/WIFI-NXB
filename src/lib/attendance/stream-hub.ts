import Redis from 'ioredis';
/** One Redis subscriber per process, shared by every attendance SSE stream. */
type Listener = () => void;
const g = globalThis as unknown as { attendanceHub?: { subscriber: Redis | null; listeners: Map<string, Set<Listener>> } };
const hub = g.attendanceHub ??= { subscriber: null, listeners: new Map() };
function subscriber(): Redis {
  if (hub.subscriber) return hub.subscriber;
  const client = new Redis(process.env.REDIS_URL || 'redis://localhost:6379', { lazyConnect: true, maxRetriesPerRequest: 1 });
  client.on('error', () => {});
  client.on('message', (channel: string) => { for (const listener of hub.listeners.get(channel) ?? []) listener(); });
  // A reconnect drops server-side subscriptions; restore the channels still in use.
  client.on('ready', () => { const channels = [...hub.listeners.keys()]; if (channels.length) void client.subscribe(...channels).catch(() => {}); });
  hub.subscriber = client;
  return client;
}
/** Calls `listener` on each publish to `attendance:<sessionId>`; returns the unsubscribe function. */
export function subscribeAttendance(sessionId: string, listener: Listener): () => void {
  const channel = `attendance:${sessionId}`;
  let set = hub.listeners.get(channel);
  if (!set) {
    set = new Set();
    hub.listeners.set(channel, set);
    try { void subscriber().subscribe(channel).catch(() => {}); } catch {}
  }
  set.add(listener);
  return () => {
    const current = hub.listeners.get(channel);
    if (!current?.delete(listener) || current.size) return;
    hub.listeners.delete(channel);
    try { void hub.subscriber?.unsubscribe(channel).catch(() => {}); } catch {}
  };
}
const openStreams = new Map<string, number>();
/** Reserves one of `limit` concurrent streams for an admin; returns the release function, or null when full. */
export function reserveStream(adminId: string, limit: number): (() => void) | null {
  const count = openStreams.get(adminId) ?? 0;
  if (count >= limit) return null;
  openStreams.set(adminId, count + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const left = (openStreams.get(adminId) ?? 1) - 1;
    if (left > 0) openStreams.set(adminId, left); else openStreams.delete(adminId);
  };
}
