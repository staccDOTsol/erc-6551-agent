import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SqliteTradeLedger } from "../src/state/trade-ledger.js";

function ledger() { return new SqliteTradeLedger(join(mkdtempSync(join(tmpdir(), "erc6551-ledger-")), "state.sqlite")); }

describe("persistent trade ledger", () => {
  it("rejects reusing an expired quote", () => {
    const db = ledger();
    db.saveQuote({ id: "q1", tokenId: "4444", payload: { sellAmountRaw: "1000" }, expiresAt: 100 });
    expect(() => db.getFreshQuote("q1", 101)).toThrow(/expired/i);
  });

  it("permits exactly one execution claim", () => {
    const db = ledger();
    db.createTrade({ id: "t1", quoteId: "q1", tokenId: "4444" });
    expect(db.claimExecution("t1")).toBe(true);
    expect(db.claimExecution("t1")).toBe(false);
  });

  it("persists a submitted hash and prevents rebroadcast", () => {
    const db = ledger();
    db.createTrade({ id: "t1", quoteId: "q1", tokenId: "4444" });
    db.claimExecution("t1");
    db.markSubmitted("t1", `0x${"11".repeat(32)}`);
    const trade = db.getTrade("t1");
    expect(trade.status).toBe("submitted");
    expect(db.claimExecution("t1")).toBe(false);
  });

  it("looks up a submitted trade by hash and records a post-receipt verification failure", () => {
    const db = ledger();
    db.createTrade({ id: "t2", quoteId: "q2", tokenId: "4444" });
    db.claimExecution("t2");
    const hash = `0x${"33".repeat(32)}`;
    db.markSubmitted("t2", hash);
    db.markConfirmed("t2");
    expect(db.getTrade(hash).status).toBe("confirmed");
    db.markVerificationFailed("t2", "balance mismatch");
    expect(db.getTrade("t2").status).toBe("verification_failed");
  });

  it("permits exactly one X-post claim for a verified trade", () => {
    const db = ledger();
    db.createTrade({ id: "t1", quoteId: "q1", tokenId: "4444" });
    db.claimExecution("t1");
    db.markBalanceVerified("t1", { transactionHash: `0x${"22".repeat(32)}`, soldRaw: "1000", boughtRaw: "900", soldSymbol: "AAPL", boughtSymbol: "AMZN" });
    expect(db.claimXPost("t1")).toBe(true);
    expect(db.claimXPost("t1")).toBe(false);
  });
});
