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

import { redactText } from "./redact.js";

export function json(value: unknown): string {
  return JSON.stringify(value, (_key, item) => typeof item === "bigint" ? item.toString() : item, 2);
}

export function toolResult(value: unknown) {
  return { content: [{ type: "text" as const, text: json(value) }] };
}

export function toolError(error: unknown) {
  const message = redactText(error instanceof Error ? error.message : "Unknown error");
  return { isError: true, content: [{ type: "text" as const, text: json({ error: message }) }] };
}
