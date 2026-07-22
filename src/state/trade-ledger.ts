import { DatabaseSync } from "node:sqlite";

export interface QuoteRecord { id: string; tokenId: string; payload: unknown; expiresAt: number }
export interface TradeRecord {
  id: string;
  quoteId: string;
  tokenId: string;
  status: string;
  transactionHash?: string;
  details?: Record<string, string>;
  xStatus: string;
  xPostId?: string;
  error?: string;
}

export class SqliteTradeLedger {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS quotes (id TEXT PRIMARY KEY, token_id TEXT NOT NULL, payload TEXT NOT NULL, expires_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS trades (
        id TEXT PRIMARY KEY, quote_id TEXT NOT NULL, token_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'created', transaction_hash TEXT UNIQUE,
        details TEXT, x_status TEXT NOT NULL DEFAULT 'not_posted', x_post_id TEXT, error TEXT
      );
      CREATE TABLE IF NOT EXISTS transaction_steps (
        trade_id TEXT NOT NULL, step TEXT NOT NULL, transaction_hash TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL DEFAULT 'submitted', PRIMARY KEY(trade_id, step)
      );
    `);
  }

  saveQuote(record: QuoteRecord): void {
    this.db.prepare("INSERT INTO quotes(id,token_id,payload,expires_at) VALUES(?,?,?,?)").run(record.id, record.tokenId, JSON.stringify(record.payload), record.expiresAt);
  }

  getFreshQuote(id: string, now = Date.now()): QuoteRecord {
    const row = this.db.prepare("SELECT id,token_id,payload,expires_at FROM quotes WHERE id=?").get(id) as { id: string; token_id: string; payload: string; expires_at: number } | undefined;
    if (!row) throw new Error("Quote not found.");
    if (now > row.expires_at) throw new Error("Quote expired.");
    return { id: row.id, tokenId: row.token_id, payload: JSON.parse(row.payload), expiresAt: row.expires_at };
  }

  createTrade(record: { id: string; quoteId: string; tokenId: string }): void {
    this.db.prepare("INSERT OR IGNORE INTO trades(id,quote_id,token_id) VALUES(?,?,?)").run(record.id, record.quoteId, record.tokenId);
  }

  recordStepSubmitted(tradeId: string, step: string, transactionHash: string): void {
    this.db.prepare("INSERT INTO transaction_steps(trade_id,step,transaction_hash) VALUES(?,?,?)").run(tradeId, step, transactionHash);
  }

  markStepConfirmed(tradeId: string, step: string): void {
    this.db.prepare("UPDATE transaction_steps SET status='confirmed' WHERE trade_id=? AND step=?").run(tradeId, step);
  }

  getSteps(tradeId: string): Array<{ step: string; transactionHash: string; status: string }> {
    return (this.db.prepare("SELECT step,transaction_hash,status FROM transaction_steps WHERE trade_id=? ORDER BY rowid").all(tradeId) as Array<{ step: string; transaction_hash: string; status: string }>).map((row) => ({ step: row.step, transactionHash: row.transaction_hash, status: row.status }));
  }

  claimExecution(id: string): boolean {
    return this.db.prepare("UPDATE trades SET status='executing' WHERE id=? AND status='created' AND transaction_hash IS NULL").run(id).changes === 1;
  }

  markSubmitted(id: string, transactionHash: string): void {
    const result = this.db.prepare("UPDATE trades SET status='submitted', transaction_hash=? WHERE id=? AND status='executing'").run(transactionHash, id);
    if (result.changes !== 1) throw new Error("Trade is not in an executable state.");
  }

  markConfirmed(id: string): void {
    this.db.prepare("UPDATE trades SET status='confirmed' WHERE id=? AND status='submitted'").run(id);
  }

  markVerificationFailed(id: string, error: string): void {
    this.db.prepare("UPDATE trades SET status='verification_failed', error=? WHERE id=? AND transaction_hash IS NOT NULL AND status IN ('submitted','confirmed')").run(error, id);
  }

  markBalanceVerified(id: string, details: Record<string, string>): void {
    const result = this.db.prepare("UPDATE trades SET status='balance_verified', transaction_hash=?, details=? WHERE id=? AND status IN ('executing','submitted','confirmed')").run(details.transactionHash, JSON.stringify(details), id);
    if (result.changes !== 1) throw new Error("Trade cannot be marked balance-verified from its current state.");
  }

  markApprovalConfirmationUnknown(id: string, error: string): void {
    this.db.prepare("UPDATE trades SET status='approval_confirmation_unknown', error=? WHERE id=? AND transaction_hash IS NULL AND status='executing'").run(error, id);
  }

  markApprovalReconciliationRequired(id: string): void {
    this.db.prepare("UPDATE trades SET status='approval_reconciliation_required' WHERE id=? AND status='approval_confirmation_unknown'").run(id);
  }

  markSubmissionUnknown(id: string, error: string): void {
    this.db.prepare("UPDATE trades SET status='submission_unknown', error=? WHERE id=? AND transaction_hash IS NULL AND status='executing'").run(error, id);
  }

  markCleanupRequired(id: string, error: string): void {
    this.db.prepare("UPDATE trades SET status='approval_cleanup_required', error=? WHERE id=? AND transaction_hash IS NULL").run(error, id);
  }

  markFailed(id: string, error: string): void {
    this.db.prepare("UPDATE trades SET status='failed', error=? WHERE id=? AND transaction_hash IS NULL AND status='executing'").run(error, id);
  }

  claimXPost(id: string): boolean {
    return this.db.prepare("UPDATE trades SET x_status='posting' WHERE id=? AND status='balance_verified' AND x_status='not_posted'").run(id).changes === 1;
  }

  markXPosted(id: string, postId: string): void {
    this.db.prepare("UPDATE trades SET x_status='posted', x_post_id=? WHERE id=? AND x_status='posting'").run(postId, id);
  }

  markXFailed(id: string, error: string): void {
    this.db.prepare("UPDATE trades SET x_status='failed', error=? WHERE id=? AND x_status='posting'").run(error, id);
  }

  getTrade(id: string): TradeRecord {
    const row = this.db.prepare("SELECT * FROM trades WHERE id=? OR transaction_hash=?").get(id, id) as Record<string, unknown> | undefined;
    if (!row) throw new Error("Trade not found.");
    return {
      id: row.id as string,
      quoteId: row.quote_id as string,
      tokenId: row.token_id as string,
      status: row.status as string,
      transactionHash: row.transaction_hash as string | undefined,
      details: row.details ? JSON.parse(row.details as string) : undefined,
      xStatus: row.x_status as string,
      xPostId: row.x_post_id as string | undefined,
      error: row.error as string | undefined,
    };
  }
}
