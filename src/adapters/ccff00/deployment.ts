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

export const CCFF00_DEPLOYMENT = {
  chainId: 4663,
  chainName: "Robinhood Chain",
  rpcUrl: "https://rpc.mainnet.chain.robinhood.com",
  explorerUrl: "https://robinhoodchain.blockscout.com",
  nft: "0x505A22Ffed8d37ebE580FfD98d2Cdb0021189146" as Address,
  token: "0x73CB777311Dc5e464C53Ddafb4496Fd87fE0eC97" as Address,
  weth: "0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73" as Address,
  registry: "0x000000006551c19487814612e58FE06813775758" as Address,
  accountImplementation: "0x03dA8C9df253a4401b08629a6F50E4c4E8e248cC" as Address,
  accountSalt: "0x448cc5ed5a52db42393a3d48476af932464724d8262648ad18b66d2ffef1a8e0" as Hex,
  operation: 0 as const,
  lifiDiamond: "0xB477751B76CF82d00a686A1232f5fCD772414Af3" as Address,
  approvedOuterSelector: "0x5fd9ae2e" as Hex,
  approvedOuterFacet: "0xB129ce9C3fCD55726Ff314a2764d3937FA496071" as Address,
  runtimeHashes: {
    nft: "0x9172fab56f52887b2b271fa9c2fd9fa857edd79a39cf3f72513f1c343558fab1" as Hex,
    token: "0xb604169fd8318f6154809689802c46952b257415ff634d7cae58921fe293abfe" as Hex,
    registry: "0xda1d5b06e579f9e42e59b00fbc22939896ecb38dc8830d40de0a2508fecd6735" as Hex,
    accountImplementation: "0x04a54574154c1d59e3f17698ae710f46272048c888f3ef3c77f0aa9e6f073452" as Hex,
    lifiDiamond: "0xca0fd158089c97d9e77828a4254bc7037be8ee6f784e45d80204df0e56013101" as Hex,
    lifiFacet: "0xdb3f706ca7f78237a197ccab9300628db168f0bc6c509835771200f9c163daa5" as Hex,
    stockToken: "0x6c1fdd40002dcb440c7fff6a84171404d279ccb057803b65826f7546acd65630" as Hex,
  },
  approvedNestedRoutes: [
    { name: "LI.FI FeeForwarder", target: "0x4e0eb4c17A2Fc64f06314aFa4d3646241784ab3a" as Address, selector: "0x332d746b" as Hex },
    { name: "Fly DexAggregator", target: "0x20F6ee51340aDEed01A59B0e65cB3703f3dc860c" as Address, selector: "0x46ec278a" as Hex },
  ],
  approvedFeeRecipient: "0xC06ebbefD94032B85424D51906e2A335EFAe264B" as Address,
  assets: [
    { symbol: "CCFF00", address: "0x73CB777311Dc5e464C53Ddafb4496Fd87fE0eC97" as Address, decimals: 18 },
    { symbol: "AAPL", address: "0xaF3D76f1834A1d425780943C99Ea8A608f8a93f9" as Address, decimals: 18 },
    { symbol: "AMZN", address: "0x12f190a9f9d7d37a250758b26824b97ce941bf54" as Address, decimals: 18 },
    { symbol: "NVDA", address: "0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC" as Address, decimals: 18 },
  ],
} as const;
