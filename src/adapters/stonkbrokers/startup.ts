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
import { diamondLoupeAbi, stonkNftAbi } from "./abis.js";
import { STONKBROKERS_DEPLOYMENT as D } from "./deployment.js";

export interface VerifiedDeployment {
  registry: Address;
  accountImplementation: Address;
  accountSalt: `0x${string}`;
  stocks: Array<{ symbol: "AAPL" | "AMZN" | "NVDA"; address: Address; decimals: 18 }>;
}

function equal(a: string, b: string): boolean { return a.toLowerCase() === b.toLowerCase(); }

export async function verifyStonkBrokersDeployment(client: PublicClient): Promise<VerifiedDeployment> {
  if (await client.getChainId() !== D.chainId) throw new Error(`Chain mismatch: expected ${D.chainId}.`);
  const [registry, implementation, salt, count] = await Promise.all([
    client.readContract({ address: D.nft, abi: stonkNftAbi, functionName: "registry" }),
    client.readContract({ address: D.nft, abi: stonkNftAbi, functionName: "accountImplementation" }),
    client.readContract({ address: D.nft, abi: stonkNftAbi, functionName: "ACCOUNT_SALT" }),
    client.readContract({ address: D.nft, abi: stonkNftAbi, functionName: "stockTokenCount" }),
  ]);
  if (!equal(registry, D.registry)) throw new Error("Live registry differs from the pinned deployment.");
  if (!equal(implementation, D.accountImplementation)) throw new Error("Live account implementation differs from the pinned deployment.");
  if (salt.toLowerCase() !== D.accountSalt.toLowerCase()) throw new Error("Live account salt differs from the pinned deployment.");
  if (count !== BigInt(D.stocks.length)) throw new Error("Live stock-token count differs from the pinned deployment.");
  const live = await Promise.all(D.stocks.map((_, index) => client.readContract({ address: D.nft, abi: stonkNftAbi, functionName: "stockTokenAt", args: [BigInt(index)] })));
  live.forEach((address, index) => { if (!equal(address, D.stocks[index].address)) throw new Error(`Live stock token ${index} differs from the pinned inventory.`); });
  const facet = await client.readContract({ address: D.lifiDiamond, abi: diamondLoupeAbi, functionName: "facetAddress", args: [D.approvedOuterSelector] });
  if (!equal(facet, D.approvedOuterFacet)) throw new Error("LI.FI diamond selector is mapped to an unapproved facet.");
  const runtimeChecks = [
    ["NFT", D.nft, D.runtimeHashes.nft],
    ["registry", D.registry, D.runtimeHashes.registry],
    ["account implementation", D.accountImplementation, D.runtimeHashes.accountImplementation],
    ["LI.FI diamond", D.lifiDiamond, D.runtimeHashes.lifiDiamond],
    ["LI.FI facet", D.approvedOuterFacet, D.runtimeHashes.lifiFacet],
    ...D.stocks.map((stock) => [`stock token ${stock.symbol}`, stock.address, D.runtimeHashes.stockToken] as const),
  ] as const;
  const runtimes = await Promise.all(runtimeChecks.map(([, address]) => client.getCode({ address })));
  runtimes.forEach((code, index) => {
    if (!code || code === "0x" || keccak256(code).toLowerCase() !== runtimeChecks[index][2].toLowerCase()) throw new Error(`${runtimeChecks[index][0]} runtime hash differs from the reviewed deployment.`);
  });
  return { registry: getAddress(registry), accountImplementation: getAddress(implementation), accountSalt: salt, stocks: D.stocks.map((stock) => ({ ...stock, address: getAddress(stock.address) })) };
}

export function findStock(address: string) {
  const stock = D.stocks.find((candidate) => equal(candidate.address, address));
  if (!stock) throw new Error("Token is not in the NFT-declared stock-token allowlist.");
  return stock;
}
