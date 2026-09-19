/*
 * HoodStreet Agent
 * Copyright 2026 hempmillionaire
 * Licensed under the Apache License, Version 2.0.
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, expect, it, vi } from "vitest";
import { discoverErc20Holdings, discoverNftHoldings, readErc20Asset, readNftAsset, ROBINHOOD_NATIVE_ETH, ROBINHOOD_WETH } from "../../src/adapters/ccff00/assets.js";

const OWNER = "0x1111111111111111111111111111111111111111";
const TOKEN = "0x2222222222222222222222222222222222222222";
const NFT = "0x3333333333333333333333333333333333333333";

function client(overrides: Record<string, unknown> = {}) {
  return {
    getCode: vi.fn().mockResolvedValue("0x1234"),
    readContract: vi.fn(async ({ functionName }: { functionName: string }) => {
      if (functionName === "decimals") return 6;
      if (functionName === "symbol") return "OPEN";
      if (functionName === "name") return "Open Token";
      if (functionName === "balanceOf") return 123n;
      if (functionName === "ownerOf") return OWNER;
      if (functionName === "tokenURI") return "ipfs://untrusted";
      if (functionName === "uri") return "https://untrusted/{id}.json";
      throw new Error(`unexpected ${functionName}`);
    }),
    ...overrides,
  };
}

describe("open CCFF00 asset reads", () => {
  it("identifies native ETH and canonical WETH without an allowlist", () => {
    expect(ROBINHOOD_NATIVE_ETH).toBe("0x0000000000000000000000000000000000000000");
    expect(ROBINHOOD_WETH).toBe("0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73");
  });

  it("imports an arbitrary ERC-20 by chain and contract address", async () => {
    await expect(readErc20Asset(client() as never, TOKEN, OWNER)).resolves.toEqual({ chainId: 4663, standard: "ERC-20", address: TOKEN, name: "Open Token", symbol: "OPEN", decimals: 6, balanceRaw: "123" });
  });

  it("keeps unusual optional metadata non-authoritative", async () => {
    const mock = client();
    (mock.readContract as any).mockImplementation(async ({ functionName }: { functionName: string }) => {
      if (functionName === "decimals") return 0;
      if (functionName === "balanceOf") return 7n;
      throw new Error("non-string metadata");
    });
    const asset = await readErc20Asset(mock as never, TOKEN, OWNER);
    expect(asset).toMatchObject({ address: TOKEN, decimals: 0, balanceRaw: "7" });
    expect(asset.symbol).toBeUndefined();
    expect(asset.name).toBeUndefined();
  });

  it("rejects an EOA or non-token contract", async () => {
    await expect(readErc20Asset(client({ getCode: vi.fn().mockResolvedValue("0x") }) as never, TOKEN, OWNER)).rejects.toThrow(/not a contract/i);
    const mock = client();
    mock.readContract.mockRejectedValue(new Error("decimals unavailable"));
    await expect(readErc20Asset(mock as never, TOKEN, OWNER)).rejects.toThrow(/valid ERC-20/i);
  });

  it("directly verifies imported ERC-721 and ERC-1155 ownership", async () => {
    await expect(readNftAsset(client() as never, { standard: "ERC-721", collection: NFT, tokenId: 0n, owner: OWNER })).resolves.toMatchObject({ standard: "ERC-721", owned: true, quantityRaw: "1", metadataUri: "ipfs://untrusted" });
    await expect(readNftAsset(client() as never, { standard: "ERC-1155", collection: NFT, tokenId: 9n, owner: OWNER })).resolves.toMatchObject({ standard: "ERC-1155", owned: true, quantityRaw: "123", metadataUri: "https://untrusted/{id}.json" });
  });

  it("preserves opaque Blockscout pagination while verifying discovered balances", async () => {
    let calls = 0;
    const fetcher = vi.fn(async (_url: string) => {
      calls += 1;
      return { ok: true, json: async () => calls === 1 ? { items: [], next_page_params: { cursor: "abc", limit: 50, ignored: null } } : { items: [{ token: { address_hash: TOKEN, type: "ERC-20" } }], next_page_params: null } };
    });
    await expect(discoverErc20Holdings(client() as never, OWNER, fetcher as never)).resolves.toHaveLength(1);
    expect(String(fetcher.mock.calls[1][0])).toContain("cursor=abc");
  });

  it("rejects oversized Blockscout discovery responses before parsing", async () => {
    const json = vi.fn();
    const fetcher = vi.fn(async () => ({ ok: true, headers: { get: () => String(2_000_000) }, json }));
    await expect(discoverErc20Holdings(client() as never, OWNER, fetcher as never)).rejects.toThrow(/too large|limit/i);
    expect(json).not.toHaveBeenCalled();
  });

  it("rejects oversized chunked discovery responses without Content-Length", async () => {
    const json = vi.fn();
    const body = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new Uint8Array(1_000_001)); controller.close(); } });
    const fetcher = vi.fn(async () => ({ ok: true, headers: { get: () => null }, body, json }));
    await expect(discoverErc20Holdings(client() as never, OWNER, fetcher as never)).rejects.toThrow(/too large/i);
    expect(json).not.toHaveBeenCalled();
  });

  it("enforces page, candidate, pagination, and request-timeout bounds", async () => {
    const tooMany = Array.from({ length: 251 }, () => ({ token: { address_hash: TOKEN, type: "ERC-20" } }));
    await expect(discoverErc20Holdings(client() as never, OWNER, vi.fn(async () => ({ ok: true, json: async () => ({ items: tooMany }) })) as never)).rejects.toThrow(/item limit/i);

    const candidates = Array.from({ length: 51 }, (_, index) => ({ token: { address_hash: `0x${(index + 1).toString(16).padStart(40, "0")}`, type: "ERC-20" } }));
    await expect(discoverErc20Holdings(client() as never, OWNER, vi.fn(async () => ({ ok: true, json: async () => ({ items: candidates }) })) as never)).resolves.toHaveLength(50);

    const oversizedPagination = { ["x".repeat(129)]: "cursor" };
    await expect(discoverErc20Holdings(client() as never, OWNER, vi.fn(async () => ({ ok: true, json: async () => ({ items: [], next_page_params: oversizedPagination }) })) as never)).rejects.toThrow(/pagination.*limits/i);

    const fetcher = vi.fn(async (_url: string, options?: RequestInit) => {
      expect(options?.signal).toBeInstanceOf(AbortSignal);
      return { ok: true, json: async () => ({ items: [] }) };
    });
    await expect(discoverErc20Holdings(client() as never, OWNER, fetcher as never)).resolves.toEqual([]);
  });

  it("uses provider results only as candidates and directly verifies discovery", async () => {
    const fetcher = vi.fn(async (url: string) => ({ ok: true, json: async () => ({ items: url.includes("type=ERC-20")
      ? [{ token: { address: TOKEN, type: "ERC-20" } }]
      : url.includes("type=ERC-721") ? [{ token: { address: NFT, type: "ERC-721" }, token_id: "0" }] : [] }) }));
    await expect(discoverErc20Holdings(client() as never, OWNER, fetcher as never)).resolves.toHaveLength(1);
    await expect(discoverNftHoldings(client() as never, OWNER, fetcher as never)).resolves.toHaveLength(1);
  });
});
