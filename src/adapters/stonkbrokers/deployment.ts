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

import type { Address, Hex } from "viem";

export const STONKBROKERS_DEPLOYMENT = {
  chainId: 4663,
  chainName: "Robinhood Chain",
  rpcUrl: "https://rpc.mainnet.chain.robinhood.com",
  explorerUrl: "https://robinhoodchain.blockscout.com",
  nft: "0x539CdD042c2f3d93EbC5BE7DfFf0c79F3B4fAbF0" as Address,
  registry: "0x28c154CbdeaeCbF5f72B6aE48535ab9A431a4161" as Address,
  accountImplementation: "0xE946075125843aAdb5e40e59f513d929AF507C4B" as Address,
  accountSalt: `0x${"00".repeat(32)}` as Hex,
  lifiDiamond: "0xB477751B76CF82d00a686A1232f5fCD772414Af3" as Address,
  approvedOuterSelector: "0x5fd9ae2e" as Hex,
  approvedOuterFacet: "0xB129ce9C3fCD55726Ff314a2764d3937FA496071" as Address,
  runtimeHashes: {
    nft: "0x03485753a64a56b47b27358bd8573ac32fcba12d5135d6003a2c0ba6ba0402ed" as Hex,
    registry: "0xf6e1ba643f8ee75c2bc49e3e52f125adcac341065398182bc32089f915bee608" as Hex,
    accountImplementation: "0xf27d7a6c97efdb442f6655090bc0e983c02ac2933901c9603c4ba573147d238e" as Hex,
    lifiDiamond: "0xca0fd158089c97d9e77828a4254bc7037be8ee6f784e45d80204df0e56013101" as Hex,
    lifiFacet: "0xdb3f706ca7f78237a197ccab9300628db168f0bc6c509835771200f9c163daa5" as Hex,
    stockToken: "0x6c1fdd40002dcb440c7fff6a84171404d279ccb057803b65826f7546acd65630" as Hex,
  },
  approvedNestedRoutes: [
    { name: "LI.FI FeeForwarder", target: "0x4e0eb4c17A2Fc64f06314aFa4d3646241784ab3a" as Address, selector: "0x332d746b" as Hex },
    { name: "Fly DexAggregator", target: "0x20F6ee51340aDEed01A59B0e65cB3703f3dc860c" as Address, selector: "0x46ec278a" as Hex },
  ],
  approvedFeeRecipient: "0xC06ebbefD94032B85424D51906e2A335EFAe264B" as Address,
  stocks: [
    { symbol: "AAPL", address: "0xaF3D76f1834A1d425780943C99Ea8A608f8a93f9" as Address, decimals: 18 },
    { symbol: "AMZN", address: "0x12f190a9f9d7d37a250758b26824b97ce941bf54" as Address, decimals: 18 },
    { symbol: "NVDA", address: "0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC" as Address, decimals: 18 },
  ],
} as const;
