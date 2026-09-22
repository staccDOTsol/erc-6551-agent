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

import { decodeFunctionData, type Address, type Hex, type PublicClient } from "viem";
import { loadConfig } from "../src/env.js";
import { createApplication } from "../src/app.js";
import { json } from "../src/lib/json.js";
import { CCFF00_DEPLOYMENT } from "../src/adapters/ccff00/deployment.js";
import { STONKBROKERS_DEPLOYMENT } from "../src/adapters/stonkbrokers/deployment.js";
import { lifiSwapAbi } from "../src/adapters/ccff00/abis.js";

interface PinnedRoute { readonly name: string; readonly target: Address; readonly selector: Hex }
interface Deployment {
  readonly chainId: number;
  readonly lifiDiamond: Address;
  readonly approvedNestedRoutes: readonly PinnedRoute[];
  readonly assets: readonly { readonly symbol: string; readonly address: Address; readonly decimals: number }[];
}

const same = (a?: string, b?: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

/**
 * Detects drift between the pinned nested route targets and the route LI.FI actually returns today.
 * A redeployed aggregator contract keeps its selector, so every quote fails closed at runtime with
 * "Unknown nested target or spender." while every unit test and every onchain pin still passes.
 * Reports; never throws, so an unreachable aggregator cannot fail an otherwise healthy verification.
 */
async function verifyRoutePins(deployment: Deployment, client: PublicClient, tba: Address) {
  const pinned = deployment.approvedNestedRoutes.map((route) => ({ ...route, deployed: false as boolean }));
  for (const route of pinned) {
    const code = await client.getCode({ address: route.target });
    route.deployed = !!code && code !== "0x";
  }
  const tradable = deployment.assets.filter((asset) => !same(asset.address, (deployment as { token?: Address }).token));
  const [sell, buy] = tradable;
  if (!sell || !buy) return { status: "skipped", reason: "Adapter has no tradable asset pair to probe.", pinned };
  const params = new URLSearchParams({
    fromChain: String(deployment.chainId), toChain: String(deployment.chainId),
    fromToken: sell.address, toToken: buy.address, fromAmount: "1000000000000",
    fromAddress: tba, toAddress: tba, slippage: "0.01", allowExchanges: "fly",
  });
  let quote: { transactionRequest?: { to?: string; data?: Hex } };
  try {
    const response = await fetch(`https://li.quest/v1/quote?${params}`);
    if (!response.ok) return { status: "unavailable", reason: `LI.FI quote returned ${response.status}.`, pinned };
    quote = await response.json() as typeof quote;
  } catch (error) {
    return { status: "unavailable", reason: error instanceof Error ? error.message : "LI.FI quote request failed.", pinned };
  }
  if (!same(quote.transactionRequest?.to, deployment.lifiDiamond)) return { status: "drifted", reason: "Live route router is not the pinned LI.FI diamond.", observedRouter: quote.transactionRequest?.to, pinned };
  let live: readonly { callTo: Address; approveTo: Address; callData: Hex }[];
  try {
    const decoded = decodeFunctionData({ abi: lifiSwapAbi, data: quote.transactionRequest!.data! });
    live = decoded.args[5] as typeof live;
  } catch { return { status: "unavailable", reason: "Live route data could not be decoded with the reviewed ABI.", pinned }; }
  const observed = live.map((step) => ({ callTo: step.callTo, approveTo: step.approveTo, selector: step.callData.slice(0, 10).toLowerCase() as Hex }));
  const drift = observed.filter((step) => !deployment.approvedNestedRoutes.some((route) => same(route.selector, step.selector) && same(route.target, step.callTo) && same(route.target, step.approveTo)));
  return { status: drift.length ? "drifted" : "ok", probe: { sell: sell.symbol, buy: buy.symbol }, observed, drift, pinned };
}

const adapter = process.env.AGENT_ADAPTER === "ccff00" ? "ccff00" : "stonkbrokers";
const tokenId = BigInt(process.argv[2] ?? (adapter === "ccff00" ? "9751" : "4444"));
const config = loadConfig({ ...process.env, AGENT_ADAPTER: adapter, AGENT_MODE: "readonly", STONK_STATE_PATH: ":memory:" });
const app = await createApplication(config);
const [wallet, assets] = await Promise.all([app.adapter.resolveAccount(tokenId), app.adapter.getAssets(tokenId)]);
const deployment = (adapter === "ccff00" ? CCFF00_DEPLOYMENT : STONKBROKERS_DEPLOYMENT) as unknown as Deployment;
const routePins = await verifyRoutePins(deployment, app.publicClient, wallet.canonicalTba);
process.stdout.write(`${json({ verifiedAt: new Date().toISOString(), chainId: await app.publicClient.getChainId(), adapter: app.adapter.id, mode: config.mode, wallet, assets, routePins })}\n`);
if (routePins.status === "drifted") process.exitCode = 1;
