"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { subscribeSharedTable } from "@/lib/realtime/shared-channel";
import type { Message } from "@/types";
import {
  DEFAULT_NOTIFICATION_LABELS,
  buildNotificationContent,
  conversationHref,
  getNotificationPermission,
  pickContactDisplayName,
  readBrowserNotifyPref,
  shouldNotifyForMessage,
  subscribeBrowserNotifyPref,
  viewedConversationFromLocation,
  type NotificationLabels,
} from "@/lib/notifications/browser-notify";

const serverSnapshot = () => false;

/**
 * The device-scoped "browser notifications" opt-in, kept in sync with
 * localStorage across this tab (settings toggle) and other tabs.
 */
export function useBrowserNotifyPref(): boolean {
  return useSyncExternalStore(
    subscribeBrowserNotifyPref,
    readBrowserNotifyPref,
    serverSnapshot,
  );
}

/**
 * Desktop notifications for new inbound customer messages. Mount ONCE
 * per signed-in dashboard tab (the dashboard shell does this via
 * <BrowserNotificationsListener />) so alerts fire on any page.
 *
 * Listens for realtime INSERTs on `messages` — RLS scopes the stream to
 * the caller's account, same as useTotalUnread / useRealtime. Only
 * live events are considered: there is no initial fetch, so an existing
 * backlog never produces a burst of alerts on page load.
 *
 * Shares the per-table `messages` channel with the inbox and dashboard.
 *
 * Fires only while a dashboard tab is open — there is no service worker
 * or Web Push here, so a closed browser stays quiet.
 */
export function useBrowserNotifications(): void {
  const enabled = useBrowserNotifyPref();
  const router = useRouter();
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const t = useTranslations("Settings.browserNotifications.labels");

  // Translated labels, read inside the async Realtime callback. Kept in
  // a ref (assigned in an effect, not during render) so a locale change
  // doesn't tear down and re-open the channel.
  const labelsRef = useRef<NotificationLabels>(DEFAULT_NOTIFICATION_LABELS);
  useEffect(() => {
    labelsRef.current = {
      fallbackTitle: t("fallbackTitle"),
      image: t("image"),
      audio: t("audio"),
      video: t("video"),
      document: t("document"),
      location: t("location"),
      template: t("template"),
    };
  });

  // Message ids already handled, for replay dedupe. Survives re-renders,
  // pruned by shouldNotifyForMessage.
  const seenRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    if (!enabled) return;
    if (getNotificationPermission() === "unsupported") return;

    const supabase = createClient();
    let cancelled = false;

    const notify = async (msg: Message) => {
      // One small select to put the contact's name in the title. A
      // failure here just means the generic fallback title.
      const { data } = await supabase
        .from("conversations")
        .select("contact:contacts(name, wa_username, phone)")
        .eq("id", msg.conversation_id)
        .maybeSingle();
      if (cancelled) return;

      const contact = (data as {
        contact?: { name?: string | null; wa_username?: string | null; phone?: string | null } | null;
      } | null)?.contact;
      const { title, body } = buildNotificationContent(
        msg,
        pickContactDisplayName(contact),
        labelsRef.current,
      );

      try {
        const notification = new Notification(title, {
          body,
          // One alert per conversation: a second message from the same
          // customer replaces the first instead of stacking.
          tag: msg.conversation_id,
          icon: "/icon",
        });
        notification.onclick = () => {
          window.focus();
          router.push(conversationHref(msg.conversation_id));
          notification.close();
        };
      } catch (err) {
        // Some browsers throw from the constructor (e.g. Android Chrome
        // requires a service worker). Non-fatal.
        console.error("[useBrowserNotifications] failed to show:", err);
      }
    };

    const unsubscribe = subscribeSharedTable("messages", {}, (payload) => {
      if (payload.eventType !== "INSERT") return;
      // Re-check every time: the user can revoke permission in the
      // browser without the preference flipping.
      if (getNotificationPermission() !== "granted") return;
      const msg = payload.new as unknown as Message;
      const shouldNotify = shouldNotifyForMessage(msg, {
        documentVisible: document.visibilityState === "visible",
        viewingConversationId: viewedConversationFromLocation(
          window.location.pathname,
          window.location.search,
        ),
        seen: seenRef.current,
      });
      if (!shouldNotify) return;
      void notify(msg);
    });

    // Hand-offs from the AI agent (and assignments) arrive as rows in
    // `notifications`, addressed to this user. Same opt-in, same click-through.
    const unsubscribeNotifications = userId
      ? subscribeSharedTable(
          "notifications",
          { filter: `user_id=eq.${userId}` },
          (payload) => {
            if (payload.eventType !== "INSERT") return;
            if (getNotificationPermission() !== "granted") return;
            const n = payload.new as {
              id: string;
              type: string;
              title: string;
              body: string | null;
              conversation_id: string | null;
            };
            if (n.type !== "ai_handoff" && n.type !== "conversation_assigned") return;
            if (seenRef.current.has(n.id)) return;
            seenRef.current.set(n.id, Date.now());
            const viewing = viewedConversationFromLocation(
              window.location.pathname,
              window.location.search,
            );
            if (
              document.visibilityState === "visible" &&
              n.conversation_id &&
              viewing === n.conversation_id
            )
              return;
            try {
              const notification = new Notification(n.title, {
                body: n.body ?? undefined,
                tag: `handoff-${n.conversation_id ?? n.id}`,
                icon: "/icon",
              });
              notification.onclick = () => {
                window.focus();
                router.push(
                  n.conversation_id
                    ? conversationHref(n.conversation_id)
                    : "/notifications",
                );
                notification.close();
              };
            } catch (err) {
              console.error("[useBrowserNotifications] failed to show:", err);
            }
          },
        )
      : () => {};

    return () => {
      cancelled = true;
      unsubscribe();
      unsubscribeNotifications();
    };
  }, [enabled, router, userId]);
}
