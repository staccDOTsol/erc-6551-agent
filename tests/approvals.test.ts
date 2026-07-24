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

import { describe, expect, it } from "vitest";
import { approvalPlan, verifyTradeBalanceChanges } from "../src/services/approvals.js";

describe("exact approval plan", () => {
  it("approves exactly the required amount from zero", () => expect(approvalPlan(0n, 1000n)).toEqual([1000n]));
  it("does nothing when exact allowance already exists", () => expect(approvalPlan(1000n, 1000n)).toEqual([]));
  it("resets a different nonzero allowance before exact approval", () => expect(approvalPlan(1n, 1000n)).toEqual([0n, 1000n]));
  it("never emits an unlimited approval", () => expect(approvalPlan(1n, 1000n)).not.toContain(2n ** 256n - 1n));
});

describe("post-trade balance verification", () => {
  it("requires exact source decrease and minimum output increase", () => {
    expect(verifyTradeBalanceChanges({ sellBefore: 5000n, sellAfter: 4000n, buyBefore: 10n, buyAfter: 911n, input: 1000n, minimumOutput: 900n, residualAllowance: 0n })).toEqual({ soldRaw: 1000n, boughtRaw: 901n });
  });
  it("rejects a non-exact source decrease", () => expect(() => verifyTradeBalanceChanges({ sellBefore: 5000n, sellAfter: 4001n, buyBefore: 10n, buyAfter: 911n, input: 1000n, minimumOutput: 900n, residualAllowance: 0n })).toThrow(/source/i));
  it("rejects output below minimum", () => expect(() => verifyTradeBalanceChanges({ sellBefore: 5000n, sellAfter: 4000n, buyBefore: 10n, buyAfter: 909n, input: 1000n, minimumOutput: 900n, residualAllowance: 0n })).toThrow(/output/i));
  it("rejects residual allowance", () => expect(() => verifyTradeBalanceChanges({ sellBefore: 5000n, sellAfter: 4000n, buyBefore: 10n, buyAfter: 911n, input: 1000n, minimumOutput: 900n, residualAllowance: 1n })).toThrow(/allowance/i));
});
