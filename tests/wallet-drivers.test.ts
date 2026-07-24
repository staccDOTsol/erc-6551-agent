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
import { encodeFunctionData } from "viem";
import { EoaWalletDriver } from "../src/wallets/drivers/eoa.js";
import { Ccff00WalletDriver } from "../src/wallets/drivers/ccff00-erc6551.js";
import { ccff00AccountAbi } from "../src/adapters/ccff00/abis.js";
import { CCFF00_DEPLOYMENT as D } from "../src/adapters/ccff00/deployment.js";

const OWNER = "0x2222222222222222222222222222222222222222";
const TARGET = "0x3333333333333333333333333333333333333333";
const TBA = "0x1111111111111111111111111111111111111111";

const inner = {
  target: TARGET,
  value: 7n,
  calldata: "0x12345678",
  contractRequest: { address: TARGET, abi: [], functionName: "noop", args: [], value: 7n },
} as const;

describe("wallet drivers", () => {
  it("builds a direct EOA envelope without changing the validated call", async () => {
    const driver = new EoaWalletDriver({} as never);
    const wallet = await driver.resolve(
      { type: "eoa", chainId: D.chainId, address: OWNER },
      { address: OWNER, mode: "external-signature" },
    );
    const envelope = driver.buildExecutionEnvelope(wallet, inner);
    expect(wallet).toMatchObject({ type: "eoa", address: OWNER, controller: OWNER, simulationTarget: OWNER });
    expect(envelope).toMatchObject({ from: OWNER, to: TARGET, value: 7n, calldata: "0x12345678", simulationTarget: TARGET });
  });

  it("rejects an agent signer that is not the selected EOA", async () => {
    const driver = new EoaWalletDriver({} as never);
    const wallet = await driver.resolve(
      { type: "eoa", chainId: D.chainId, address: OWNER },
      { address: OWNER, mode: "agent-controlled" },
    );
    await expect(driver.verifyAuthorization(wallet, { address: TARGET, mode: "agent-controlled" })).rejects.toThrow(/authorized.*wallet/i);
  });

  it("preserves CCFF00 execute(target,value,data,operation=0) exactly", async () => {
    const resolve = vi.fn().mockResolvedValue({ tokenId: 9751n, owner: OWNER, canonicalTba: TBA, nftTba: TBA, registryTba: TBA, deployed: true, codeBytes: 173, activationRequired: false });
    const driver = new Ccff00WalletDriver({} as never, resolve);
    const wallet = await driver.resolve(
      { type: "ccff00-erc6551", chainId: D.chainId, tokenId: 9751n },
      { address: OWNER, mode: "agent-controlled" },
    );
    const envelope = driver.buildExecutionEnvelope(wallet, inner);
    const expectedCalldata = encodeFunctionData({ abi: ccff00AccountAbi, functionName: "execute", args: [TARGET, 7n, "0x12345678", 0] });
    expect(envelope).toMatchObject({ from: OWNER, to: TBA, value: 0n, calldata: expectedCalldata, simulationTarget: TBA });
    expect(envelope.contractRequest).toMatchObject({ address: TBA, functionName: "execute", args: [TARGET, 7n, "0x12345678", 0], account: OWNER });
  });

  it("re-resolves CCFF00 ownership during authorization", async () => {
    const resolve = vi.fn()
      .mockResolvedValueOnce({ tokenId: 9751n, owner: OWNER, canonicalTba: TBA, nftTba: TBA, registryTba: TBA, deployed: true, codeBytes: 173, activationRequired: false })
      .mockResolvedValueOnce({ tokenId: 9751n, owner: TARGET, canonicalTba: TBA, nftTba: TBA, registryTba: TBA, deployed: true, codeBytes: 173, activationRequired: false });
    const driver = new Ccff00WalletDriver({} as never, resolve);
    const wallet = await driver.resolve(
      { type: "ccff00-erc6551", chainId: D.chainId, tokenId: 9751n },
      { address: OWNER, mode: "agent-controlled" },
    );
    await expect(driver.verifyAuthorization(wallet, { address: OWNER, mode: "agent-controlled" })).rejects.toThrow(/current NFT owner/i);
    expect(resolve).toHaveBeenCalledTimes(2);
  });
});
