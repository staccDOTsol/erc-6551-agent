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

import { getAddress, type Address, type BlockNumber, type PublicClient } from "viem";
import { deriveStandardErc6551Account, standardAccountRuntime } from "../../core/erc6551.js";
import { ccff00AccountAbi, ccff00NftAbi, registryAbi } from "./abis.js";
import { CCFF00_DEPLOYMENT as D } from "./deployment.js";

export interface NeonWallet {
  tokenId: bigint;
  owner: Address;
  canonicalTba: Address;
  nftTba: Address;
  registryTba: Address;
  deployed: boolean;
  codeBytes: number;
  activationRequired: boolean;
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export async function resolveNeonWallet(client: PublicClient, tokenId: bigint, blockNumber?: BlockNumber): Promise<NeonWallet> {
  if (await client.getChainId() !== D.chainId) throw new Error(`Chain mismatch: expected ${D.chainId}.`);
  if (tokenId <= 0n) throw new Error("Token ID must be positive.");
  const [owner, nftTba, registryTba] = await Promise.all([
    client.readContract({ address: D.nft, abi: ccff00NftAbi, functionName: "ownerOf", args: [tokenId], blockNumber }),
    client.readContract({ address: D.nft, abi: ccff00NftAbi, functionName: "getTokenBoundAccount", args: [tokenId], blockNumber }),
    client.readContract({ address: D.registry, abi: registryAbi, functionName: "account", args: [D.accountImplementation, D.accountSalt, BigInt(D.chainId), D.nft, tokenId], blockNumber }),
  ]);
  const independent = deriveStandardErc6551Account({ registry: D.registry, implementation: D.accountImplementation, salt: D.accountSalt, chainId: BigInt(D.chainId), tokenContract: D.nft, tokenId }).account;
  if (!same(nftTba, independent) || !same(registryTba, independent)) throw new Error("Canonical CCFF00 TBA mismatch across NFT, registry, and independent derivation.");
  const canonicalTba = getAddress(independent);
  const code = await client.getCode({ address: canonicalTba, blockNumber });
  const deployed = !!code && code !== "0x";
  const codeBytes = deployed ? (code.length - 2) / 2 : 0;
  if (deployed) {
    const expected = standardAccountRuntime({ implementation: D.accountImplementation, salt: D.accountSalt, chainId: BigInt(D.chainId), tokenContract: D.nft, tokenId });
    if (code!.toLowerCase() !== expected.toLowerCase()) throw new Error("CCFF00 TBA runtime does not match the exact pinned implementation and NFT binding.");
    const [binding, accountOwner] = await Promise.all([
      client.readContract({ address: canonicalTba, abi: ccff00AccountAbi, functionName: "token", blockNumber }),
      client.readContract({ address: canonicalTba, abi: ccff00AccountAbi, functionName: "owner", blockNumber }),
    ]);
    if (binding[0] !== BigInt(D.chainId) || !same(binding[1], D.nft) || binding[2] !== tokenId || !same(accountOwner, owner)) throw new Error("Deployed CCFF00 TBA identity or owner is invalid.");
  }
  return { tokenId, owner: getAddress(owner), canonicalTba, nftTba: getAddress(nftTba), registryTba: getAddress(registryTba), deployed, codeBytes, activationRequired: !deployed };
}
