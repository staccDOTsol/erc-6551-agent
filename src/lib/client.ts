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

import { createPublicClient, createWalletClient, defineChain, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import type { AgentConfig } from "../env.js";
import { STONKBROKERS_DEPLOYMENT as D } from "../adapters/stonkbrokers/deployment.js";

export const robinhoodChain = defineChain({ id: D.chainId, name: D.chainName, nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [D.rpcUrl] } }, blockExplorers: { default: { name: "Blockscout", url: D.explorerUrl } } });

export function createClients(config: AgentConfig) {
  const transport = http(config.rpcUrl, { retryCount: 2, timeout: 20_000 });
  const publicClient = createPublicClient({ chain: robinhoodChain, transport });
  const account = config.privateKey ? privateKeyToAccount(config.privateKey) : undefined;
  const walletClient = account ? createWalletClient({ account, chain: robinhoodChain, transport }) : undefined;
  return { publicClient, walletClient, account };
}
