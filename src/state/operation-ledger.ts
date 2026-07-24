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

import { DatabaseSync } from "node:sqlite";
import type { MintOperationRecord, MintOperationStore } from "../capabilities/ccff00/mint.js";

export class SqliteOperationLedger implements MintOperationStore {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS operations (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        status TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        transaction_hash TEXT UNIQUE,
        payload TEXT NOT NULL,
        error TEXT
      );
    `);
  }

  create(record: MintOperationRecord): void {
    this.db.prepare("INSERT INTO operations(id,kind,status,expires_at,transaction_hash,payload,error) VALUES(?,?,?,?,?,?,?)")
      .run(record.id, "ccff00.mint", record.status, record.expiresAt, record.transactionHash ?? null, JSON.stringify(record), record.error ?? null);
  }

  get(idOrHash: string): MintOperationRecord {
    const row = this.db.prepare("SELECT id,status,transaction_hash,payload,error FROM operations WHERE id=? OR transaction_hash=?")
      .get(idOrHash, idOrHash) as { id: string; status: string; transaction_hash?: string; payload: string; error?: string } | undefined;
    if (!row) throw new Error("Operation not found.");
    const payload = JSON.parse(row.payload) as MintOperationRecord;
    return { ...payload, id: row.id, status: row.status, transactionHash: (row.transaction_hash ?? undefined) as MintOperationRecord["transactionHash"], error: row.error ?? undefined };
  }

  update(id: string, patch: Partial<MintOperationRecord>): void {
    const current = this.get(id);
    const next = { ...current, ...patch };
    const result = this.db.prepare("UPDATE operations SET status=?,transaction_hash=?,payload=?,error=? WHERE id=?")
      .run(next.status, next.transactionHash ?? null, JSON.stringify(next), next.error ?? null, id);
    if (result.changes !== 1) throw new Error("Operation update failed.");
  }

  transition(id: string, expected: string[], nextStatus: string, patch: Partial<MintOperationRecord> = {}): boolean {
    if (expected.length === 0) throw new Error("Expected operation states are required.");
    const current = this.get(id);
    const next = { ...current, ...patch, status: nextStatus };
    const placeholders = expected.map(() => "?").join(",");
    const result = this.db.prepare(`UPDATE operations SET status=?,transaction_hash=?,payload=?,error=? WHERE id=? AND status IN (${placeholders})`)
      .run(nextStatus, next.transactionHash ?? null, JSON.stringify(next), next.error ?? null, id, ...expected);
    return result.changes === 1;
  }

  pruneExpired(now = Date.now()): number {
    return Number(this.db.prepare("DELETE FROM operations WHERE expires_at < ? AND transaction_hash IS NULL AND status IN ('prepared','simulating','simulated','failed')").run(now).changes);
  }

  claim(id: string): boolean {
    return this.transition(id, ["simulated"], "executing");
  }
}
