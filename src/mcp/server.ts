import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { StonkBrokersAdapter } from "../adapters/stonkbrokers/adapter.js";
import type { StonkTradeService } from "../services/trade.js";
import { toolError, toolResult } from "../lib/json.js";

export interface McpContext { adapter: StonkBrokersAdapter; trades: StonkTradeService }
const tokenId = z.string().regex(/^[1-9]\d*$/, "Token ID must be a positive digits-only string.");
const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/);
const uuid = z.string().uuid();
function guarded<T extends Record<string, unknown>>(handler: (input: T) => Promise<unknown>) {
  return async (input: T) => { try { return toolResult(await handler(input)); } catch (error) { return toolError(error); } };
}

export function createMcpServer(context: McpContext): McpServer {
  const server = new McpServer({ name: "erc-6551-agent", version: "0.1.0" });
  server.registerTool("get_broker_wallet", { description: "Resolve and independently verify a StonkBroker NFT's canonical ERC-6551 account.", inputSchema: { tokenId } }, guarded(async ({ tokenId }) => context.adapter.resolveAccount(BigInt(tokenId))));
  server.registerTool("get_broker_assets", { description: "Read the canonical account's native balance, stock inventory, funded token, and initial grant.", inputSchema: { tokenId } }, guarded(async ({ tokenId }) => context.adapter.getAssets(BigInt(tokenId))));
  server.registerTool("get_stock_balances", { description: "Read raw balances for the NFT-declared AAPL, AMZN, and NVDA stock tokens.", inputSchema: { tokenId } }, guarded(async ({ tokenId }) => ({ tokenId, balances: await context.adapter.getBalances(BigInt(tokenId)) })));
  server.registerTool("get_trade_quote", { description: "Request and fully validate one exact-input LI.FI/Fly stock-token quote. Raw units only.", inputSchema: { tokenId, sellToken: address, buyToken: address, sellAmountRaw: z.string().regex(/^[1-9]\d*$/), maxSlippageBps: z.number().int().min(1).max(500) } }, guarded(async (input) => context.adapter.getQuote(input)));
  server.registerTool("simulate_trade", { description: "Simulate required complete outer TBA approval calls and, when allowance permits, the complete outer swap.", inputSchema: { quoteId: uuid } }, guarded(async ({ quoteId }) => context.trades.simulate(quoteId)));
  server.registerTool("execute_trade", { description: "Execute a validated quote in write mode with owner authorization, exact approvals, simulation, receipt, and balance verification.", inputSchema: { quoteId: uuid } }, guarded(async ({ quoteId }) => context.trades.execute(quoteId)));
  server.registerTool("get_trade_status", { description: "Read persisted execution, transaction-step, receipt, balance-verification, and X-post state.", inputSchema: { tradeIdOrHash: z.string().min(1).max(100) } }, guarded(async ({ tradeIdOrHash }) => context.trades.status(tradeIdOrHash)));
  server.registerTool("post_trade_to_x", { description: "Post a server-generated X update for one confirmed, balance-verified trade. No free-form text.", inputSchema: { tradeIdOrHash: z.string().min(1).max(100) } }, guarded(async ({ tradeIdOrHash }) => context.trades.postToX(tradeIdOrHash)));
  return server;
}
