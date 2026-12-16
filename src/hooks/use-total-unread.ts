"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { accountFilter, subscribeSharedTable } from "@/lib/realtime/shared-channel";
import { fetchAllPages } from "@/lib/supabase/paged-query";
import { applyUnreadChange, type UnreadChange } from "@/lib/inbox/unread-set";

/**
 * Count of conversations with at least one unread inbound message for
 * the current user. Used by the sidebar to surface a green dot on the
 * Inbox nav entry when the user is elsewhere in the app.
 *
 * Rides the shared per-table `conversations` channel (filtered to the
 * account) that the inbox and dashboard also use, instead of opening its
 * own. Note: postgres_changes cannot filter DELETE events, so a deleted
 * conversation is only dropped from the count on the next load.
 */
export function useTotalUnread(): number {
  const { accountId } = useAuth();
  const [total, setTotal] = useState(0);

  const unreadIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;

    // Initial load. RLS scopes this to the signed-in user automatically —
    // no explicit user_id filter needed here.
    (async () => {
      let rows: { id: string }[];
      try {
        rows = await fetchAllPages<{ id: string }>((from, to) =>
          supabase
            .from("conversations")
            .select("id")
            .gt("unread_count", 0)
            .order("id")
            .range(from, to),
        );
      } catch {
        return;
      }
      if (cancelled) return;
      const unreadIds = unreadIdsRef.current;
      for (const row of rows) unreadIds.add(row.id);
      setTotal(unreadIds.size);
    })();

    const unsubscribe = subscribeSharedTable(
      "conversations",
      { filter: accountId ? accountFilter(accountId) : undefined },
      (payload) => {
        const unreadIds = unreadIdsRef.current;
        applyUnreadChange(unreadIds, payload as unknown as UnreadChange);
        setTotal(unreadIds.size);
      },
    );

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [accountId]);

  return total;
}
