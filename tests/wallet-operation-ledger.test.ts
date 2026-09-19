/*
 * HoodStreet Agent
 * Copyright 2026 hempmillionaire
 * Licensed under the Apache License, Version 2.0.
 * SPDX-License-Identifier: Apache-2.0
 */

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SqliteWalletOperationLedger } from "../src/state/wallet-operation-ledger.js";

const record: any = {
  id: "11111111-1111-4111-8111-111111111111", status: "prepared", expiresAt: Date.now() + 60_000, operationAccessHash: "11".repeat(32),
  action: "transfer", standard: "ERC-20", ccff00TokenId: "9751", walletType: "eoa",
  controller: "0x1111111111111111111111111111111111111111", walletAddress: "0x1111111111111111111111111111111111111111",
  from: "0x1111111111111111111111111111111111111111", to: "0x2222222222222222222222222222222222222222", value: "0", calldata: "0x1234", estimatedGas: "50000",
  amountRaw: "1", recipient: "0x3333333333333333333333333333333333333333",
};

describe("wallet operation ledger", () => {
  it("persists isolated operation state and atomically binds one transaction hash", () => {
    const store = new SqliteWalletOperationLedger(join(mkdtempSync(join(tmpdir(), "wallet-operation-")), "state.sqlite"));
    store.create(record);
    expect(store.get(record.id)).toMatchObject(record);
    const hash = `0x${"aa".repeat(32)}`;
    expect(store.transition(record.id, ["prepared"], "submitted", { transactionHash: hash as any }, Date.now())).toBe(true);
    expect(store.transition(record.id, ["prepared"], "submitted", { transactionHash: hash as any }, Date.now())).toBe(false);
    expect(store.get(hash)).toMatchObject({ status: "submitted", transactionHash: hash });
  });

  it("atomically refuses to bind a hash after persisted expiry", () => {
    const store = new SqliteWalletOperationLedger(join(mkdtempSync(join(tmpdir(), "wallet-operation-expiry-")), "state.sqlite"));
    const expired = { ...record, id: "22222222-2222-4222-8222-222222222222", expiresAt: Date.now() - 1 };
    store.create(expired);
    const hash = `0x${"bb".repeat(32)}`;
    expect(store.transition(expired.id, ["prepared"], "submitted", { transactionHash: hash as any }, Date.now())).toBe(false);
    expect(store.get(expired.id)).toMatchObject({ status: "prepared", transactionHash: undefined });
  });
});
