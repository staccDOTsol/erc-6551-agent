import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import { createMcpServer } from "../../src/mcp/server.js";
import { Ccff00Adapter } from "../../src/adapters/ccff00/adapter.js";
import { CCFF00_DEPLOYMENT as D } from "../../src/adapters/ccff00/deployment.js";

const names = ["get_neon_wallet", "get_neon_assets", "get_neon_balances", "get_neon_activity", "get_neon_trade_quote", "simulate_neon_trade", "execute_neon_trade", "get_neon_trade_status", "post_neon_trade_to_x"];
const mintNames = ["prepare_ccff00_mint", "simulate_ccff00_mint", "execute_ccff00_mint", "recover_ccff00_mint", "get_ccff00_mint_status"];

describe("CCFF00 adapter surface and lock", () => {
  it("preserves the nine Neon tools and adds only focused mint tools", async () => {
    const server = createMcpServer({ adapter: { id: "ccff00" } as never, trades: {} as never, mints: {} as never });
    const client = new Client({ name: "test", version: "1" });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(st), client.connect(ct)]);
    expect((await client.listTools()).tools.map((tool) => tool.name).sort()).toEqual([...names, ...mintNames].sort());
    await client.close(); await server.close();
  });

  it("blocks any CCFF00-involving trade while tradingEnabled is false", async () => {
    const publicClient = { readContract: async (request: { functionName: string }) => request.functionName === "tradingEnabled" ? false : 0n };
    const adapter = new Ccff00Adapter(publicClient as never, {} as never, {} as never);
    await expect(adapter.assertTradeAllowed(D.token, D.assets[1].address)).rejects.toThrow(/locked onchain/);
  });

  it("keeps approved non-CCFF00 assets usable while CCFF00 is locked", async () => {
    const publicClient = { readContract: async () => false };
    const adapter = new Ccff00Adapter(publicClient as never, {} as never, {} as never);
    await expect(adapter.assertTradeAllowed(D.assets[1].address, D.assets[2].address)).resolves.toBeUndefined();
  });
});
