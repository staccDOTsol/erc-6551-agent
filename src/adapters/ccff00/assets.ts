/*
 * HoodStreet Agent
 * Copyright 2026 hempmillionaire
 * Licensed under the Apache License, Version 2.0.
 * SPDX-License-Identifier: Apache-2.0
 */

import { getAddress, type Address, type PublicClient } from "viem";
import { CCFF00_DEPLOYMENT as D } from "./deployment.js";

export const ROBINHOOD_NATIVE_ETH = "0x0000000000000000000000000000000000000000" as Address;
export const ROBINHOOD_WETH = D.weth;
const EXPLORER = "https://robinhoodchain.blockscout.com";

export const openErc20Abi = [
  { type: "event", name: "Transfer", inputs: [{ name: "from", type: "address", indexed: true }, { name: "to", type: "address", indexed: true }, { name: "value", type: "uint256", indexed: false }] },
  { type: "function", name: "name", inputs: [], outputs: [{ type: "string" }], stateMutability: "view" },
  { type: "function", name: "symbol", inputs: [], outputs: [{ type: "string" }], stateMutability: "view" },
  { type: "function", name: "decimals", inputs: [], outputs: [{ type: "uint8" }], stateMutability: "view" },
  { type: "function", name: "balanceOf", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "allowance", inputs: [{ type: "address" }, { type: "address" }], outputs: [{ type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "approve", inputs: [{ type: "address" }, { type: "uint256" }], outputs: [{ type: "bool" }], stateMutability: "nonpayable" },
  { type: "function", name: "transfer", inputs: [{ type: "address" }, { type: "uint256" }], outputs: [{ type: "bool" }], stateMutability: "nonpayable" },
] as const;

export const openErc721Abi = [
  { type: "event", name: "Transfer", inputs: [{ name: "from", type: "address", indexed: true }, { name: "to", type: "address", indexed: true }, { name: "tokenId", type: "uint256", indexed: true }] },
  { type: "function", name: "name", inputs: [], outputs: [{ type: "string" }], stateMutability: "view" },
  { type: "function", name: "ownerOf", inputs: [{ type: "uint256" }], outputs: [{ type: "address" }], stateMutability: "view" },
  { type: "function", name: "tokenURI", inputs: [{ type: "uint256" }], outputs: [{ type: "string" }], stateMutability: "view" },
  { type: "function", name: "safeTransferFrom", inputs: [{ type: "address" }, { type: "address" }, { type: "uint256" }], outputs: [], stateMutability: "nonpayable" },
] as const;

export const openErc1155Abi = [
  { type: "event", name: "TransferSingle", inputs: [{ name: "operator", type: "address", indexed: true }, { name: "from", type: "address", indexed: true }, { name: "to", type: "address", indexed: true }, { name: "id", type: "uint256", indexed: false }, { name: "value", type: "uint256", indexed: false }] },
  { type: "function", name: "name", inputs: [], outputs: [{ type: "string" }], stateMutability: "view" },
  { type: "function", name: "balanceOf", inputs: [{ type: "address" }, { type: "uint256" }], outputs: [{ type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "uri", inputs: [{ type: "uint256" }], outputs: [{ type: "string" }], stateMutability: "view" },
  { type: "function", name: "safeTransferFrom", inputs: [{ type: "address" }, { type: "address" }, { type: "uint256" }, { type: "uint256" }, { type: "bytes" }], outputs: [], stateMutability: "nonpayable" },
] as const;

export const wethAbi = [
  ...openErc20Abi,
  { type: "function", name: "deposit", inputs: [], outputs: [], stateMutability: "payable" },
  { type: "function", name: "withdraw", inputs: [{ type: "uint256" }], outputs: [], stateMutability: "nonpayable" },
] as const;

async function requireContract(client: PublicClient, address: Address): Promise<void> {
  const code = await client.getCode({ address });
  if (!code || code === "0x") throw new Error("Asset address is not a contract on Robinhood Chain.");
}

async function optionalString(client: PublicClient, address: Address, abi: readonly unknown[], functionName: string, args: readonly unknown[] = []): Promise<string | undefined> {
  try {
    const value = await client.readContract({ address, abi, functionName, args } as never);
    return typeof value === "string" && value.length <= 256 ? value : undefined;
  } catch { return undefined; }
}

export async function readErc20Asset(client: PublicClient, addressInput: string, ownerInput: string) {
  const address = getAddress(addressInput);
  const owner = getAddress(ownerInput);
  await requireContract(client, address);
  let decimals: number;
  let balance: bigint;
  try {
    [decimals, balance] = await Promise.all([
      client.readContract({ address, abi: openErc20Abi, functionName: "decimals" }).then(Number),
      client.readContract({ address, abi: openErc20Abi, functionName: "balanceOf", args: [owner] }),
    ]);
  } catch { throw new Error("Asset contract is not a valid ERC-20 token."); }
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 255) throw new Error("Asset contract returned invalid ERC-20 decimals.");
  const [name, symbol] = await Promise.all([optionalString(client, address, openErc20Abi, "name"), optionalString(client, address, openErc20Abi, "symbol")]);
  return { chainId: 4663, standard: "ERC-20" as const, address, name, symbol, decimals, balanceRaw: balance.toString() };
}

export async function readNftAsset(client: PublicClient, input: { standard: "ERC-721" | "ERC-1155"; collection: string; tokenId: bigint; owner: string }) {
  const collection = getAddress(input.collection);
  const owner = getAddress(input.owner);
  await requireContract(client, collection);
  if (input.standard === "ERC-721") {
    let currentOwner: Address;
    try { currentOwner = await client.readContract({ address: collection, abi: openErc721Abi, functionName: "ownerOf", args: [input.tokenId] }); }
    catch { throw new Error("Collection/token is not a readable ERC-721 asset."); }
    const [name, metadataUri] = await Promise.all([optionalString(client, collection, openErc721Abi, "name"), optionalString(client, collection, openErc721Abi, "tokenURI", [input.tokenId])]);
    return { chainId: 4663, standard: input.standard, collection, tokenId: input.tokenId.toString(), name, metadataUri, owned: currentOwner.toLowerCase() === owner.toLowerCase(), owner: currentOwner, quantityRaw: currentOwner.toLowerCase() === owner.toLowerCase() ? "1" : "0" };
  }
  let balance: bigint;
  try { balance = await client.readContract({ address: collection, abi: openErc1155Abi, functionName: "balanceOf", args: [owner, input.tokenId] }); }
  catch { throw new Error("Collection/token is not a readable ERC-1155 asset."); }
  const [name, metadataUri] = await Promise.all([optionalString(client, collection, openErc1155Abi, "name"), optionalString(client, collection, openErc1155Abi, "uri", [input.tokenId])]);
  return { chainId: 4663, standard: input.standard, collection, tokenId: input.tokenId.toString(), name, metadataUri, owned: balance > 0n, quantityRaw: balance.toString() };
}

type ExplorerItem = { token?: { address?: string; address_hash?: string; type?: string }; token_id?: string; id?: string | number; token_instance?: { id?: string }; token_address?: string; value?: string };
const MAX_DISCOVERY_BYTES = 1_000_000;
const MAX_PAGE_ITEMS = 250;
const MAX_CANDIDATES = 50;
async function boundedJson(response: Response): Promise<unknown> {
  const declared = Number(response.headers?.get?.("content-length") ?? 0);
  if (Number.isFinite(declared) && declared > MAX_DISCOVERY_BYTES) throw new Error("Blockscout asset discovery response is too large.");
  if (response.body?.getReader) {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_DISCOVERY_BYTES) { await reader.cancel(); throw new Error("Blockscout asset discovery response is too large."); }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return JSON.parse(new TextDecoder().decode(bytes));
  }
  return response.json();
}
async function candidates(initialUrl: string, fetcher: typeof fetch): Promise<ExplorerItem[]> {
  const items: ExplorerItem[] = [];
  let url = new URL(initialUrl);
  for (let page = 0; page < 20; page += 1) {
    const response = await fetcher(url.toString(), { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`Blockscout asset discovery unavailable (${response.status}).`);
    const body = await boundedJson(response) as { items?: ExplorerItem[]; next_page_params?: Record<string, string | number | null> | null } | ExplorerItem[];
    if (Array.isArray(body)) {
      if (body.length > MAX_PAGE_ITEMS) throw new Error("Blockscout asset discovery page exceeds the item limit.");
      return [...items, ...body].slice(0, MAX_CANDIDATES);
    }
    if (!Array.isArray(body.items)) throw new Error("Blockscout asset discovery returned an invalid response.");
    if (body.items.length > MAX_PAGE_ITEMS) throw new Error("Blockscout asset discovery page exceeds the item limit.");
    items.push(...body.items.slice(0, MAX_CANDIDATES - items.length));
    if (items.length >= MAX_CANDIDATES) return items;
    if (!body.next_page_params) return items;
    const pagination = Object.entries(body.next_page_params);
    if (pagination.length > 20 || pagination.some(([key, value]) => key.length > 128 || String(value ?? "").length > 256)) throw new Error("Blockscout pagination parameters exceed safety limits.");
    url = new URL(initialUrl);
    for (const [key, value] of pagination) if (value !== null) url.searchParams.set(key, String(value));
  }
  return items;
}

export async function discoverErc20Holdings(client: PublicClient, owner: string, fetcher: typeof fetch = fetch) {
  const account = getAddress(owner);
  const items = await candidates(`${EXPLORER}/api/v2/addresses/${account}/tokens?type=ERC-20`, fetcher);
  const addresses = [...new Set(items.map((item) => item.token?.address_hash ?? item.token?.address ?? item.token_address).filter((value): value is string => !!value))].slice(0, 50);
  const results = await Promise.all(addresses.map((address) => readErc20Asset(client, address, owner).catch(() => undefined)));
  return results.filter((item): item is NonNullable<typeof item> => !!item && BigInt(item.balanceRaw) > 0n);
}

export async function discoverNftHoldings(client: PublicClient, owner: string, fetcher: typeof fetch = fetch) {
  const account = getAddress(owner);
  const pages = await Promise.all(["ERC-721", "ERC-1155"].map(async (standard) => ({ standard: standard as "ERC-721" | "ERC-1155", items: await candidates(`${EXPLORER}/api/v2/addresses/${account}/nft?type=${standard}`, fetcher) })));
  const items = pages.flatMap(({ standard, items }) => items.map((item) => ({ standard, collection: item.token?.address_hash ?? item.token?.address ?? item.token_address, id: item.token_id ?? item.token_instance?.id ?? (item.id === undefined ? undefined : String(item.id)) }))).filter((item) => item.collection && /^\d+$/.test(item.id ?? "")).slice(0, 50);
  const results = await Promise.all(items.map((item) => readNftAsset(client, { standard: item.standard, collection: item.collection!, tokenId: BigInt(item.id!), owner }).catch(() => undefined)));
  return results.filter((item): item is NonNullable<typeof item> => !!item && item.owned);
}
