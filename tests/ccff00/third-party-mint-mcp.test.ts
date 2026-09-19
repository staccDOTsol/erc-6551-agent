/*
 * HoodStreet Agent
 * Copyright 2026 hempmillionaire
 * Licensed under the Apache License, Version 2.0.
 * SPDX-License-Identifier: Apache-2.0
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it, vi } from "vitest";
import { createMcpServer } from "../../src/mcp/server.js";
import { MintProfileRegistry } from "../../src/integrations/mint/registry.js";

const A="0x1111111111111111111111111111111111111111";
describe("third-party mint MCP",()=>{
  it("registers typed profile/prepare/confirm/status tools without arbitrary calldata",async()=>{
    const [clientTransport,serverTransport]=InMemoryTransport.createLinkedPair();
    const prepare=vi.fn().mockResolvedValue({operationId:"11111111-1111-4111-8111-111111111111",status:"prepared"});
    const server=createMcpServer({adapter:{id:"ccff00"} as never,trades:{} as never,mintProfiles:new MintProfileRegistry(),thirdPartyMints:{prepare,confirm:vi.fn(),status:vi.fn()} as never});
    await server.connect(serverTransport); const client=new Client({name:"test",version:"1"}); await client.connect(clientTransport);
    const tools=await client.listTools(); const names=tools.tools.map(t=>t.name);
    expect(names).toEqual(expect.arrayContaining(["list_nft_mint_profiles","prepare_nft_mint","confirm_nft_mint","get_nft_mint_status","prepare_ccff00_mint","prepare_wallet_action"]));
    const schema=tools.tools.find(t=>t.name==="prepare_nft_mint")?.inputSchema as any;
    expect(schema.properties).not.toHaveProperty("calldata"); expect(schema.properties).not.toHaveProperty("target");
    await client.callTool({name:"prepare_nft_mint",arguments:{profileId:"mock",chainId:4663,collection:A,mintTarget:A,tokenId:"9751",walletType:"eoa",quantity:"1",recipient:A,phase:"public",paymentRaw:"100"}});
    expect(prepare).toHaveBeenCalledOnce(); await client.close(); await server.close();
  });
});
