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
import { resolveBrokerWallet } from "../src/adapters/stonkbrokers/broker.js";
import { STONKBROKERS_DEPLOYMENT } from "../src/adapters/stonkbrokers/deployment.js";
import { minimalProxyRuntime } from "../src/core/erc6551.js";

const owner = "0xb668382cF44038a3E8140E789060F6A809787CDa";
const tba = "0x40Cf93Fc818e0Fc122F949fE71a629E77525FC6B";

function client(overrides: Record<string, unknown> = {}) {
  const values: Record<string, unknown> = {
    ownerOf: owner,
    tokenWallet: tba,
    predictWallet: tba,
    account: tba,
    chainId: 4663n,
    tokenContract: STONKBROKERS_DEPLOYMENT.nft,
    tokenId: 4444n,
    owner,
    ...overrides,
  };
  return {
    getChainId: vi.fn().mockResolvedValue(4663),
    getCode: vi.fn().mockResolvedValue(minimalProxyRuntime(STONKBROKERS_DEPLOYMENT.accountImplementation)),
    readContract: vi.fn().mockImplementation(({ functionName }: { functionName: string }) => Promise.resolve(values[functionName])),
  } as never;
}

describe("canonical broker wallet resolution", () => {
  it("requires stored, predicted, registry, and independently derived accounts to match", async () => {
    const result = await resolveBrokerWallet(client(), 4444n);
    expect(result.canonicalTba).toBe(tba);
    expect(result.owner).toBe(owner);
    expect(result.deployed).toBe(true);
  });

  it("rejects a wrong stored TBA", async () => {
    await expect(resolveBrokerWallet(client({ tokenWallet: "0x1111111111111111111111111111111111111111" }), 4444n)).rejects.toThrow(/canonical/i);
  });

  it("rejects mismatched initialized account identity", async () => {
    await expect(resolveBrokerWallet(client({ tokenId: 4443n }), 4444n)).rejects.toThrow(/identity/i);
  });

  it("rejects truncated or wrong-implementation proxy runtime", async () => {
    const wrong = client() as any;
    wrong.getCode.mockResolvedValue("0x363d3d373d3d3d363d73");
    await expect(resolveBrokerWallet(wrong, 4444n)).rejects.toThrow(/runtime/i);
  });

  it("rejects a chain mismatch", async () => {
    const wrong = client() as any;
    wrong.getChainId.mockResolvedValue(1);
    await expect(resolveBrokerWallet(wrong, 4444n)).rejects.toThrow(/chain/i);
  });
});
