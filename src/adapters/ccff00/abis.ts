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

export { erc20Abi } from "../../core/erc20.js";
export { registryAbi, lifiSwapAbi, diamondLoupeAbi, feeForwarderAbi, flyDexAggregatorAbi } from "../stonkbrokers/abis.js";

export const ccff00NftAbi = [
  { type: "function", name: "ownerOf", inputs: [{ type: "uint256" }], outputs: [{ type: "address" }], stateMutability: "view" },
  { type: "function", name: "balanceOf", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "getTokenBoundAccount", inputs: [{ type: "uint256" }], outputs: [{ type: "address" }], stateMutability: "view" },
  { type: "function", name: "erc6551Registry", inputs: [], outputs: [{ type: "address" }], stateMutability: "view" },
  { type: "function", name: "erc6551Implementation", inputs: [], outputs: [{ type: "address" }], stateMutability: "view" },
  { type: "function", name: "erc6551Salt", inputs: [], outputs: [{ type: "bytes32" }], stateMutability: "view" },
  { type: "function", name: "accountChainId", inputs: [], outputs: [{ type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "tradingActivated", inputs: [], outputs: [{ type: "bool" }], stateMutability: "view" },
  { type: "function", name: "totalSupply", inputs: [], outputs: [{ type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "PUBLIC_SUPPLY", inputs: [], outputs: [{ type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "MINT_PRICE", inputs: [], outputs: [{ type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "MAX_PER_MINT", inputs: [], outputs: [{ type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "publicSaleOpen", inputs: [], outputs: [{ type: "bool" }], stateMutability: "view" },
  { type: "function", name: "publicMinted", inputs: [], outputs: [{ type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "mint", inputs: [{ name: "quantity", type: "uint256" }], outputs: [], stateMutability: "payable" },
  { type: "event", name: "PublicMint", inputs: [{ name: "minter", type: "address", indexed: true }, { name: "firstTokenId", type: "uint256", indexed: true }, { name: "quantity", type: "uint256", indexed: false }, { name: "paid", type: "uint256", indexed: false }] },
  { type: "event", name: "Transfer", inputs: [{ name: "from", type: "address", indexed: true }, { name: "to", type: "address", indexed: true }, { name: "tokenId", type: "uint256", indexed: true }] },
  { type: "event", name: "TokenBoundAccountFunded", inputs: [{ name: "tokenId", type: "uint256", indexed: true }, { name: "account", type: "address", indexed: true }, { name: "amount", type: "uint256", indexed: false }] },
] as const;

export const ccff00TokenAbi = [
  { type: "function", name: "symbol", inputs: [], outputs: [{ type: "string" }], stateMutability: "view" },
  { type: "function", name: "decimals", inputs: [], outputs: [{ type: "uint8" }], stateMutability: "view" },
  { type: "function", name: "balanceOf", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "allowance", inputs: [{ type: "address" }, { type: "address" }], outputs: [{ type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "approve", inputs: [{ type: "address" }, { type: "uint256" }], outputs: [{ type: "bool" }], stateMutability: "nonpayable" },
  { type: "function", name: "tradingEnabled", inputs: [], outputs: [{ type: "bool" }], stateMutability: "view" },
] as const;

export const ccff00AccountAbi = [
  { type: "function", name: "execute", inputs: [{ name: "target", type: "address" }, { name: "value", type: "uint256" }, { name: "data", type: "bytes" }, { name: "operation", type: "uint8" }], outputs: [{ type: "bytes" }], stateMutability: "payable" },
  { type: "function", name: "token", inputs: [], outputs: [{ type: "uint256" }, { type: "address" }, { type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "owner", inputs: [], outputs: [{ type: "address" }], stateMutability: "view" },
  { type: "function", name: "state", inputs: [], outputs: [{ type: "uint256" }], stateMutability: "view" },
] as const;
