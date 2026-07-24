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

import { getAddress, keccak256, type Address, type PublicClient } from "viem";
import { ccff00NftAbi, ccff00TokenAbi, diamondLoupeAbi } from "./abis.js";
import { CCFF00_DEPLOYMENT as D } from "./deployment.js";

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export interface VerifiedCcff00Deployment {
  registry: Address;
  accountImplementation: Address;
  accountSalt: `0x${string}`;
  tradingEnabled: boolean;
}

export async function verifyCcff00Deployment(client: PublicClient): Promise<VerifiedCcff00Deployment> {
  if (await client.getChainId() !== D.chainId) throw new Error(`Chain mismatch: expected ${D.chainId}.`);
  const [registry, implementation, salt, accountChainId, tradingEnabled, tradingActivated, facet] = await Promise.all([
    client.readContract({ address: D.nft, abi: ccff00NftAbi, functionName: "erc6551Registry" }),
    client.readContract({ address: D.nft, abi: ccff00NftAbi, functionName: "erc6551Implementation" }),
    client.readContract({ address: D.nft, abi: ccff00NftAbi, functionName: "erc6551Salt" }),
    client.readContract({ address: D.nft, abi: ccff00NftAbi, functionName: "accountChainId" }),
    client.readContract({ address: D.token, abi: ccff00TokenAbi, functionName: "tradingEnabled" }),
    client.readContract({ address: D.nft, abi: ccff00NftAbi, functionName: "tradingActivated" }),
    client.readContract({ address: D.lifiDiamond, abi: diamondLoupeAbi, functionName: "facetAddress", args: [D.approvedOuterSelector] }),
  ]);
  if (!same(registry, D.registry) || !same(implementation, D.accountImplementation) || salt.toLowerCase() !== D.accountSalt.toLowerCase() || accountChainId !== BigInt(D.chainId)) throw new Error("Live CCFF00 ERC-6551 deployment differs from pinned values.");
  if (tradingActivated !== tradingEnabled) throw new Error("CCFF00 NFT/token trading state is inconsistent.");
  if (!same(facet, D.approvedOuterFacet)) throw new Error("LI.FI diamond selector is mapped to an unapproved facet.");
  const checks = [
    ["NFT", D.nft, D.runtimeHashes.nft], ["CCFF00 token", D.token, D.runtimeHashes.token], ["registry", D.registry, D.runtimeHashes.registry],
    ["account implementation", D.accountImplementation, D.runtimeHashes.accountImplementation], ["LI.FI diamond", D.lifiDiamond, D.runtimeHashes.lifiDiamond], ["LI.FI facet", D.approvedOuterFacet, D.runtimeHashes.lifiFacet],
    ...D.assets.filter((asset) => asset.symbol !== "CCFF00").map((asset) => [`asset ${asset.symbol}`, asset.address, D.runtimeHashes.stockToken] as const),
  ] as const;
  const codes = await Promise.all(checks.map(([, address]) => client.getCode({ address })));
  codes.forEach((code, index) => { if (!code || code === "0x" || keccak256(code).toLowerCase() !== checks[index][2].toLowerCase()) throw new Error(`${checks[index][0]} runtime hash differs from the reviewed deployment.`); });
  return { registry: getAddress(registry), accountImplementation: getAddress(implementation), accountSalt: salt, tradingEnabled };
}

export function findCcff00Asset(address: string) {
  const asset = D.assets.find((candidate) => same(candidate.address, address));
  if (!asset) throw new Error("Token is not in the CCFF00 adapter allowlist.");
  return asset;
}
