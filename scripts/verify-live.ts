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

import { loadConfig } from "../src/env.js";
import { createApplication } from "../src/app.js";
import { json } from "../src/lib/json.js";

const adapter = process.env.AGENT_ADAPTER === "ccff00" ? "ccff00" : "stonkbrokers";
const tokenId = BigInt(process.argv[2] ?? (adapter === "ccff00" ? "9751" : "4444"));
const config = loadConfig({ ...process.env, AGENT_ADAPTER: adapter, AGENT_MODE: "readonly", STONK_STATE_PATH: ":memory:" });
const app = await createApplication(config);
const [wallet, assets] = await Promise.all([app.adapter.resolveAccount(tokenId), app.adapter.getAssets(tokenId)]);
process.stdout.write(`${json({ verifiedAt: new Date().toISOString(), chainId: await app.publicClient.getChainId(), adapter: app.adapter.id, mode: config.mode, wallet, assets })}\n`);
