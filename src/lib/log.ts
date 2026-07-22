import { redact } from "./redact.js";

export function log(event: string, fields: Record<string, unknown> = {}): void {
  process.stderr.write(`${JSON.stringify({ time: new Date().toISOString(), event, ...(redact(fields) as Record<string, unknown>) })}\n`);
}
