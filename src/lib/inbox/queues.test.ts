import { describe, expect, it } from "vitest";

import type { Conversation } from "@/types";
import { applyQueue, isAiHandling, isHandedOff, queueCounts } from "./queues";

const conv = (over: Partial<Conversation>): Conversation =>
  ({
    id: "c",
    user_id: "u",
    contact_id: "k",
    status: "open",
    unread_count: 0,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...over,
  }) as Conversation;

const waiting = { last_inbound_at: "2026-01-02T10:00:00Z" };

describe("queues", () => {
  it("puts a waiting customer with no AI in Needs you", () => {
    const c = conv({ id: "a", ...waiting });
    expect(applyQueue([c], "needs_you", "me")).toHaveLength(1);
    expect(applyQueue([c], "ai", "me")).toHaveLength(0);
  });

  it("keeps threads the AI is answering out of Needs you", () => {
    const c = conv({ id: "a", ...waiting, ai_reply_count: 2 });
    expect(isAiHandling(c)).toBe(true);
    expect(applyQueue([c], "needs_you", "me")).toHaveLength(0);
    expect(applyQueue([c], "ai", "me")).toHaveLength(1);
  });

  it("sends a handoff to Needs you until a human is assigned", () => {
    const handed = conv({ id: "a", ai_autoreply_disabled: true, ai_reply_count: 1 });
    expect(isHandedOff(handed)).toBe(true);
    expect(applyQueue([handed], "needs_you", "me")).toHaveLength(1);
    const owned = { ...handed, assigned_agent_id: "me" };
    expect(applyQueue([owned], "needs_you", "me")).toHaveLength(0);
    expect(applyQueue([owned], "mine", "me")).toHaveLength(1);
  });

  it("never shows a human-owned thread as AI-handled", () => {
    const c = conv({ ai_reply_count: 3, assigned_agent_id: "someone" });
    expect(isAiHandling(c)).toBe(false);
  });

  it("excludes closed threads and other people's from Mine", () => {
    const closed = conv({ assigned_agent_id: "me", status: "closed" });
    const theirs = conv({ assigned_agent_id: "you" });
    expect(applyQueue([closed, theirs], "mine", "me")).toHaveLength(0);
    expect(applyQueue([closed], "mine", null)).toHaveLength(0);
  });

  it("orders Needs you by longest wait", () => {
    const newer = conv({ id: "new", last_inbound_at: "2026-01-02T12:00:00Z" });
    const older = conv({ id: "old", last_inbound_at: "2026-01-02T08:00:00Z" });
    expect(applyQueue([newer, older], "needs_you", "me").map((c) => c.id)).toEqual([
      "old",
      "new",
    ]);
  });

  it("counts every queue", () => {
    const list = [
      conv({ id: "1", ...waiting }),
      conv({ id: "2", ...waiting, ai_reply_count: 1 }),
      conv({ id: "3", assigned_agent_id: "me" }),
    ];
    expect(queueCounts(list, "me")).toEqual({ needs_you: 1, ai: 1, mine: 1, all: 3 });
  });
});
