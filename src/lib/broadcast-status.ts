/**
 * Shared status badge config for broadcasts + recipients.
 *
 * Previously `statusConfig` was defined inline in both
 * /broadcasts/page.tsx and /broadcasts/[id]/page.tsx with slight
 * drift risk. One source of truth now.
 *
 * Badge shape: bg-*-500/10 + text-*-400 + border-*-500/20. The
 * translucent fills sit fine on both light and dark surfaces; neutral
 * statuses use text-muted-foreground so the label stays legible in
 * light mode (a solid slate-400 would be too faint on white).
 */

import type { BroadcastStatus, RecipientStatus } from "@/types";

export interface StatusDisplay {
  label: string;
  classes: string;
  /**
   * Set true for statuses that should pulse in the UI to convey
   * "live / in-flight" — currently only `sending`.
   */
  pulse?: boolean;
}

export const broadcastStatusConfig: Record<BroadcastStatus, StatusDisplay> = {
  draft: {
    label: "draft",
    classes: "bg-muted-foreground/10 text-muted-foreground border-muted-foreground/20",
  },
  scheduled: {
    label: "scheduled",
    classes: "bg-status-blue-text/10 text-status-blue-text border-status-blue-text/20",
  },
  sending: {
    label: "sending",
    classes: "bg-status-warning/10 text-status-warning border-status-warning/20",
    pulse: true,
  },
  sent: {
    label: "sent",
    classes: "bg-status-good/10 text-status-good border-status-good/20",
  },
  failed: {
    label: "failed",
    classes: "bg-status-critical/10 text-status-critical border-status-critical/20",
  },
};

export const recipientStatusConfig: Record<RecipientStatus, StatusDisplay> = {
  pending: {
    label: "pending",
    classes: "bg-muted-foreground/10 text-muted-foreground border-muted-foreground/20",
  },
  sent: {
    label: "sent",
    classes: "bg-status-blue-text/10 text-status-blue-text border-status-blue-text/20",
  },
  delivered: {
    label: "delivered",
    classes: "bg-status-good/10 text-status-good border-status-good/20",
  },
  read: {
    label: "read",
    classes: "bg-status-good/10 text-status-good border-status-good/20",
  },
  replied: {
    label: "replied",
    classes: "bg-status-purple-text/10 text-status-purple-text border-status-purple-text/20",
  },
  failed: {
    label: "failed",
    classes: "bg-status-critical/10 text-status-critical border-status-critical/20",
  },
};

/**
 * Tolerant lookup — callers often have a generic string status
 * coming from Supabase. Falls back to the "draft" / "pending"
 * entry so the UI never crashes on an unknown value.
 */
export function getBroadcastStatus(status: string): StatusDisplay {
  return (
    broadcastStatusConfig[status as BroadcastStatus] ??
    broadcastStatusConfig.draft
  );
}

export function getRecipientStatus(status: string): StatusDisplay {
  return (
    recipientStatusConfig[status as RecipientStatus] ??
    recipientStatusConfig.pending
  );
}

export const RECIPIENT_STATUSES: readonly RecipientStatus[] = [
  "pending",
  "sent",
  "delivered",
  "read",
  "replied",
  "failed",
];

const RECIPIENT_SUCCESS_LADDER: readonly RecipientStatus[] = [
  "pending",
  "sent",
  "delivered",
  "read",
  "replied",
];

const RECIPIENT_STATUSES_THAT_CAN_FAIL: readonly RecipientStatus[] = [
  "pending",
  "sent",
];

export function isRecipientStatus(value: string): value is RecipientStatus {
  return (RECIPIENT_STATUSES as readonly string[]).includes(value);
}

export function isValidRecipientTransition(
  current: RecipientStatus,
  incoming: RecipientStatus
): boolean {
  if (incoming === "failed") {
    return RECIPIENT_STATUSES_THAT_CAN_FAIL.includes(current);
  }
  if (current === "failed") return false;
  return (
    RECIPIENT_SUCCESS_LADDER.indexOf(incoming) >
    RECIPIENT_SUCCESS_LADDER.indexOf(current)
  );
}

export function allowedPredecessors(next: RecipientStatus): RecipientStatus[] {
  return RECIPIENT_STATUSES.filter((current) =>
    isValidRecipientTransition(current, next)
  );
}
