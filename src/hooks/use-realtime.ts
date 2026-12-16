"use client";

import { useEffect, useRef, useCallback, useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import {
  accountFilter,
  subscribeSharedTable,
} from "@/lib/realtime/shared-channel";
import type { Message, Conversation } from "@/types";

interface RealtimeEvent<T> {
  eventType: "INSERT" | "UPDATE" | "DELETE";
  new: T;
  old: Partial<T>;
}

interface UseRealtimeOptions {
  /** Kept for call-site compatibility; channels are now shared per table. */
  channelName?: string;
  onMessageEvent?: (event: RealtimeEvent<Message>) => void;
  onConversationEvent?: (event: RealtimeEvent<Conversation>) => void;
  enabled?: boolean;
}

export function useRealtime({
  onMessageEvent,
  onConversationEvent,
  enabled = true,
}: UseRealtimeOptions) {
  const { accountId } = useAuth();
  const [connected, setConnected] = useState({ messages: false, conversations: false });
  const unsubsRef = useRef<Array<() => void>>([]);

  // Store latest callbacks in refs to avoid re-subscribing when the
  // parent re-renders with fresh closures. Assigned inside an effect
  // so the mutation doesn't happen during render (React 19's refs
  // rule) — subscribers only read `.current` inside async Realtime
  // callbacks, which always run after the render that updates it.
  const onMessageRef = useRef(onMessageEvent);
  const onConversationRef = useRef(onConversationEvent);
  useEffect(() => {
    onMessageRef.current = onMessageEvent;
    onConversationRef.current = onConversationEvent;
  });

  useEffect(() => {
    if (!enabled) return;

    // `messages` has no account_id column (RLS scopes it through the
    // conversation), so only `conversations` can carry a server filter.
    const unsubMessages = subscribeSharedTable(
      "messages",
      { onStatus: (c) => setConnected((s) => ({ ...s, messages: c })) },
      (payload) => {
        onMessageRef.current?.({
          eventType: payload.eventType as RealtimeEvent<Message>["eventType"],
          new: payload.new as unknown as Message,
          old: payload.old as Partial<Message>,
        });
      },
    );
    const unsubConversations = subscribeSharedTable(
      "conversations",
      {
        filter: accountId ? accountFilter(accountId) : undefined,
        onStatus: (c) => setConnected((s) => ({ ...s, conversations: c })),
      },
      (payload) => {
        onConversationRef.current?.({
          eventType: payload.eventType as RealtimeEvent<Conversation>["eventType"],
          new: payload.new as unknown as Conversation,
          old: payload.old as Partial<Conversation>,
        });
      },
    );
    unsubsRef.current = [unsubMessages, unsubConversations];

    return () => {
      unsubMessages();
      unsubConversations();
      unsubsRef.current = [];
      setConnected({ messages: false, conversations: false });
    };
  }, [enabled, accountId]);

  const unsubscribe = useCallback(() => {
    for (const u of unsubsRef.current) u();
    unsubsRef.current = [];
    setConnected({ messages: false, conversations: false });
  }, []);

  return {
    isConnected: connected.messages && connected.conversations,
    unsubscribe,
  };
}
