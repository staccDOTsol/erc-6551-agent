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

import { encodeFunctionData, type Address, type Hex } from "viem";
import { describe, expect, it } from "vitest";
import { assertSafeQuoteRefresh, validateLifiQuote, type LifiQuote } from "../src/adapters/stonkbrokers/swap-policy.js";
import { feeForwarderAbi, flyDexAggregatorAbi, lifiSwapAbi } from "../src/adapters/stonkbrokers/abis.js";
import { STONKBROKERS_DEPLOYMENT as D } from "../src/adapters/stonkbrokers/deployment.js";

const tba = "0x40Cf93Fc818e0Fc122F949fE71a629E77525FC6B" as Address;
const sell = "0xaF3D76f1834A1d425780943C99Ea8A608f8a93f9" as Address;
const buy = "0x12f190a9f9d7d37a250758b26824b97ce941bf54" as Address;
const fee = D.approvedNestedRoutes[0].target;
const dex = D.approvedNestedRoutes[1].target;
const request = { tba, sellToken: sell, buyToken: buy, sellAmountRaw: 1000n, maxSlippageBps: 100, quotedAt: 1_000 };
const policy = {
  allowedNestedTargets: new Set([fee.toLowerCase(), dex.toLowerCase()]),
  allowedNestedSelectors: new Set(D.approvedNestedRoutes.map((route) => route.selector.toLowerCase())),
};

function put(buffer: Buffer, offset: number, bytes: Hex): void { Buffer.from(bytes.slice(2), "hex").copy(buffer, offset); }
function putUint(buffer: Buffer, offset: number, length: number, value: bigint): void {
  const hex = value.toString(16).padStart(length * 2, "0");
  Buffer.from(hex, "hex").copy(buffer, offset);
}

function flyCallData(options: { recipient?: Address; fromAmount?: bigint; minimum?: bigint; expected?: bigint; transferFromRouter?: number; feeCount?: number } = {}): Hex {
  const payload = Buffer.alloc(300);
  put(payload, 0, "0x04020100");
  put(payload, 4, options.recipient ?? D.lifiDiamond);
  put(payload, 24, sell);
  put(payload, 44, buy);
  putUint(payload, 64, 32, options.fromAmount ?? 997n);
  payload[96] = 224; payload.writeUInt16BE(276, 97);
  payload[99] = 224; payload.writeUInt16BE(281, 100);
  payload[102] = 224; payload.writeUInt16BE(286, 103);
  payload[137] = 240; payload.writeUInt16BE(291, 138);
  payload[140] = options.transferFromRouter ?? 0;
  payload[206] = options.feeCount ?? 0;
  putUint(payload, 208, 4, 301n);
  putUint(payload, 213, 4, options.minimum ?? 941n);
  putUint(payload, 218, 4, options.expected ?? 950n);
  putUint(payload, 223, 2, 10_000n);
  return encodeFunctionData({ abi: flyDexAggregatorAbi, functionName: "swapWithBackendSignature", args: [`0x${payload.toString("hex")}`] });
}

function outerData(flyData = flyCallData()): Hex {
  const feeData = encodeFunctionData({
    abi: feeForwarderAbi,
    functionName: "forwardERC20Fees",
    args: [sell, [{ recipient: D.approvedFeeRecipient, amount: 3n }]],
  });
  return encodeFunctionData({
    abi: lifiSwapAbi,
    functionName: "swapTokensMultipleV3ERC20ToERC20",
    args: [`0x${"22".repeat(32)}`, "lifi", "", tba, 941n, [
      { callTo: fee, approveTo: fee, sendingAssetId: sell, receivingAssetId: sell, fromAmount: 1000n, callData: feeData, requiresDeposit: true },
      { callTo: dex, approveTo: dex, sendingAssetId: sell, receivingAssetId: buy, fromAmount: 997n, callData: flyData, requiresDeposit: false },
    ]],
  });
}

function quote(overrides: Partial<LifiQuote> = {}): LifiQuote {
  return {
    tool: "fly",
    action: { fromChainId: 4663, toChainId: 4663, fromToken: { address: sell, chainId: 4663 }, toToken: { address: buy, chainId: 4663 }, fromAmount: "1000", fromAddress: tba, toAddress: tba },
    estimate: { approvalAddress: D.lifiDiamond, fromAmount: "1000", toAmount: "950", toAmountMin: "941" },
    transactionRequest: { from: tba, to: D.lifiDiamond, data: outerData(), value: "0x0" },
    ...overrides,
  };
}

describe("LI.FI/Fly quote validation", () => {
  it("fully decodes and accepts the reviewed fee-forwarder and Fly packed route", () => {
    const result = validateLifiQuote(request, quote(), policy);
    expect(result.minimumOutputRaw).toBe(941n);
    expect(result.outerSelector).toBe("0x5fd9ae2e");
    expect(result.expiresAt).toBe(31_000);
  });

  it.each([
    ["wrong recipient", { action: { ...quote().action!, toAddress: dex } }],
    ["wrong router", { transactionRequest: { ...quote().transactionRequest!, to: dex } }],
    ["wrong spender", { estimate: { ...quote().estimate!, approvalAddress: dex } }],
    ["cross-chain", { action: { ...quote().action!, toChainId: 1 } }],
  ])("rejects %s", (_name, override) => {
    expect(() => validateLifiQuote(request, quote(override as Partial<LifiQuote>), policy)).toThrow();
  });

  it("rejects refreshed quotes with a worse minimum or changed route", () => {
    const authorized = validateLifiQuote(request, quote(), policy);
    expect(() => assertSafeQuoteRefresh(authorized, { ...authorized, minimumOutputRaw: 940n })).toThrow(/worse/i);
    expect(() => assertSafeQuoteRefresh(authorized, { ...authorized, routeFingerprint: `${authorized.routeFingerprint}|changed` })).toThrow(/route/i);
    expect(() => assertSafeQuoteRefresh(authorized, { ...authorized, minimumOutputRaw: 942n })).not.toThrow();
  });

  it("rejects an unknown nested target", () => {
    expect(() => validateLifiQuote(request, quote(), { ...policy, allowedNestedTargets: new Set() })).toThrow(/nested target/i);
  });

  it("rejects an unknown nested selector", () => {
    expect(() => validateLifiQuote(request, quote(), { ...policy, allowedNestedSelectors: new Set() })).toThrow(/nested selector/i);
  });

  it("rejects a Fly packed recipient that is not the LI.FI diamond", () => {
    const bad = quote({ transactionRequest: { from: tba, to: D.lifiDiamond, data: outerData(flyCallData({ recipient: tba })), value: "0x0" } });
    expect(() => validateLifiQuote(request, bad, policy)).toThrow(/packed recipient/i);
  });

  it("rejects hidden Fly fee arrays", () => {
    const bad = quote({ transactionRequest: { from: tba, to: D.lifiDiamond, data: outerData(flyCallData({ feeCount: 1 })), value: "0x0" } });
    expect(() => validateLifiQuote(request, bad, policy)).toThrow(/fee arrays/i);
  });
});
