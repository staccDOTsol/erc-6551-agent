/*
 * HoodStreet Agent
 * Copyright 2026 hempmillionaire
 * Licensed under the Apache License, Version 2.0.
 * SPDX-License-Identifier: Apache-2.0
 */

import { DatabaseSync } from "node:sqlite";
import type { ThirdPartyMintRecord, ThirdPartyMintStore } from "../capabilities/nft/mint.js";

export class SqliteThirdPartyMintLedger implements ThirdPartyMintStore {
  private readonly db: DatabaseSync;
  constructor(path: string) {
    this.db = new DatabaseSync(path); this.db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;");
    this.db.exec(`CREATE TABLE IF NOT EXISTS third_party_mint_operations (id TEXT PRIMARY KEY,status TEXT NOT NULL,expires_at INTEGER NOT NULL,transaction_hash TEXT UNIQUE,payload TEXT NOT NULL,error TEXT)`);
  }
  create(record: ThirdPartyMintRecord) { this.db.prepare("INSERT INTO third_party_mint_operations(id,status,expires_at,transaction_hash,payload,error) VALUES(?,?,?,?,?,?)").run(record.id,record.status,record.expiresAt,record.transactionHash??null,JSON.stringify(record),record.error??null); }
  get(idOrHash: string): ThirdPartyMintRecord { const row=this.db.prepare("SELECT * FROM third_party_mint_operations WHERE id=? OR transaction_hash=?").get(idOrHash,idOrHash) as any; if(!row) throw new Error("Third-party mint operation not found."); const payload=JSON.parse(row.payload); return {...payload,id:row.id,status:row.status,transactionHash:row.transaction_hash??undefined,error:row.error??undefined}; }
  transition(id:string,expected:string[],status:string,patch:Partial<ThirdPartyMintRecord>={},notExpiredAt?:number) { const current=this.get(id); const next={...current,...patch,status}; const marks=expected.map(()=>"?").join(","); const guard=notExpiredAt===undefined?"":" AND expires_at>=?"; return this.db.prepare(`UPDATE third_party_mint_operations SET status=?,transaction_hash=?,payload=?,error=? WHERE id=? AND status IN (${marks})${guard}`).run(status,next.transactionHash??null,JSON.stringify(next),next.error??null,id,...expected,...(notExpiredAt===undefined?[]:[notExpiredAt])).changes===1; }
}
