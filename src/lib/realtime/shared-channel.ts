import { createClient } from "@/lib/supabase/client";
import type {
  RealtimeChannel,
  RealtimePostgresChangesPayload,
} from "@supabase/supabase-js";

/**
 * One Supabase Realtime channel per (table, filter), shared by every
 * subscriber in the tab. Previously the sidebar unread counter, desktop
 * notifications, the inbox and the dashboard each opened their own channel
 * on the same tables, so Postgres ran `realtime.list_changes` (and RLS) once
 * per channel per change. Reference counted: the channel is removed when the
 * last subscriber leaves.
 */

type Payload = RealtimePostgresChangesPayload<Record<string, unknown>>;
type Handler = (payload: Payload) => void;
type StatusHandler = (connected: boolean) => void;

interface Entry {
  channel: RealtimeChannel;
  handlers: Set<Handler>;
  statusHandlers: Set<StatusHandler>;
  connected: boolean;
}

const entries = new Map<string, Entry>();

/** postgres_changes filter for tables that carry an account_id column. */
export function accountFilter(accountId: string): string {
  return `account_id=eq.${accountId}`;
}

export function sharedChannelKey(table: string, filter?: string): string {
  return `${table}|${filter ?? ""}`;
}

export function subscribeSharedTable(
  table: string,
  options: { filter?: string; onStatus?: StatusHandler },
  handler: Handler,
): () => void {
  const key = sharedChannelKey(table, options.filter);
  let entry = entries.get(key);

  if (!entry) {
    const supabase = createClient();
    const handlers = new Set<Handler>();
    const statusHandlers = new Set<StatusHandler>();
    const created: Entry = {
      handlers,
      statusHandlers,
      connected: false,
      channel: supabase
        .channel(`shared:${key}`)
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table,
            ...(options.filter ? { filter: options.filter } : {}),
          },
          (payload) => {
            for (const h of Array.from(handlers)) h(payload as Payload);
          },
        )
        .subscribe((status) => {
          created.connected = status === "SUBSCRIBED";
          for (const s of Array.from(statusHandlers)) s(created.connected);
        }),
    };
    entries.set(key, created);
    entry = created;
  }

  entry.handlers.add(handler);
  if (options.onStatus) {
    entry.statusHandlers.add(options.onStatus);
    if (entry.connected) options.onStatus(true);
  }

  const joined = entry;
  return () => {
    joined.handlers.delete(handler);
    if (options.onStatus) joined.statusHandlers.delete(options.onStatus);
    if (joined.handlers.size === 0 && entries.get(key) === joined) {
      entries.delete(key);
      void createClient().removeChannel(joined.channel);
    }
  };
}
