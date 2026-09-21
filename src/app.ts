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

import { loadConfig, type AgentConfig } from "./env.js";
import { createClients } from "./lib/client.js";
import { SqliteTradeLedger } from "./state/trade-ledger.js";
import { SerializedWriteCoordinator } from "./state/write-coordinator.js";
import { StonkBrokersAdapter } from "./adapters/stonkbrokers/adapter.js";
import { Ccff00Adapter } from "./adapters/ccff00/adapter.js";
import { StonkTradeService } from "./services/trade.js";
import { SqliteOperationLedger } from "./state/operation-ledger.js";
import { Ccff00MintCapability } from "./capabilities/ccff00/mint.js";
import { WalletCapability } from "./capabilities/ccff00/wallet.js";
import { SqliteWalletOperationLedger } from "./state/wallet-operation-ledger.js";
import { MintProfileRegistry } from "./integrations/mint/registry.js";
import { ThirdPartyMintCapability } from "./capabilities/nft/mint.js";
import { SqliteThirdPartyMintLedger } from "./state/third-party-mint-ledger.js";
import { MarketplaceCapability } from "./capabilities/nft/marketplace.js";
import { SqliteMarketplaceOperationLedger } from "./state/marketplace-operation-ledger.js";

export async function createApplication(config: AgentConfig = loadConfig()) {
  const { publicClient, walletClient, account } = createClients(config);
  const ledger = new SqliteTradeLedger(config.statePath);
  const coordinator = new SerializedWriteCoordinator();
  const operations = new SqliteOperationLedger(config.statePath);
  const walletOperations = new SqliteWalletOperationLedger(config.statePath);
  const thirdPartyMintOperations = new SqliteThirdPartyMintLedger(config.statePath);
  const marketplaceOperations = new SqliteMarketplaceOperationLedger(config.statePath);
  const adapter = config.adapter === "ccff00"
    ? new Ccff00Adapter(publicClient, config, ledger)
    : new StonkBrokersAdapter(publicClient, config, ledger);
  await adapter.verifyStartup();
  const trades = new StonkTradeService(adapter, config, ledger, coordinator, publicClient, walletClient, account);
  const mints = config.adapter === "ccff00"
    ? new Ccff00MintCapability({ publicClient, store: operations, confirmations: config.confirmations, mode: config.mode, walletClient, account, coordinator })
    : undefined;
  const wallets = config.adapter === "ccff00"
    ? new WalletCapability({ publicClient, adapter: adapter as Ccff00Adapter, store: walletOperations, confirmations: config.confirmations })
    : undefined;
  const mintProfiles = new MintProfileRegistry();
  const thirdPartyMints = config.adapter === "ccff00"
    ? new ThirdPartyMintCapability({ publicClient, adapter: adapter as Ccff00Adapter, registry: mintProfiles, store: thirdPartyMintOperations, confirmations: config.confirmations })
    : undefined;
  const marketplace = config.adapter === "ccff00"
    ? new MarketplaceCapability({ publicClient, adapter: adapter as Ccff00Adapter, store: marketplaceOperations, confirmations: config.confirmations })
    : undefined;
  return { config, publicClient, ledger, operations, walletOperations, thirdPartyMintOperations, marketplaceOperations, coordinator, adapter, trades, mints, wallets, mintProfiles, thirdPartyMints, marketplace, account };
}
