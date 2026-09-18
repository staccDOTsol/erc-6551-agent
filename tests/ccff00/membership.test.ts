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

import { describe, expect, it, vi } from "vitest";
import { assertParentOwnsAnySquare } from "../../src/adapters/ccff00/membership.js";
import { CCFF00_DEPLOYMENT as D } from "../../src/adapters/ccff00/deployment.js";

const PARENT = "0x1111111111111111111111111111111111111111" as const;

describe("CCFF00 parent membership", () => {
  it("qualifies a parent from its current owner-wide Square balance", async () => {
    const client = { readContract: vi.fn().mockResolvedValue(2n) };
    await expect(assertParentOwnsAnySquare(client as never, PARENT)).resolves.toBe(2n);
    expect(client.readContract).toHaveBeenCalledWith({
      address: D.nft,
      abi: expect.any(Array),
      functionName: "balanceOf",
      args: [PARENT],
    });
  });

  it("denies a parent that no longer owns any Square", async () => {
    const client = { readContract: vi.fn().mockResolvedValue(0n) };
    await expect(assertParentOwnsAnySquare(client as never, PARENT)).rejects.toThrow(/at least one CCFF00 Square/i);
  });

  it("does not depend on ownership of the Square originally used for discovery", async () => {
    const client = { readContract: vi.fn().mockResolvedValue(1n) };
    await expect(assertParentOwnsAnySquare(client as never, PARENT)).resolves.toBe(1n);
    expect(client.readContract).toHaveBeenCalledTimes(1);
  });
});
