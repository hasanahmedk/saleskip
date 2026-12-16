"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { notificationsAccountFilter } from "@/lib/notifications/unread-count";
import type { Notification } from "@/types";
import { Bell, CheckCheck, Loader2, Sparkles, UserPlus } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { useLocale, useTranslations } from "next-intl";
import { PagePosture } from "@/components/layout/page-posture";
import { getDateLocale } from "@/i18n/date-locale";
import { notificationText } from "@/lib/notifications/notification-text";

// Icon per notification type; a new type is a one-line add.
const TYPE_ICON: Record<Notification["type"], typeof Bell> = {
  conversation_assigned: UserPlus,
  ai_handoff: Sparkles,
};

export default function NotificationsPage() {
  const t = useTranslations("Notifications");
  const dateLocale = getDateLocale(useLocale());
  const router = useRouter();
  const { accountId } = useAuth();
  const [notifications, setNotifications] = useState<Notification[] | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [actorNames, setActorNames] = useState<Record<string, string>>({});
  const [contactNames, setContactNames] = useState<Record<string, string>>({});
  const [markingAll, setMarkingAll] = useState(false);

  const load = useCallback(async () => {
    if (!accountId) return;
    const supabase = createClient();
    const { data, error: fetchErr } = await supabase
      .from("notifications")
      .select("*")
      .eq("account_id", accountId)
      .order("created_at", { ascending: false })
      .limit(100);
    if (fetchErr) {
      setError(fetchErr.message);
      return;
    }
    const rows = (data ?? []) as Notification[];
    const actorIds = [...new Set(rows.flatMap((row) => row.actor_user_id ? [row.actor_user_id] : []))];
    const contactIds = [...new Set(rows.flatMap((row) => row.contact_id ? [row.contact_id] : []))];
    // The database stores English notification copy. Resolve the structured
    // references so the UI can translate it while preserving people's names.
    const [actors, contacts] = await Promise.all([
      actorIds.length
        ? supabase.from("profiles").select("user_id, full_name").eq("account_id", accountId).in("user_id", actorIds)
        : Promise.resolve({ data: [] }),
      contactIds.length
        ? supabase.from("contacts").select("id, name, phone").eq("account_id", accountId).in("id", contactIds)
        : Promise.resolve({ data: [] }),
    ]);
    setActorNames(Object.fromEntries((actors.data ?? []).map((row) => [row.user_id, row.full_name?.trim() || ""])));
    setContactNames(Object.fromEntries((contacts.data ?? []).map((row) => [row.id, row.name?.trim() || row.phone || ""])));
    setError(null);
    setNotifications(rows);
  }, [accountId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  // Realtime — new assignments appear without a refresh, and a
  // "mark all read" fired from another tab/device stays in sync here.
  useEffect(() => {
    if (!accountId) return;
    const supabase = createClient();
    const channel = supabase
      .channel(`notifications-page:${accountId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "notifications",
          filter: notificationsAccountFilter(accountId),
        },
        (payload) => {
          if (payload.eventType === "INSERT") {
            const row = payload.new as Notification;
            setNotifications((prev) => {
              if (!prev) return [row];
              if (prev.some((n) => n.id === row.id)) return prev;
              return [row, ...prev];
            });
            void load();
          } else if (payload.eventType === "UPDATE") {
            const row = payload.new as Notification;
            setNotifications((prev) =>
              prev?.map((n) => (n.id === row.id ? { ...n, ...row } : n)) ??
              prev,
            );
          } else if (payload.eventType === "DELETE") {
            const oldRow = payload.old as Partial<Notification>;
            setNotifications(
              (prev) => prev?.filter((n) => n.id !== oldRow.id) ?? prev,
            );
          }
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [accountId, load]);

  const markRead = useCallback(
    async (id: string) => {
      // Optimistic — the row is already visually "read" by the time the
      // request lands, so the UI doesn't wait on the round-trip.
      setNotifications(
        (prev) =>
          prev?.map((n) =>
            n.id === id && !n.read_at
              ? { ...n, read_at: new Date().toISOString() }
              : n,
          ) ?? prev,
      );
      const supabase = createClient();
      const { error: updateErr } = await supabase
        .from("notifications")
        .update({ read_at: new Date().toISOString() })
        .eq("id", id)
        .is("read_at", null);
      if (updateErr) {
        toast.error(t("markReadFailed"));
        load();
      }
    },
    [load, t],
  );

  const handleClick = useCallback(
    (n: Notification) => {
      if (!n.read_at) markRead(n.id);
      if (n.conversation_id) {
        router.push(`/inbox?c=${n.conversation_id}`);
      }
    },
    [markRead, router],
  );

  const unreadIds = notifications?.filter((n) => !n.read_at).map((n) => n.id) ?? [];

  const markAllRead = useCallback(async () => {
    if (unreadIds.length === 0 || !accountId) return;
    setMarkingAll(true);
    const now = new Date().toISOString();
    setNotifications(
      (prev) => prev?.map((n) => (n.read_at ? n : { ...n, read_at: now })) ?? prev,
    );
    const supabase = createClient();
    const { error: updateErr } = await supabase
      .from("notifications")
      .update({ read_at: now })
      .eq("account_id", accountId)
      .is("read_at", null);
    setMarkingAll(false);
    if (updateErr) {
      toast.error(t("markAllFailed"));
      load();
    }
  }, [unreadIds.length, accountId, load, t]);

  if (error) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-2">
        <p className="text-body-regular text-status-rose-text">{error}</p>
        <Button variant="outline" onClick={() => window.location.reload()}>
          {t("retry")}
        </Button>
      </div>
    );
  }

  if (notifications === null) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-foreground-icon-secondary" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PagePosture
        tone={unreadIds.length > 0 ? "warning" : notifications.length === 0 ? "none" : "idle"}
        title={
          unreadIds.length > 0
            ? t("posture.unread", { count: unreadIds.length })
            : t("posture.caughtUp")
        }
        detail={t("description")}
        figures={[
          { label: t("posture.unreadLabel"), value: String(unreadIds.length) },
          { label: t("posture.recentLabel"), value: String(notifications.length) },
        ]}
        action={
          unreadIds.length > 0 ? (
            <Button disabled={markingAll} onClick={markAllRead}>
              {markingAll ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCheck className="h-4 w-4" />
              )}
              {t("markAllRead")}
            </Button>
          ) : undefined
        }
      />

      {notifications.length === 0 ? (
        <div className="flex h-48 flex-col items-center justify-center rounded-3xl border border-dashed border-border-button-default bg-background-secondary-default">
          <div className="flex size-12 items-center justify-center rounded-full bg-background-tertiary-default">
            <Bell className="h-6 w-6 text-foreground-icon-secondary" />
          </div>
          <p className="mt-3 text-body-medium text-text-primary">
            {t("emptyTitle")}
          </p>
          <p className="mt-1 text-body-2-regular text-text-secondary">
            {t("emptyDesc")}
          </p>
        </div>
      ) : (
        <ul className="space-y-2">
          {notifications.map((n) => {
            const Icon = TYPE_ICON[n.type] ?? Bell;
            const isUnread = !n.read_at;
            const copy = notificationText(n, {
              actor: n.actor_user_id ? actorNames[n.actor_user_id] : undefined,
              contact: n.contact_id ? contactNames[n.contact_id] : undefined,
            }, t);
            return (
              <li key={n.id}>
                <button
                  type="button"
                  onClick={() => handleClick(n)}
                  className={cn(
                    "flex w-full cursor-pointer items-start gap-3 rounded-3xl border p-4 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-border-focus-ring",
                    isUnread
                      ? "border-border-button-hover bg-background-secondary-default hover:bg-background-primary-hover"
                      : "border-border-button-default bg-background-primary-default hover:bg-background-secondary-default",
                  )}
                >
                  <div
                    className={cn(
                      "flex size-10 shrink-0 items-center justify-center rounded-2lg",
                      isUnread ? "bg-linear-to-b from-blue-500 to-blue-600" : "bg-background-tertiary-default",
                    )}
                    aria-hidden
                  >
                    <Icon
                      className={cn(
                        "h-5 w-5",
                        isUnread ? "text-white" : "text-foreground-icon-secondary",
                      )}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          "truncate text-body-medium",
                          isUnread ? "text-text-primary" : "text-text-secondary",
                        )}
                      >
                        {copy.title}
                      </span>
                      {isUnread && (
                        <span
                          aria-label={t("unread")}
                          className="size-2 shrink-0 rounded-full bg-blue-500"
                        />
                      )}
                    </div>
                    {copy.body && (
                      <p className="mt-0.5 truncate text-body-2-regular text-text-secondary">
                        {copy.body}
                      </p>
                    )}
                    <p className="mt-1 text-caption-1-medium text-text-tertiary">
                      {formatDistanceToNow(new Date(n.created_at), {
                        locale: dateLocale,
                        addSuffix: true,
                      })}
                    </p>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
