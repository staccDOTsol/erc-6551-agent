/*
 * HoodStreet Agent
 * Copyright 2026 hempmillionaire
 *
 * Built by hempmillionaire for HoodStreet
 * https://hoodstreet.capital
 *
 * Official HoodStreet MCP:
 * https://agent.hoodstreet.capital/mcp
 *
 * Licensed under the Apache License, Version 2.0.
 * SPDX-License-Identifier: Apache-2.0
 */

import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SqliteOperationLedger } from "../src/state/operation-ledger.js";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function ledger() {
  const dir = mkdtempSync(join(tmpdir(), "hoodstreet-operation-"));
  dirs.push(dir);
  return new SqliteOperationLedger(join(dir, "state.sqlite"));
}

const record = {
  id: "11111111-1111-4111-8111-111111111111",
  status: "prepared",
  expiresAt: Date.now() + 60_000,
  parentWallet: "0x2222222222222222222222222222222222222222",
  submissionMode: "external-signature",
  quantity: "1",
  pricePerToken: "3000000000000000",
  totalValue: "3000000000000000",
  calldata: "0x12345678",
  operationAccessHash: "11".repeat(32),
} as const;

describe("operation ledger", () => {
  it("persists, atomically claims, updates, and resolves by transaction hash", () => {
    const store = ledger();
    store.create(record);
    expect(store.get(record.id)).toMatchObject(record);
    expect(store.transition(record.id, ["prepared"], "simulated")).toBe(true);
    expect(store.claim(record.id)).toBe(true);
    expect(store.claim(record.id)).toBe(false);
    expect(store.transition(record.id, ["prepared", "simulated"], "simulated")).toBe(false);
    const hash = `0x${"ab".repeat(32)}` as const;
    store.update(record.id, { status: "submitted", transactionHash: hash });
    expect(store.get(hash)).toMatchObject({ id: record.id, status: "submitted", transactionHash: hash });
  });

  it("recovers a signed transaction and deterministic hash after reopening the ledger", () => {
    const dir = mkdtempSync(join(tmpdir(), "hoodstreet-operation-recovery-"));
    dirs.push(dir);
    const path = join(dir, "state.sqlite");
    const first = new SqliteOperationLedger(path);
    first.create({ ...record, submissionMode: "agent-controlled" });
    expect(first.transition(record.id, ["prepared"], "signed", {
      nonce: "7",
      serializedTransaction: "0x1234",
      transactionHash: `0x${"ab".repeat(32)}`,
    })).toBe(true);
    const reopened = new SqliteOperationLedger(path);
    expect(reopened.get(record.id)).toMatchObject({
      status: "signed",
      nonce: "7",
      serializedTransaction: "0x1234",
      transactionHash: `0x${"ab".repeat(32)}`,
    });
  });
});
