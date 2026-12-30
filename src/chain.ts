import {
  createPublicClient,
  http,
  erc20Abi,
  getAddress,
  isAddress,
  type Address,
} from "viem";
import { mainnet } from "viem/chains";
import { normalize } from "viem/ens";
import { Problem, type Api } from "./api.js";

function rpc(c: number) {
  const url = process.env["RPC_" + c];
  if (!url || new URL(url).protocol !== "https:")
    throw new Problem("Set a trusted HTTPS RPC_" + c + " to enable this read.");
  return createPublicClient({
    chain: c === 1 ? mainnet : undefined,
    ccipRead: false,
    transport: http(url, {
      timeout: 6500,
      retryCount: 1,
      fetchOptions: { redirect: "error" },
    }),
  });
}
async function checked(c: number) {
  const client = rpc(c);
  if ((await client.getChainId()) !== c)
    throw new Problem("RPC chain mismatch.");
  return client;
}
export async function wallet(api: Api, name: string): Promise<Address> {
  if (/^0x[0-9a-f]{40}$/i.test(name)) {
    // Single-case input carries no EIP-55 checksum. Mixed case must match it.
    const hex = name.slice(2);
    if (hex !== hex.toUpperCase() && !isAddress(name))
      throw new Problem("Address checksum mismatch. Check for typos.");
    return getAddress(name.toLowerCase());
  }
  try {
    const client = await checked(1);
    const address = await client.getEnsAddress({ name: normalize(name) });
    api.sources.push({
      chainId: 1,
      source: "RPC_1 ENS",
      fetchedAt: new Date().toISOString(),
      block: null,
      cached: false,
    });
    if (address) return address;
  } catch (e) {
    if (e instanceof Problem) throw e;
  }
  throw new Problem(
    "Could not resolve ENS via RPC_1. Supply a public EVM address instead.",
  );
}
export async function shares(
  api: Api,
  c: number,
  account: Address,
  vault: string,
) {
  const client = await checked(c);
  const blockNumber = await client.getBlockNumber(),
    address = getAddress(vault);
  const params = { address, blockNumber, abi: erc20Abi };
  const [balance, total] = await Promise.all([
    client.readContract({
      ...params,
      functionName: "balanceOf",
      args: [account],
    }),
    client.readContract({ ...params, functionName: "totalSupply" }),
  ]);
  api.sources.push({
    source: "RPC_" + c + " ERC20",
    block: String(blockNumber),
    chainId: c,
    fetchedAt: new Date().toISOString(),
    cached: false,
  });
  return {
    block: String(blockNumber),
    balanceRaw: String(balance),
    supplyRaw: String(total),
  };
}
