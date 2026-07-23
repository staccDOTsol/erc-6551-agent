import type { AuthorizedWallet, ValidatedCapabilityCall } from "../wallets/types.js";

export interface ValidatedCapabilityOperation<Result = unknown> {
  capability: string;
  wallet: AuthorizedWallet;
  call: ValidatedCapabilityCall;
  intent: Record<string, unknown>;
  verify?: () => Promise<Result>;
}

export interface WalletCapability<Input, Prepared, Result> {
  readonly id: string;
  prepare(input: Input): Promise<Prepared>;
  simulate(operationId: string): Promise<unknown>;
  execute(operationId: string): Promise<Result>;
}
