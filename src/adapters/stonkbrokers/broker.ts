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

import { getAddress, type Address, type PublicClient } from "viem";
import { deriveDeterministicCloneAddress, minimalProxyRuntime } from "../../core/erc6551.js";
import { registryAbi, stonkAccountAbi, stonkNftAbi } from "./abis.js";
import { STONKBROKERS_DEPLOYMENT as D } from "./deployment.js";

export interface BrokerWallet {
  tokenId: bigint;
  owner: Address;
  canonicalTba: Address;
  storedTba: Address;
  predictedTba: Address;
  registryTba: Address;
  deployed: boolean;
  codeBytes: number;
}

function same(a: string, b: string): boolean { return a.toLowerCase() === b.toLowerCase(); }

export async function resolveBrokerWallet(client: PublicClient, tokenId: bigint): Promise<BrokerWallet> {
  if (await client.getChainId() !== D.chainId) throw new Error(`Chain mismatch: expected ${D.chainId}.`);
  if (tokenId <= 0n) throw new Error("Token ID must be positive.");
  const [owner, storedTba, predictedTba, registryTba] = await Promise.all([
    client.readContract({ address: D.nft, abi: stonkNftAbi, functionName: "ownerOf", args: [tokenId] }),
    client.readContract({ address: D.nft, abi: stonkNftAbi, functionName: "tokenWallet", args: [tokenId] }),
    client.readContract({ address: D.nft, abi: stonkNftAbi, functionName: "predictWallet", args: [tokenId] }),
    client.readContract({ address: D.registry, abi: registryAbi, functionName: "account", args: [D.accountImplementation, D.accountSalt, BigInt(D.chainId), D.nft, tokenId] }),
  ]);
  const independent = deriveDeterministicCloneAddress({ registry: D.registry, implementation: D.accountImplementation, salt: D.accountSalt, chainId: BigInt(D.chainId), tokenContract: D.nft, tokenId }).account;
  if (![storedTba, predictedTba, registryTba].every((value) => same(value, independent))) {
    throw new Error("Canonical TBA mismatch across stored, predicted, registry, and independently derived values.");
  }
  const canonicalTba = getAddress(independent);
  const code = await client.getCode({ address: canonicalTba });
  const deployed = !!code && code !== "0x";
  const codeBytes = deployed ? (code.length - 2) / 2 : 0;
  if (deployed && code.toLowerCase() !== minimalProxyRuntime(D.accountImplementation).toLowerCase()) {
    throw new Error("Canonical TBA runtime is not the exact expected minimal proxy for the pinned implementation.");
  }
  if (deployed) {
    const [accountChainId, tokenContract, accountTokenId, accountOwner] = await Promise.all([
      client.readContract({ address: canonicalTba, abi: stonkAccountAbi, functionName: "chainId" }),
      client.readContract({ address: canonicalTba, abi: stonkAccountAbi, functionName: "tokenContract" }),
      client.readContract({ address: canonicalTba, abi: stonkAccountAbi, functionName: "tokenId" }),
      client.readContract({ address: canonicalTba, abi: stonkAccountAbi, functionName: "owner" }),
    ]);
    if (accountChainId !== BigInt(D.chainId) || !same(tokenContract, D.nft) || accountTokenId !== tokenId || !same(accountOwner, owner)) {
      throw new Error("Deployed TBA identity does not match its NFT binding or current owner.");
    }
  }
  return { tokenId, owner: getAddress(owner), canonicalTba, storedTba: getAddress(storedTba), predictedTba: getAddress(predictedTba), registryTba: getAddress(registryTba), deployed, codeBytes };
}
