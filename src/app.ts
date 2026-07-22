import { loadConfig, type AgentConfig } from "./env.js";
import { createClients } from "./lib/client.js";
import { SqliteTradeLedger } from "./state/trade-ledger.js";
import { SerializedWriteCoordinator } from "./state/write-coordinator.js";
import { StonkBrokersAdapter } from "./adapters/stonkbrokers/adapter.js";
import { StonkTradeService } from "./services/trade.js";

export async function createApplication(config: AgentConfig = loadConfig()) {
  const { publicClient, walletClient, account } = createClients(config);
  const ledger = new SqliteTradeLedger(config.statePath);
  const coordinator = new SerializedWriteCoordinator();
  const adapter = new StonkBrokersAdapter(publicClient, config, ledger);
  await adapter.verifyStartup();
  const trades = new StonkTradeService(adapter, config, ledger, coordinator, publicClient, walletClient, account);
  return { config, publicClient, ledger, coordinator, adapter, trades };
}
