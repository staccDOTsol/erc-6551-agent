import type { Hash } from "viem";

interface SimulatingClient {
  simulateContract(request: unknown): Promise<{ request: unknown }>;
  estimateContractGas(request: unknown): Promise<bigint>;
}
interface WritingClient { writeContract(request: unknown): Promise<Hash> }

export async function simulateEstimateSend(
  publicClient: SimulatingClient,
  walletClient: WritingClient,
  request: unknown,
): Promise<{ transactionHash: Hash; estimatedGas: bigint }> {
  const simulation = await publicClient.simulateContract(request);
  const estimatedGas = await publicClient.estimateContractGas(simulation.request);
  const transactionHash = await walletClient.writeContract(simulation.request);
  return { transactionHash, estimatedGas };
}
