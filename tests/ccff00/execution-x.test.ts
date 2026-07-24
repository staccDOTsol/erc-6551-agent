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
import { decodeFunctionData, encodeFunctionData } from "viem";
import { Ccff00Adapter } from "../../src/adapters/ccff00/adapter.js";
import { ccff00AccountAbi, lifiSwapAbi } from "../../src/adapters/ccff00/abis.js";
import { CCFF00_DEPLOYMENT as D } from "../../src/adapters/ccff00/deployment.js";

describe("CCFF00 execution and X policy", () => {
  const adapter = new Ccff00Adapter({} as never, {} as never, {} as never);
  it("builds only execute(target,value,data,operation=0)", () => {
    const request = adapter.outerExecuteRequest({ tba: "0x1111111111111111111111111111111111111111", owner: "0x2222222222222222222222222222222222222222", target: D.token, calldata: "0x12345678" });
    expect(request.functionName).toBe("execute");
    expect(request.args).toEqual([D.token, 0n, "0x12345678", 0]);
    const data = encodeFunctionData({ abi: ccff00AccountAbi, functionName: "execute", args: request.args as never });
    const decoded = decodeFunctionData({ abi: ccff00AccountAbi, data });
    expect(decoded.functionName).toBe("execute");
    expect(decoded.args[3]).toBe(0);
  });

  it("rebuilds the validated LI.FI call for direct EOA simulation", () => {
    const account = "0x2222222222222222222222222222222222222222";
    const calldata = encodeFunctionData({
      abi: lifiSwapAbi,
      functionName: "swapTokensMultipleV3ERC20ToERC20",
      args: [`0x${"11".repeat(32)}`, "lifi", "", account, 1n, []],
    });
    const call = adapter.buildTradeCall({ calldata } as never, account);
    expect(call).toMatchObject({ target: D.lifiDiamond, value: 0n, calldata });
    expect(call.contractRequest).toMatchObject({ address: D.lifiDiamond, functionName: "swapTokensMultipleV3ERC20ToERC20", account });
  });

  it("generates the fixed CCFF00 Agent Trade post", () => {
    const text = adapter.formatTradePost({ tokenId: "9751", transactionHash: `0x${"11".repeat(32)}`, soldRaw: "1", boughtRaw: "2", soldSymbol: "AAPL", boughtSymbol: "AMZN" });
    expect(text).toContain("CCFF00 Agent Trade");
    expect(text).toContain("Neon #9751 swapped 1 AAPL");
    expect(text).toContain("YOUR NFT IS THE WALLET.");
    expect(text).toContain(D.explorerUrl);
  });
});
