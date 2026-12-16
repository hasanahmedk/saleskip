import { describe, it, expect, vi, beforeEach } from "vitest";

const channels: Array<{
  name: string;
  fire: (p: unknown) => void;
  status: (s: string) => void;
}> = [];
const removeChannel = vi.fn();

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    channel: (name: string) => {
      const ch = {
        name,
        fire: (_p: unknown) => {},
        status: (_s: string) => {},
        on(_t: string, _o: unknown, cb: (p: unknown) => void) {
          ch.fire = cb;
          return ch;
        },
        subscribe(cb: (s: string) => void) {
          ch.status = cb;
          return ch;
        },
      };
      channels.push(ch);
      return ch;
    },
    removeChannel,
  }),
}));

import { subscribeSharedTable } from "./shared-channel";

describe("subscribeSharedTable", () => {
  beforeEach(() => {
    channels.length = 0;
    removeChannel.mockClear();
  });

  it("shares one channel per table+filter and fans events out", () => {
    const a = vi.fn();
    const b = vi.fn();
    const ua = subscribeSharedTable("t1", { filter: "account_id=eq.1" }, a);
    const ub = subscribeSharedTable("t1", { filter: "account_id=eq.1" }, b);
    expect(channels).toHaveLength(1);
    channels[0].fire({ eventType: "INSERT" });
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
    ua();
    expect(removeChannel).not.toHaveBeenCalled();
    ub();
    expect(removeChannel).toHaveBeenCalledTimes(1);
  });

  it("uses distinct channels for distinct filters and reports status", () => {
    const onStatus = vi.fn();
    const u1 = subscribeSharedTable("t2", { onStatus }, vi.fn());
    const u2 = subscribeSharedTable("t2", { filter: "account_id=eq.9" }, vi.fn());
    expect(channels).toHaveLength(2);
    channels[0].status("SUBSCRIBED");
    expect(onStatus).toHaveBeenCalledWith(true);
    u1();
    u2();
  });
});
