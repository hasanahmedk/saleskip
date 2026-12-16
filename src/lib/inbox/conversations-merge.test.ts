import { describe, it, expect } from "vitest";
import { mergeConversationPage } from "./conversations";
import type { Conversation } from "@/types";

const c = (id: string, at: string | undefined, unread = 0) =>
  ({ id, last_message_at: at, unread_count: unread }) as Conversation;

describe("mergeConversationPage", () => {
  it("fetched rows win, older local rows are kept, order is last_message_at desc", () => {
    const existing = [c("a", "2024-01-03", 5), c("old", "2024-01-01")];
    const fetched = [c("b", "2024-01-04"), c("a", "2024-01-03", 0)];
    const out = mergeConversationPage(existing, fetched);
    expect(out.map((x) => x.id)).toEqual(["b", "a", "old"]);
    expect(out.find((x) => x.id === "a")!.unread_count).toBe(0);
  });
  it("puts null last_message_at first like Postgres DESC", () => {
    const out = mergeConversationPage([c("x", "2024-01-01")], [c("n", undefined)]);
    expect(out[0].id).toBe("n");
  });
});
