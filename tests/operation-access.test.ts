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
import { createOperationAccess, verifyOperationAccess } from "../src/security/operation-access.js";

describe("private operation access", () => {
  it("creates a separate high-entropy token and stores only its hash", () => {
    const first = createOperationAccess();
    const second = createOperationAccess();
    expect(first.token).not.toBe(second.token);
    expect(first.token.length).toBeGreaterThanOrEqual(32);
    expect(first.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(first.hash).not.toContain(first.token);
  });

  it("accepts only the matching operation token", () => {
    const access = createOperationAccess();
    expect(() => verifyOperationAccess(access.hash, access.token)).not.toThrow();
    expect(() => verifyOperationAccess(access.hash, "wrong-operation-token")).toThrow(/operation access denied/i);
    expect(() => verifyOperationAccess(access.hash, undefined)).toThrow(/operation access denied/i);
  });
});
