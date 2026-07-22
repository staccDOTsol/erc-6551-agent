import { describe, expect, it, vi } from "vitest";
import { formatConfirmedTradePost, postConfirmedTrade } from "../src/services/x.js";

const trade = { tokenId: "4444", transactionHash: `0x${"11".repeat(32)}`, soldRaw: "1000", boughtRaw: "900", soldSymbol: "AAPL", boughtSymbol: "AMZN" };

describe("X integration", () => {
  it("generates server-controlled post text", () => {
    const text = formatConfirmedTradePost(trade);
    expect(text).toContain("StonkBroker #4444");
    expect(text).toContain("1000 raw AAPL");
    expect(text).toContain("900 raw AMZN");
    expect(text).toContain(trade.transactionHash);
  });
  it("posts through X API v2 and returns the post id", async () => {
    const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: { id: "x1" } }) });
    await expect(postConfirmedTrade(trade, "user-token", fetcher as never)).resolves.toBe("x1");
  });
  it("surfaces X failure without altering the trade object", async () => {
    const fetcher = vi.fn().mockResolvedValue({ ok: false, status: 500, text: async () => "nope" });
    await expect(postConfirmedTrade(trade, "user-token", fetcher as never)).rejects.toThrow(/x api/i);
    expect(trade.soldRaw).toBe("1000");
  });
});
