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

import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/env.js";

describe("runtime modes", () => {
  it("allows read-only mode without a private key", () => {
    expect(loadConfig({ STONK_MODE: "readonly" }).mode).toBe("readonly");
  });
  it("ignores an inherited private key in read-only mode", () => {
    const config = loadConfig({ STONK_MODE: "readonly", STONK_OWNER_PRIVATE_KEY: `0x${"11".repeat(32)}` });
    expect(config.privateKey).toBeUndefined();
  });
  it("requires a private key in write mode", () => {
    expect(() => loadConfig({ STONK_MODE: "write" })).toThrow(/private key/i);
  });
  it("keeps automatic X posting disabled by default", () => {
    expect(loadConfig({ STONK_MODE: "readonly" }).autoPostToX).toBe(false);
  });
  it("keeps browser mint HTTP routes disabled by default", () => {
    expect(loadConfig({ STONK_MODE: "readonly" }).browserMintApiEnabled).toBe(false);
  });
  it("enables browser mint HTTP routes only through the explicit flag", () => {
    expect(loadConfig({ STONK_MODE: "readonly", HOODSTREET_BROWSER_MINT_API_ENABLED: "true" }).browserMintApiEnabled).toBe(true);
  });
  it("never imports or falls back to website Alchemy configuration", () => {
    const config = loadConfig({
      AGENT_ADAPTER: "ccff00",
      AGENT_MODE: "readonly",
      AGENT_RPC_URL: "https://agent-rpc.example",
      VITE_ALCHEMY_RPC_URL: "https://website-alchemy.example",
      ALCHEMY_API_KEY: "website-secret",
      NEXT_PUBLIC_ALCHEMY_RPC_URL: "https://website-alchemy-next.example",
    });
    expect(config.rpcUrl).toBe("https://agent-rpc.example");
    expect(JSON.stringify(config, (_key, value) => typeof value === "bigint" ? value.toString() : value)).not.toMatch(/alchemy|website-secret/i);
  });
  it("rejects invalid raw trade limits", () => {
    expect(() => loadConfig({ STONK_MODE: "readonly", STONK_MAX_RAW_AAPL: "1e9" })).toThrow();
  });
});
