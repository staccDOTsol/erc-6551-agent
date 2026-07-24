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
import { WalletExecutionPipeline } from "../src/execution/pipeline.js";

const wallet = { type: "eoa", chainId: 4663, address: "0x2222222222222222222222222222222222222222", controller: "0x2222222222222222222222222222222222222222", currentOwner: "0x2222222222222222222222222222222222222222", submissionMode: "agent-controlled", simulationTarget: "0x2222222222222222222222222222222222222222" } as const;
const call = { target: "0x3333333333333333333333333333333333333333", value: 1n, calldata: "0x1234", contractRequest: {} } as const;

describe("wallet execution pipeline", () => {
  it("builds, authorizes, simulates, and submits only through the selected wallet driver", async () => {
    const envelope = { wallet, from: wallet.address, to: call.target, value: 1n, calldata: "0x1234", simulationTarget: call.target, contractRequest: {} };
    const simulation = { envelope, request: { safe: true }, estimatedGas: 10n };
    const driver = {
      buildExecutionEnvelope: vi.fn().mockReturnValue(envelope),
      verifyAuthorization: vi.fn().mockResolvedValue(undefined),
      simulate: vi.fn().mockResolvedValue(simulation),
      submit: vi.fn().mockResolvedValue(`0x${"ab".repeat(32)}`),
    };
    const pipeline = new WalletExecutionPipeline({} as never);
    const prepared = pipeline.prepare(driver as never, { capability: "test", wallet, call, intent: {} });
    const simulated = await pipeline.simulate(driver as never, prepared);
    const controller = { address: wallet.address, mode: "agent-controlled", signer: { address: wallet.address } } as never;
    await pipeline.submit(driver as never, {} as never, controller, simulated);
    expect(driver.verifyAuthorization).toHaveBeenCalledWith(wallet, controller);
    expect(driver.submit).toHaveBeenCalledWith({}, controller, simulation);
  });
});
