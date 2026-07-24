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

import { z } from "zod";
import { parseRawLimit } from "./security/amounts.js";

const schema = z.object({
  AGENT_ADAPTER: z.enum(["stonkbrokers", "ccff00"]).default("stonkbrokers"),
  AGENT_MODE: z.enum(["readonly", "write"]).optional(),
  AGENT_RPC_URL: z.string().url().optional(),
  AGENT_OWNER_PRIVATE_KEY: z.string().regex(/^0x[0-9a-fA-F]{64}$/).optional(),
  STONK_MODE: z.enum(["readonly", "write"]).default("readonly"),
  STONK_RPC_URL: z.string().url().default("https://rpc.mainnet.chain.robinhood.com"),
  STONK_OWNER_PRIVATE_KEY: z.string().regex(/^0x[0-9a-fA-F]{64}$/).optional(),
  STONK_MAX_RAW_AAPL: z.string().default("1000000000000"),
  STONK_MAX_RAW_AMZN: z.string().default("1000000000000"),
  STONK_MAX_RAW_NVDA: z.string().default("1000000000000"),
  CCFF00_MAX_RAW: z.string().default("1000000000000000000"),
  STONK_MAX_SLIPPAGE_BPS: z.coerce.number().int().min(1).max(500).default(100),
  STONK_CONFIRMATIONS: z.coerce.number().int().min(1).max(64).default(2),
  STONK_ALLOWED_NESTED_TARGETS: z.string().default(""),
  STONK_ALLOWED_NESTED_SELECTORS: z.string().default(""),
  STONK_STATE_PATH: z.string().default("./erc-6551-agent.sqlite"),
  AUTO_POST_TO_X: z.enum(["true", "false"]).default("false"),
  X_USER_ACCESS_TOKEN: z.string().min(1).optional(),
  MCP_HTTP_AUTH_TOKEN: z.string().min(32).optional(),
  HOODSTREET_WEB_ORIGINS: z.string().default("https://hoodstreet.capital"),
  HOODSTREET_BROWSER_MINT_API_ENABLED: z.enum(["true", "false"]).default("false"),
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
});

function csv(value: string): Set<string> { return new Set(value.split(",").map((v) => v.trim().toLowerCase()).filter(Boolean)); }

export interface AgentConfig {
  adapter?: "stonkbrokers" | "ccff00";
  mode: "readonly" | "write";
  rpcUrl: string;
  privateKey?: `0x${string}`;
  maxRaw: Record<string, bigint>;
  maxSlippageBps: number;
  confirmations: number;
  allowedNestedTargets: Set<string>;
  allowedNestedSelectors: Set<string>;
  statePath: string;
  autoPostToX: boolean;
  xAccessToken?: string;
  httpAuthToken?: string;
  webOrigins: Set<string>;
  browserMintApiEnabled: boolean;
  port: number;
}

export function loadConfig(input: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env): AgentConfig {
  const parsed = schema.parse(input);
  const mode = parsed.AGENT_MODE ?? parsed.STONK_MODE;
  const privateKey = parsed.AGENT_OWNER_PRIVATE_KEY ?? parsed.STONK_OWNER_PRIVATE_KEY;
  if (mode === "write" && !privateKey) throw new Error("Owner private key is required in write mode.");
  if (parsed.AUTO_POST_TO_X === "true" && (!parsed.X_USER_ACCESS_TOKEN || mode !== "write")) throw new Error("Automatic X posting requires write mode and X user credentials.");
  return {
    adapter: parsed.AGENT_ADAPTER,
    mode,
    rpcUrl: parsed.AGENT_RPC_URL ?? parsed.STONK_RPC_URL,
    privateKey: mode === "write" ? privateKey as `0x${string}` : undefined,
    maxRaw: { CCFF00: parseRawLimit(parsed.CCFF00_MAX_RAW), AAPL: parseRawLimit(parsed.STONK_MAX_RAW_AAPL), AMZN: parseRawLimit(parsed.STONK_MAX_RAW_AMZN), NVDA: parseRawLimit(parsed.STONK_MAX_RAW_NVDA) },
    maxSlippageBps: parsed.STONK_MAX_SLIPPAGE_BPS,
    confirmations: parsed.STONK_CONFIRMATIONS,
    allowedNestedTargets: csv(parsed.STONK_ALLOWED_NESTED_TARGETS),
    allowedNestedSelectors: csv(parsed.STONK_ALLOWED_NESTED_SELECTORS),
    statePath: parsed.STONK_STATE_PATH,
    autoPostToX: parsed.AUTO_POST_TO_X === "true",
    xAccessToken: parsed.X_USER_ACCESS_TOKEN,
    httpAuthToken: parsed.MCP_HTTP_AUTH_TOKEN,
    webOrigins: new Set(parsed.HOODSTREET_WEB_ORIGINS.split(",").map((value) => value.trim()).filter(Boolean)),
    browserMintApiEnabled: parsed.HOODSTREET_BROWSER_MINT_API_ENABLED === "true",
    port: parsed.PORT,
  };
}
