import { z } from "zod";
export const addr = z.string().regex(/^0x[0-9a-fA-F]{40}$/);
export const slug = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,80}$/);
export const chain = z.number().int().positive();
export const raw = z.string().regex(/^\d{1,78}$/);
const n = z.number().nullish(),
  str = z.string().max(500).nullish();
const stamp = z.number().int().nonnegative().max(253402300799).nullish();
const id = z.union([raw, z.number().int().nonnegative()]).transform(String);
const base = { chainId: chain, blockNumber: id };
const integration = z.object({ id: slug, label: z.string() }).nullish();
export const registry = z.object({
  schemaVersion: z.literal(1),
  generatedAt: z.string(),
  networks: z.array(
    z.object({
      id: slug,
      chainId: chain,
      label: z.string(),
      status: z.string(),
    }),
  ),
  contracts: z.array(
    z.object({
      chainId: chain,
      address: addr,
      kind: z.string(),
      layer: z.string(),
      label: z.string(),
      integration,
      leverage: str,
      borrowPosition: addr.nullish(),
      symbol: str,
    }),
  ),
  markets: z.array(
    z.object({
      chainId: chain,
      id: z.string(),
      integration,
      label: z.string(),
    }),
  ),
});
export type Registry = z.infer<typeof registry>;
export const asset = z.object({
  slug,
  brand: str,
  asset: z.string(),
  categories: z.array(z.string()).nullish(),
  active: z.boolean(),
  description: z.string().max(12000).nullish(),
  rwaType: str,
  settlement: str,
  settlementDelay: str,
  withdrawSettlement: str,
  maxApy: n,
  baseApy: n,
  borrowRate: n,
  maxLeverage: n,
  exposure: n,
  totalMarketSize: n,
  lltv: n,
  liquidationBonus: n,
  safeLtv: n,
});
export type Asset = z.infer<typeof asset>;
export const assets = z.object({ ...base, items: z.array(asset).max(100) });
const token = z.object({
  address: addr,
  symbol: z.string().max(100),
  decimals: z.number().int().min(0).max(77),
  usdPrice: n,
});
const holding = z.object({ token, balance: raw });
const action = z.enum(["deposit", "withdraw"]);
const intentCore = {
  onChainId: id,
  type: action,
  depositAsset: token,
  targetAsset: token,
  depositCap: raw.nullish(),
  totalSupply: raw,
  resolveStart: stamp,
};
export const openIntent = z.object({
  ...intentCore,
  estimatedResolveAt: stamp,
  depositThreshold: raw.nullish(),
  nextPotentialLockAt: stamp,
});
const breakdown = z.record(z.string(), z.object({ value: n })).nullish();
export const vault = z.object({
  address: addr,
  name: z.string(),
  active: z.boolean(),
  leverage: z.number().positive(),
  shareDecimals: z.number().int(),
  pricePerShare: n,
  managementFeeRate: n,
  performanceFeeRate: n,
  currentApy: n,
  apyBreakdown: breakdown,
  realizedApy30d: n,
  exposure: n,
  deposits: n,
  lltv: n,
  safeLtv: n,
  openIntents: z.array(openIntent),
});
export type Vault = z.infer<typeof vault>;
export const assetState = z.object({
  ...base,
  slug,
  vaults: z.array(vault).max(150),
  exposure: n,
  deposits: n,
  maxApy: n,
  baseApy: n,
  borrowRate: n,
});
export const vaultState = z.object({
  ...base,
  collateral: holding.nullish(),
  debt: holding.nullish(),
  totalSupply: raw,
  oraclePrice: z.object({ value: z.string(), label: z.string() }).nullish(),
  targetLeverage: n,
  targetLtv: n,
  currentLtv: n,
  currentLeverage: n,
});
export const bridge = z.array(
  z.object({
    timestamp: z.number().int().nonnegative().max(253402300799),
    direction: z.enum(["subscription", "redemption"]).nullable(),
    amount: z.number().nonnegative(),
    fee: z.number().nonnegative().nullable(),
    auctions: z.number().int().nonnegative(),
  }),
);
export type Costs = z.infer<typeof bridge>;
export const history = z.array(
  z.object({
    timestamp: z.number(),
    pricePerShare: n,
    deposits: n,
    debt: n,
    exposure: n,
    ltv: n,
    leverage: n,
    borrowRate: n,
  }),
);
export const positions = z.object({
  ...base,
  items: z.array(
    z.object({
      type: z.enum(["position", "intent"]),
      chainId: chain,
      assetSlug: slug,
      displayName: str,
      balance: raw,
      valueUsd: n,
      vaultAddress: addr.nullish(),
      leverage: n,
      currentApy: n,
      managementFeeRate: n,
      performanceFeeRate: n,
      currentLtv: n,
      targetLtv: n,
      assetApy30d: n,
      borrowCost30d: n,
      totalExposureUsd: n,
      allocationPct: n,
      positionPnlUsd: n,
      positionPnlPct: n,
      earningsChange24hUsd: n,
      intentId: id.nullish(),
      intentType: action.nullish(),
      state: str,
      settlementTime: stamp,
      resolveStart: stamp,
      targetLeverage: n,
    }),
  ),
});
const summary = z
  .object({
    value: n,
    earnings: n,
    feeRebates: n,
    realizedEarnings: n,
    currentApy: n,
    moneyWeightedApy: n,
    accuracy: str,
  })
  .nullish();
export const portfolio = z.object({ leverage: summary, lending: summary });
export const basis = z.array(
  z.object({
    timestamp: z.number(),
    sharesRaw: raw,
    valueUsd: n,
    pnlUsd: n,
    basisUsd: n,
  }),
);
export const intents = z.object({
  ...base,
  total: z.number().int(),
  items: z.array(
    z.object({
      ...intentCore,
      id,
      assetSlug: slug,
      state: z.string(),
      txHash: str,
      createdAt: stamp,
      resolvedAt: stamp,
      estimatedCompletionAt: stamp,
      balance: raw,
    }),
  ),
});
export const intentState = z.object({
  ...base,
  intentId: id,
  onChainId: id,
  totalSupply: raw,
  balances: z.array(holding),
});
export const protocol = z.object({
  morpho: addr,
  facility: addr,
  pmFactory: addr,
  bpFactory: addr,
});
