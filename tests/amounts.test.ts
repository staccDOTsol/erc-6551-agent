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
import { parseRawAmount } from "../src/security/amounts.js";

describe("parseRawAmount", () => {
  it("accepts a positive digits-only raw-unit string within the configured limit", () => {
    expect(parseRawAmount("1000000000", 2_000_000_000n)).toBe(1_000_000_000n);
  });

  for (const value of ["", "0", "-1", "1.5", "1e9", "+1", " 1", "01"]) {
    it(`rejects ambiguous or invalid raw input ${JSON.stringify(value)}`, () => {
      expect(() => parseRawAmount(value, 2_000_000_000n)).toThrow();
    });
  }

  it("rejects an amount above the configured raw-unit maximum", () => {
    expect(() => parseRawAmount("2000000001", 2_000_000_000n)).toThrow(/maximum/i);
  });
});
