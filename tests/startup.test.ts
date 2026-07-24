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
import { keccak256 } from "viem";
import { verifyStonkBrokersDeployment } from "../src/adapters/stonkbrokers/startup.js";
import { STONKBROKERS_DEPLOYMENT as D } from "../src/adapters/stonkbrokers/deployment.js";

const stocks = ["0xaF3D76f1834A1d425780943C99Ea8A608f8a93f9", "0x12f190a9f9d7d37a250758b26824b97ce941bf54", "0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC"];
const fakeCode = "0x6000" as const;
const fakeHash = keccak256(fakeCode);
Object.keys(D.runtimeHashes).forEach((key) => { (D.runtimeHashes as Record<string, string>)[key] = fakeHash; });
function client(overrides: Record<string, unknown> = {}) {
  const values: Record<string, unknown> = { registry: D.registry, accountImplementation: D.accountImplementation, ACCOUNT_SALT: D.accountSalt, stockTokenCount: 3n, facetAddress: D.approvedOuterFacet, ...overrides };
  return { getChainId: vi.fn().mockResolvedValue(4663), getCode: vi.fn().mockResolvedValue(fakeCode), readContract: vi.fn().mockImplementation(({ functionName, args }: any) => Promise.resolve(functionName === "stockTokenAt" ? stocks[Number(args[0])] : values[functionName])) } as never;
}

describe("fail-closed deployment startup verification", () => {
  it("accepts the exact pinned deployment and stock inventory", async () => {
    const result = await verifyStonkBrokersDeployment(client());
    expect(result.stocks.map((s) => s.symbol)).toEqual(["AAPL", "AMZN", "NVDA"]);
  });
  it("rejects registry drift", async () => {
    await expect(verifyStonkBrokersDeployment(client({ registry: "0x1111111111111111111111111111111111111111" }))).rejects.toThrow(/registry/i);
  });
  it("rejects reviewed runtime hash drift", async () => {
    const wrong = client() as any;
    wrong.getCode.mockResolvedValue("0x6001");
    await expect(verifyStonkBrokersDeployment(wrong)).rejects.toThrow(/runtime hash/i);
  });
  it("rejects stock inventory drift", async () => {
    const wrong = client();
    (wrong as any).readContract.mockImplementation(({ functionName, args }: any) => Promise.resolve(functionName === "stockTokenAt" ? (Number(args[0]) === 0 ? "0x1111111111111111111111111111111111111111" : stocks[Number(args[0])]) : ({ registry: D.registry, accountImplementation: D.accountImplementation, ACCOUNT_SALT: D.accountSalt, stockTokenCount: 3n } as any)[functionName]));
    await expect(verifyStonkBrokersDeployment(wrong)).rejects.toThrow(/stock/i);
  });
});
