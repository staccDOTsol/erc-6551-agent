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

const SECRET_KEY = /(private|secret|credential|authorization|bearer|access.?token|api.?key|signed)/i;

export function redactText(value: string): string {
  return value
    .replace(/Bearer\s+[A-Za-z0-9._~+\/-]+=*/gi, "Bearer [REDACTED]")
    .replace(/0x[0-9a-fA-F]{64}/g, "[REDACTED_32_BYTE_VALUE]")
    .replace(/([?&](?:key|token|secret|authorization)=[^&#\s]*)/gi, "[REDACTED_QUERY]")
    .replace(/(https?:\/\/)([^/@\s]+)@/gi, "$1[REDACTED]@");
}

export function redact(value: unknown, key = ""): unknown {
  if (SECRET_KEY.test(key)) return "[REDACTED]";
  if (typeof value === "string") return redactText(value);
  if (Array.isArray(value)) return value.map((item) => redact(item));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([childKey, child]) => [childKey, redact(child, childKey)]));
  return value;
}
