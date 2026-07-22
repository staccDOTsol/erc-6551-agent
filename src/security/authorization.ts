export function assertSignerOwnsNft(owner: string, signer: string): void {
  if (owner.toLowerCase() !== signer.toLowerCase()) {
    throw new Error("Dedicated signer is not the current NFT owner.");
  }
}

export function assertWriteMode(mode: "readonly" | "write"): void {
  if (mode !== "write") throw new Error("Transaction execution is disabled in read-only mode.");
}
