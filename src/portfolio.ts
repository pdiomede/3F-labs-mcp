import { type Address, formatUnits } from "viem";
import { Decimal as D } from "decimal.js";
import { Api, batch, Problem } from "./api.js";
import { num, pct } from "./finance.js";
import { eq, iso } from "./catalog.js";
import { shares } from "./chain.js";
import type { positions } from "./schema.js";
import type { z } from "zod";
type Position = z.infer<typeof positions>["items"][number];
export function metrics(x: Position, lltv?: number | null) {
  const l = x.currentLtv;
  if (
    x.type !== "position" ||
    l == null ||
    l < 0 ||
    l >= 1 ||
    x.valueUsd == null ||
    x.valueUsd < 0
  )
    return null;
  const leverage = new D(1).div(new D(1).minus(l)),
    exposure = new D(x.valueUsd).mul(leverage);
  return {
    equityUsd: x.valueUsd,
    proportionalExposureUsd: num(exposure),
    proportionalDebtUsd: num(exposure.minus(x.valueUsd)),
    economicLeverage: num(leverage),
    lltvPct: lltv ? pct(lltv) : null,
    healthFactor: lltv && l ? num(new D(lltv).div(l)) : null,
    priceDropToLltvPct:
      lltv && l ? pct(new D(1).minus(new D(l).div(lltv))) : null,
    negativeCarry: x.currentApy == null ? null : x.currentApy < 0,
  };
}
export async function holdings(
  api: Api,
  c: number,
  w: Address,
  verify: boolean,
  includeBasis: boolean,
) {
  const [p, summary] = await Promise.all([
    api.positions(c, w),
    api.optional("Portfolio", () => api.portfolio(c, w)),
  ]);
  if (p.items.some((x) => x.chainId !== c))
    throw new Problem("Portfolio includes wrong network.");
  const pm = p.items.filter((x) => x.type === "position");
  const states = await batch([...new Set(pm.map((x) => x.assetSlug))], (s) =>
    api.optional("Risk limits", () => api.state(c, s)),
  );
  const vs = states.flatMap((s) => s?.vaults ?? []);
  const rows = await batch(pm, async (x) => {
    const v = vs.find((v) => x.vaultAddress && eq(v.address, x.vaultAddress));
    const history =
      includeBasis && v
        ? await api.optional("Position basis", () => api.basis(c, w, v.address))
        : null;
    const latest = history?.sort((a, b) => b.timestamp - a.timestamp)[0];
    const basis =
      latest && BigInt(latest.sharesRaw) === BigInt(x.balance)
        ? latest.basisUsd
        : null;
    const vault = x.vaultAddress;
    const onchain =
      verify && vault
        ? await api.optional("Share check", () => shares(api, c, w, vault))
        : null;
    return {
      apiPosition: x,
      metrics: metrics(x, v?.lltv),
      positionBasisUsd: basis ?? null,
      basisTimestamp: latest ? iso(latest.timestamp) : null,
      onchain: onchain
        ? {
            ...onchain,
            matchesIndexedBalance:
              BigInt(x.balance) === BigInt(onchain.balanceRaw),
          }
        : null,
    };
  });
  return {
    chainId: c,
    block: p.blockNumber,
    summary,
    positions: rows,
    intentReceipts: p.items.filter((x) => x.type === "intent"),
    note: "Use API account totals as reported. Do not add receipts again. Metrics estimate pooled allocation using current LTV. Basis is a matching share snapshot, not lifetime deposits.",
  };
}
export async function pending(api: Api, c: number, w: Address, key?: string) {
  const a = await api.assets(c);
  const existing = await api.optional("Additional assets", () =>
    api.positions(c, w),
  );
  const slugs = [
    ...new Set([
      ...a.items.map((x) => x.slug),
      ...(existing?.items.map((x) => x.assetSlug) ?? []),
    ]),
  ];
  const wanted = slugs.filter(
    (s) =>
      !key ||
      eq(key, s) ||
      a.items.some((x) => x.slug === s && eq(x.asset, key)),
  );
  if (key && !wanted.length) throw new Problem("Unknown asset on this chain.");
  const rows = await batch(wanted, async (s) =>
    api.optional("Intents " + s, async () => {
      const first = await api.intents(c, w, s, 1),
        items = [...first.items];
      for (let page = 2; items.length < first.total && page <= 4; page++) {
        const more = await api.intents(c, w, s, page);
        if (!more.items.length) break;
        items.push(...more.items);
      }
      if (items.length < first.total)
        api.warnings.add("Intent list incomplete for " + s);
      return items.filter((x) => x.assetSlug === s && BigInt(x.balance) > 0n);
    }),
  );
  if (rows.length && rows.every((r) => r == null))
    throw new Problem("Intent reads failed for every asset.");
  const intents = rows.flatMap((r) => r ?? []);
  if (intents.length > 40)
    api.warnings.add("Only first 40 balances expanded. Filter by asset.");
  const results = await batch(intents.slice(0, 40), async (i) => {
    const resolved = i.state === "resolved";
    const state = resolved
      ? await api.optional("Claim balances", () => api.intent(c, i.id))
      : null;
    const eligible =
      state &&
      state.onChainId === i.onChainId &&
      state.intentId === i.id &&
      BigInt(state.totalSupply) > 0n &&
      BigInt(i.balance) <= BigInt(state.totalSupply);
    return {
      id: i.id,
      onChainId: i.onChainId,
      asset: i.assetSlug,
      type: i.type,
      state: i.state,
      receiptRaw: i.balance,
      inputUnits: formatUnits(BigInt(i.balance), i.depositAsset.decimals),
      inputToken: i.depositAsset.symbol,
      createdAt: iso(i.createdAt),
      cutoff: iso(i.resolveStart),
      actualLock: null,
      estimatedCompletion: iso(i.estimatedCompletionAt),
      resolvedAt: iso(i.resolvedAt),
      intentTx: i.txHash ?? null,
      bridgeCostUsd: null,
      estimatedClaim: eligible
        ? state.balances.map((b) => ({
            token: b.token.symbol,
            address: b.token.address,
            amount: formatUnits(
              (BigInt(b.balance) * BigInt(i.balance)) /
                BigInt(state.totalSupply),
              b.token.decimals,
            ),
          }))
        : null,
    };
  });
  return {
    chainId: c,
    assetsScanned: wanted,
    results,
    note: "Nonzero receipts only. Claims estimated pro rata at sampled blocks and may include residual shares. Intent tx is not necessarily the wallet transaction.",
  };
}
