"use client";

import { useState, useEffect, useCallback } from "react";
import { Sparkles, Hand, Undo2, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { useAuth } from "@/hooks/use-auth";
import { fetchAiAccountStatus, fetchAiAgentNames } from "@/lib/ai/account-status-cache";

interface AiThreadBannerProps {
  conversationId: string;
  /** `conversations.ai_autoreply_disabled` — bot paused on this thread. */
  disabled: boolean;
  /** `conversations.ai_handoff_summary` — note the bot left on handoff. */
  handoffSummary?: string | null;
  /** Current assignee; when a human owns the thread the bot won't run,
   *  so the "AI active" banner is suppressed. */
  assignedAgentId?: string | null;
  /** The acting agent — "Take over" assigns the thread to them. */
  currentUserId?: string | null;
  /** The routed agent that last answered here (null = default agent). */
  agentId?: string | null;
  /** How many times the bot has auto-replied on this thread. */
  replyCount?: number;
  /** Called after a successful toggle so the parent can patch its local
   *  conversation state (the realtime UPDATE also arrives, but this keeps
   *  the banner instant). */
  onChange?: (patch: {
    ai_autoreply_disabled: boolean;
    assigned_agent_id?: string | null;
  }) => void;
}

/**
 * Inbox banner that surfaces + controls the AI auto-reply bot per
 * conversation:
 *   - bot active here → "AI is replying automatically" + [Take over]
 *   - bot paused here → the handoff note (if any) + [Resume AI]
 * Renders nothing when the account has no auto-reply configured, or when
 * the bot is active but a human already owns the thread (nothing to do).
 */
export function AiThreadBanner({
  conversationId,
  disabled,
  handoffSummary,
  assignedAgentId,
  currentUserId,
  agentId,
  replyCount = 0,
  onChange,
}: AiThreadBannerProps) {
  const t = useTranslations("Inbox.aiBanner");
  const { accountId } = useAuth();
  const [autoReplyOn, setAutoReplyOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [agentName, setAgentName] = useState<string | null>(null);
  // Optimistic local mirror of the pause flag so the banner flips
  // instantly on click; re-seeds whenever the thread (or its server
  // state via realtime) changes.
  const [paused, setPaused] = useState(disabled);
  useEffect(() => setPaused(disabled), [conversationId, disabled]);

  useEffect(() => {
    if (!accountId) return;
    let alive = true;
    fetchAiAccountStatus(accountId).then((s) => alive && setAutoReplyOn(s.autoReplyOn));
    return () => {
      alive = false;
    };
  }, [accountId]);

  useEffect(() => {
    if (!accountId || !agentId) {
      setAgentName(null);
      return;
    }
    let alive = true;
    fetchAiAgentNames(accountId).then((n) => alive && setAgentName(n[agentId] ?? null));
    return () => {
      alive = false;
    };
  }, [accountId, agentId]);

  const toggle = useCallback(
    async (paused: boolean) => {
      setBusy(true);
      try {
        const res = await fetch(`/api/ai/autoreply/${conversationId}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          // "Take over" also assigns the thread to the acting agent.
          body: JSON.stringify({ paused, assign_to_me: paused }),
        });
        if (!res.ok) {
          const j = await res.json().catch(() => ({}));
          toast.error(j?.error ?? t("updateError"));
          return;
        }
        setPaused(paused);
        onChange?.({
          ai_autoreply_disabled: paused,
          // Take over assigns to the acting agent; resume releases only
          // the caller's own assignment. The realtime UPDATE reconciles
          // the exact value either way.
          ...(paused
            ? currentUserId
              ? { assigned_agent_id: currentUserId }
              : {}
            : { assigned_agent_id: null }),
        });
        toast.success(paused ? t("tookOver") : t("resumed"));
      } catch {
        toast.error(t("networkError"));
      } finally {
        setBusy(false);
      }
    },
    [conversationId, currentUserId, onChange, t],
  );

  // Account has no auto-reply → nothing to show. (Still loading → nothing.)
  if (!autoReplyOn) return null;

  // Paused here (a human took over, or the model handed off).
  if (paused) {
    return (
      <Banner tone="muted" icon={Hand}>
        <div className="min-w-0 flex-1">
          <p className="text-body-2-medium text-foreground">{t("pausedTitle")}</p>
          {handoffSummary && (
            <p
              className="mt-0.5 line-clamp-2 text-body-2-regular text-muted-foreground"
              title={handoffSummary}
            >
              {handoffSummary}
            </p>
          )}
        </div>
        <BannerButton onClick={() => toggle(false)} busy={busy} icon={Undo2}>
          {t("resume")}
        </BannerButton>
      </Banner>
    );
  }

  // Active, but a human already owns it → the bot won't fire; no banner.
  if (assignedAgentId) return null;

  // Active on this thread.
  return (
    <Banner tone="primary" icon={Sparkles}>
      <div className="min-w-0 flex-1">
        <p className="truncate text-body-2-medium text-foreground">
          {agentName ? t("activeNamed", { name: agentName }) : t("activeText")}
        </p>
        {replyCount > 0 && (
          <p className="text-body-2-regular text-muted-foreground">
            {t("repliedCount", { count: replyCount })}
          </p>
        )}
      </div>
      <BannerButton onClick={() => toggle(true)} busy={busy} icon={Hand} primary>
        {t("takeOver")}
      </BannerButton>
    </Banner>
  );
}

function Banner({
  tone,
  icon: Icon,
  children,
}: {
  tone: "primary" | "muted";
  icon: typeof Hand;
  children: React.ReactNode;
}) {
  return (
    <div className="px-3 pt-2 sm:px-4">
      <div
        className={cn(
          "flex items-center gap-3 rounded-2xl border px-3 py-2.5",
          tone === "primary"
            ? "border-primary/20 bg-primary/5"
            : "border-status-warning/25 bg-status-warning/10",
        )}
      >
        <span
          className={cn(
            "flex size-8 shrink-0 items-center justify-center rounded-full",
            tone === "primary"
              ? "bg-primary/10 text-primary"
              : "bg-status-warning/15 text-status-warning",
          )}
          aria-hidden
        >
          <Icon className="size-4" />
        </span>
        {children}
      </div>
    </div>
  );
}

function BannerButton({
  onClick,
  busy,
  icon: Icon,
  primary = false,
  children,
}: {
  onClick: () => void;
  busy: boolean;
  icon: typeof Hand;
  primary?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-body-2-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring disabled:opacity-60",
        primary
          ? "bg-primary text-primary-foreground hover:bg-primary/90"
          : "border border-border bg-card text-foreground hover:bg-muted",
      )}
    >
      {busy ? (
        <Loader2 className="size-3.5 animate-spin" />
      ) : (
        <Icon className="size-3.5" />
      )}
      {children}
    </button>
  );
}
