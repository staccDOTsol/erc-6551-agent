export function parseRawAmount(value: string, maximum: bigint): bigint {
  if (!/^[1-9]\d*$/.test(value)) {
    throw new Error("Amount must be a positive digits-only raw-unit string without leading zeroes.");
  }
  const amount = BigInt(value);
  if (amount > maximum) throw new Error("Amount exceeds the configured raw-unit maximum.");
  return amount;
}

export function parseRawLimit(value: string): bigint {
  if (!/^[1-9]\d*$/.test(value)) throw new Error("Raw-unit limit must be a positive digits-only string.");
  return BigInt(value);
}
