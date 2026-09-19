/*
 * HoodStreet Agent
 * Copyright 2026 hempmillionaire
 * Licensed under the Apache License, Version 2.0.
 * SPDX-License-Identifier: Apache-2.0
 */

import { DatabaseSync } from "node:sqlite";
import type { WalletOperationRecord, WalletOperationStore } from "../capabilities/ccff00/wallet.js";

export class SqliteWalletOperationLedger implements WalletOperationStore {
  private readonly db: DatabaseSync;
  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;");
    this.db.exec(`CREATE TABLE IF NOT EXISTS wallet_operations (
      id TEXT PRIMARY KEY, status TEXT NOT NULL, expires_at INTEGER NOT NULL,
      transaction_hash TEXT UNIQUE, payload TEXT NOT NULL, error TEXT
    )`);
  }
  create(record: WalletOperationRecord): void {
    this.db.prepare("INSERT INTO wallet_operations(id,status,expires_at,transaction_hash,payload,error) VALUES(?,?,?,?,?,?)")
      .run(record.id, record.status, record.expiresAt, record.transactionHash ?? null, JSON.stringify(record), record.error ?? null);
  }
  get(idOrHash: string): WalletOperationRecord {
    const row = this.db.prepare("SELECT id,status,transaction_hash,payload,error FROM wallet_operations WHERE id=? OR transaction_hash=?").get(idOrHash, idOrHash) as any;
    if (!row) throw new Error("Wallet operation not found.");
    const payload = JSON.parse(row.payload) as WalletOperationRecord;
    return { ...payload, id: row.id, status: row.status, transactionHash: row.transaction_hash ?? undefined, error: row.error ?? undefined };
  }
  transition(id: string, expected: string[], status: string, patch: Partial<WalletOperationRecord> = {}, notExpiredAt?: number): boolean {
    const current = this.get(id);
    const next = { ...current, ...patch, status };
    const placeholders = expected.map(() => "?").join(",");
    const expiryGuard = notExpiredAt === undefined ? "" : " AND expires_at>=?";
    const params = [status, next.transactionHash ?? null, JSON.stringify(next), next.error ?? null, id, ...expected, ...(notExpiredAt === undefined ? [] : [notExpiredAt])];
    return this.db.prepare(`UPDATE wallet_operations SET status=?,transaction_hash=?,payload=?,error=? WHERE id=? AND status IN (${placeholders})${expiryGuard}`)
      .run(...params).changes === 1;
  }
}
