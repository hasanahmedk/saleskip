import type { Conversation } from "@/types";
import { isAwaitingReply } from "./inbox-filters";

/**
 * Helpdesk queues, ordered by what needs a person first:
 *  - needs_you: a customer is waiting and no AI is on it, or the AI
 *    handed the thread off and nobody has picked it up
 *  - ai:        the AI agent is handling it, nothing for you to do
 *  - mine:      assigned to me and not closed
 *  - all:       everything
 */
export const INBOX_QUEUES = ["needs_you", "ai", "mine", "all"] as const;
export type InboxQueue = (typeof INBOX_QUEUES)[number];

/** The AI paused itself (handoff) or was paused, and no human owns it yet. */
export function isHandedOff(c: Conversation): boolean {
  return (
    c.status !== "closed" &&
    c.ai_autoreply_disabled === true &&
    !c.assigned_agent_id
  );
}

/** The AI has been answering here and is still allowed to. */
export function isAiHandling(c: Conversation): boolean {
  return (
    c.status !== "closed" &&
    (c.ai_reply_count ?? 0) > 0 &&
    c.ai_autoreply_disabled !== true &&
    !c.assigned_agent_id
  );
}

export function needsHuman(c: Conversation): boolean {
  return isHandedOff(c) || (isAwaitingReply(c) && !isAiHandling(c));
}

export function inQueue(
  c: Conversation,
  queue: InboxQueue,
  userId: string | null | undefined,
): boolean {
  switch (queue) {
    case "needs_you":
      return needsHuman(c);
    case "ai":
      return isAiHandling(c);
    case "mine":
      return !!userId && c.assigned_agent_id === userId && c.status !== "closed";
    case "all":
      return true;
  }
}

export function applyQueue(
  conversations: Conversation[],
  queue: InboxQueue,
  userId: string | null | undefined,
): Conversation[] {
  if (queue === "all") return conversations;
  const rows = conversations.filter((c) => inQueue(c, queue, userId));
  if (queue === "needs_you") {
    // Longest wait first; handed-off threads (no inbound timestamp
    // ordering needed) keep their recency order after the waiting ones.
    return rows.sort((a, b) =>
      (a.last_inbound_at ?? "9999").localeCompare(b.last_inbound_at ?? "9999"),
    );
  }
  return rows;
}

export function queueCounts(
  conversations: Conversation[],
  userId: string | null | undefined,
): Record<InboxQueue, number> {
  const counts: Record<InboxQueue, number> = {
    needs_you: 0,
    ai: 0,
    mine: 0,
    all: conversations.length,
  };
  for (const c of conversations) {
    if (inQueue(c, "needs_you", userId)) counts.needs_you++;
    if (inQueue(c, "ai", userId)) counts.ai++;
    if (inQueue(c, "mine", userId)) counts.mine++;
  }
  return counts;
}
