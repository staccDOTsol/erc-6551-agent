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

import { STONKBROKERS_DEPLOYMENT as D } from "../adapters/stonkbrokers/deployment.js";

export interface ConfirmedTradePost {
  tokenId: string;
  transactionHash: string;
  soldRaw: string;
  boughtRaw: string;
  soldSymbol: string;
  boughtSymbol: string;
}

type Fetcher = (input: string | URL | Request, init?: RequestInit) => Promise<{ ok: boolean; status: number; json(): Promise<unknown>; text(): Promise<string> }>;

export function formatConfirmedTradePost(trade: ConfirmedTradePost): string {
  return `StonkBroker #${trade.tokenId} traded ${trade.soldRaw} raw ${trade.soldSymbol} for ${trade.boughtRaw} raw ${trade.boughtSymbol} on Robinhood Chain.\n\n${D.explorerUrl}/tx/${trade.transactionHash}`;
}

export async function postTextToX(text: string, accessToken: string, fetcher: Fetcher = fetch): Promise<string> {
  const response = await fetcher("https://api.x.com/2/tweets", {
    method: "POST",
    headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
    body: JSON.stringify({ text }),
  });
  if (!response.ok) throw new Error(`X API rejected the post (${response.status}): ${(await response.text()).slice(0, 200)}`);
  const body = await response.json() as { data?: { id?: string } };
  if (!body.data?.id) throw new Error("X API returned no post ID.");
  return body.data.id;
}

export async function postConfirmedTrade(trade: ConfirmedTradePost, accessToken: string, fetcher: Fetcher = fetch): Promise<string> {
  return postTextToX(formatConfirmedTradePost(trade), accessToken, fetcher);
}
