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
import { simulateEstimateSend } from "../src/services/transaction.js";

const request = { address: "0x1111111111111111111111111111111111111111", abi: [], functionName: "executeCall", args: [] } as never;

describe("simulate-estimate-send gate", () => {
  it("never broadcasts after failed simulation", async () => {
    const publicClient = { simulateContract: vi.fn().mockRejectedValue(new Error("revert")), estimateContractGas: vi.fn() } as never;
    const walletClient = { writeContract: vi.fn() } as never;
    await expect(simulateEstimateSend(publicClient, walletClient, request)).rejects.toThrow("revert");
    expect((walletClient as any).writeContract).not.toHaveBeenCalled();
  });

  it("never broadcasts after failed gas estimation", async () => {
    const publicClient = { simulateContract: vi.fn().mockResolvedValue({ request }), estimateContractGas: vi.fn().mockRejectedValue(new Error("gas")) } as never;
    const walletClient = { writeContract: vi.fn() } as never;
    await expect(simulateEstimateSend(publicClient, walletClient, request)).rejects.toThrow("gas");
    expect((walletClient as any).writeContract).not.toHaveBeenCalled();
  });

  it("broadcasts only the simulated request and returns hash plus gas", async () => {
    const publicClient = { simulateContract: vi.fn().mockResolvedValue({ request }), estimateContractGas: vi.fn().mockResolvedValue(50_000n) } as never;
    const walletClient = { writeContract: vi.fn().mockResolvedValue(`0x${"11".repeat(32)}`) } as never;
    await expect(simulateEstimateSend(publicClient, walletClient, request)).resolves.toMatchObject({ estimatedGas: 50_000n });
    expect((walletClient as any).writeContract).toHaveBeenCalledWith(request);
  });
});
