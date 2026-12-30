import { Decimal as D } from "decimal.js";
import { formatUnits } from "viem";
import { Api, batch, Problem } from "./api.js";
import { num, pct } from "./finance.js";
import type { Asset, Registry, Vault } from "./schema.js";

export const iso = (sec?: number | null) =>
  sec == null ? null : new Date(sec * 1000).toISOString();
export const eq = (x: string, y: string) => x.toLowerCase() === y.toLowerCase();
export const tier = (v: Vault) =>
  new D(v.leverage).toDecimalPlaces(3).toNumber();
export const percent = (x?: number | null) => (x == null ? null : pct(x));
export type Selector = { chainId: number; asset: string; leverage: number };
export type Entry = { c: number; a: Asset; v: Vault; r: Registry | null };
export function identify(list: Asset[], key: string) {
  const found = list.filter((a) => eq(a.slug, key) || eq(a.asset, key));
  if (found.length !== 1)
    throw new Problem("Use a unique asset slug from list_vaults.");
  return found[0];
}
export async function selection(api: Api, p: Selector) {
  const c = p.chainId;
  const a = identify((await api.assets(c)).items, p.asset);
  const vs = (await api.state(c, a.slug)).vaults.filter(
    (v) => Math.abs(tier(v) - p.leverage) < 0.00005,
  );
  const v = vs.find((v) => v.active) ?? vs[0];
  if (!v || vs.filter((v) => v.active).length > 1)
    throw new Problem(
      "No unique matching tier. Use list_vaults or an explicit offline model.",
    );
  if (!v.active || !a.active)
    api.warnings.add("Inactive vault. This is not a deposit opportunity.");
  return { a, v, c };
}
function linked({ r, c, v }: Entry) {
  const pm = r?.contracts.find(
    (m) =>
      m.chainId === c &&
      m.kind === "PositionManager" &&
      m.layer === "proxy" &&
      eq(m.address, v.address),
  );
  return {
    registryMatched: Boolean(pm),
    positionManager: pm?.label ?? null,
    borrowPosition: pm?.borrowPosition ?? null,
    markets: pm?.integration
      ? r?.markets.filter(
          (m) => m.chainId === c && m.integration?.id === pm.integration?.id,
        )
      : null,
  };
}
// Upstream encodes some unlimited caps as near-uint256 values.
const UNLIMITED = 2n ** 128n;
export function calendar(a: Asset, v: Vault) {
  return {
    asset: a.slug,
    vault: v.address,
    leverage: tier(v),
    depositCadence: a.settlement ?? null,
    withdrawCadence: a.withdrawSettlement ?? a.settlement ?? null,
    settlementDelay: a.settlementDelay ?? null,
    noticeDays: null,
    guaranteedLatest: null,
    businessCalendar: null,
    windows: v.openIntents.map((o) => {
      const indexed = o.depositCap == null ? null : BigInt(o.depositCap);
      const cap = indexed != null && indexed >= UNLIMITED ? null : indexed;
      const left =
        cap == null
          ? null
          : cap > BigInt(o.totalSupply)
            ? cap - BigInt(o.totalSupply)
            : 0n;
      return {
        type: o.type,
        onChainId: o.onChainId,
        token: o.depositAsset.symbol,
        indexedCutoff: iso(o.resolveStart),
        nextPotentialLock: iso(o.nextPotentialLockAt),
        estimatedResolution: iso(o.estimatedResolveAt),
        requiredToExceedForForecast:
          o.depositThreshold == null
            ? null
            : formatUnits(BigInt(o.depositThreshold), o.depositAsset.decimals),
        remainingAbsoluteCapacity:
          left == null ? null : formatUnits(left, o.depositAsset.decimals),
        cutoffPast:
          o.resolveStart == null ? null : o.resolveStart * 1000 < Date.now(),
      };
    }),
  };
}
export const timing =
  "UTC. Cutoffs can move earlier. An open intent or absolute cap does not guarantee a fill. Estimated resolution is not an exact payout date.";
function row(e: Entry) {
  const { a, c, v } = e;
  const pm = linked(e);
  const { windows, depositCadence, withdrawCadence, settlementDelay } =
    calendar(a, v);
  const take = (t: string) =>
    windows
      .filter(
        (o) =>
          o.type === t &&
          o.cutoffPast !== true &&
          // In-kind deposits of wrapped collateral have separate windows.
          (t !== "deposit" || o.token === "USDC"),
      )
      .sort((a, b) =>
        (a.nextPotentialLock ?? a.indexedCutoff ?? "~").localeCompare(
          b.nextPotentialLock ?? b.indexedCutoff ?? "~",
        ),
      )[0] ?? null;
  const deposit = take("deposit"),
    redeem = take("withdraw");
  return {
    chainId: c,
    asset: a.asset,
    slug: a.slug,
    brand: a.brand,
    category: a.rwaType,
    active: a.active && v.active,
    leverage: tier(v),
    address: v.address,
    registryMatched: pm.registryMatched,
    baseApyPct: percent(a.baseApy),
    trailingBorrowAprPct: percent(a.borrowRate),
    netApyPct: percent(v.currentApy),
    maxAssetApyPct: percent(a.maxApy),
    realized30dApyPct: percent(v.realizedApy30d),
    exposureUsd: v.exposure ?? null,
    depositsUsd: v.deposits ?? null,
    managementPct: percent(v.managementFeeRate),
    performancePct: percent(v.performanceFeeRate),
    safeLtvPct: percent(v.safeLtv),
    lltvPct: percent(v.lltv),
    liquidationBonusPct: percent(a.liquidationBonus),
    depositCadence,
    withdrawCadence,
    settlementDelay,
    nextDepositLock: deposit?.nextPotentialLock ?? null,
    nextWithdrawalLock: redeem?.nextPotentialLock ?? null,
    withdrawalCutoff: redeem?.indexedCutoff ?? null,
    estimatedResolution: redeem?.estimatedResolution ?? null,
    depositCapRemaining: deposit?.remainingAbsoluteCapacity ?? null,
    capUnit: deposit?.token ?? null,
  };
}
const summary = (
  rows: ReturnType<typeof row>[],
  key: "depositsUsd" | "exposureUsd",
) =>
  rows.length && rows.every((r) => r[key] != null)
    ? num(D.sum(...rows.map((r) => r[key]!)))
    : null;
export async function catalog(
  api: Api,
  chains: number[],
  p: {
    asset?: string;
    activeOnly?: boolean;
    sort?: "apy" | "exposure" | "leverage";
    limit?: number;
    offset?: number;
  },
  overview = false,
) {
  const r = await api.optional("Registry", () => api.registry());
  const nets = r?.networks.filter((n) => !/test/i.test(n.status + n.id)) ?? [];
  const snapshots = new Map<number, Array<number | null>>();
  const rows: ReturnType<typeof row>[] = [];
  const unmatched: object[] = [];
  const coverage = await batch(chains, async (c) =>
    api.optional("Chain " + c, async () => {
      const network = nets.find((n) => n.chainId === c);
      const items = (await api.assets(c)).items;
      if (network && network.status.toLowerCase() !== "live")
        api.warnings.add(
          "Registry labels chain " +
            c +
            " " +
            network.status +
            " but the production LP gateway returns assets.",
        );
      // An asset listed on only one network is not a failure on the others.
      const key = p.asset;
      const list = !key
        ? items
        : items.some((a) => eq(a.slug, key) || eq(a.asset, key))
          ? [identify(items, key)]
          : [];
      const states = await batch(list, async (a) =>
        api.optional(a.slug, async () => {
          const state = await api.state(c, a.slug);
          if (!snapshots.has(c)) snapshots.set(c, []);
          snapshots.get(c)!.push(state.deposits ?? null);
          for (const v of state.vaults) rows.push(row({ c, a, v, r }));
          return a.slug;
        }),
      );
      if (!p.asset && r && states.every(Boolean))
        for (const m of r.contracts.filter(
          (m) =>
            m.chainId === c &&
            m.kind === "PositionManager" &&
            m.layer === "proxy" &&
            m.integration,
        )) {
          if (!rows.some((x) => x.chainId === c && eq(x.address, m.address)))
            unmatched.push({
              chainId: c,
              registryOnly: m.address,
              label: m.label,
            });
        }
      return {
        chainId: c,
        network: network?.label,
        registryStatus: network?.status,
        discovered: list.length,
        loaded: states.filter(Boolean).length,
      };
    }),
  );
  if (!rows.length)
    throw new Problem(
      "No matching vault data available. Check chain, asset slug and upstream access.",
    );
  const sort =
    p.sort === "exposure"
      ? "exposureUsd"
      : p.sort === "leverage"
        ? "leverage"
        : "netApyPct";
  const sorted = rows
    .filter((v) => overview || !p.activeOnly || v.active)
    .sort((a, b) => (b[sort] ?? -Infinity) - (a[sort] ?? -Infinity));
  const outOfRegistry = rows
    .filter((v) => r && !v.registryMatched)
    .map((v) => ({ chainId: v.chainId, address: v.address, active: v.active }));
  if (unmatched.length || outOfRegistry.length)
    api.warnings.add(
      "Registry and LP catalog differ. Totals cover LP entries only.",
    );
  const meta = {
    coverage,
    outOfRegistry,
    registeredNetworks: nets,
    registryAsOf: r?.generatedAt ?? null,
    registryOnly: unmatched,
    dataComplete:
      coverage.every((v) => v && v.loaded === v.discovered) &&
      Boolean(r) &&
      !unmatched.length &&
      !outOfRegistry.length,
  };
  if (!overview) {
    const offset = p.offset ?? 0;
    return {
      ...meta,
      total: sorted.length,
      offset,
      vaults: sorted.slice(offset, offset + (p.limit ?? 12)),
      timing,
    };
  }
  const totals = await batch(chains, async (c) => {
    const group = rows.filter((x) => x.chainId === c);
    const debt = await batch(group, async (x) =>
      api.optional("Debt " + x.address, async () => {
        const d = (await api.vault(c, x.address)).debt;
        if (!d) return null;
        if (BigInt(d.balance) === 0n) return 0;
        return d.token.usdPrice == null
          ? null
          : num(
              new D(formatUnits(BigInt(d.balance), d.token.decimals)).mul(
                d.token.usdPrice,
              ),
            );
      }),
    );
    const equity = snapshots.get(c) ?? [];
    const complete = coverage.find((v) => v?.chainId === c);
    const aggregate =
      complete &&
      complete.discovered === equity.length &&
      equity.length &&
      equity.every((x) => x != null)
        ? num(D.sum(...(equity as number[])))
        : null;
    return {
      chainId: c,
      assetReportedEquityUsd: aggregate,
      vaults: group.length,
      exposureUsd: summary(group, "exposureUsd"),
      equitySnapshotUsd: summary(group, "depositsUsd"),
      borrowedUsd:
        group.length && debt.every((d) => d != null)
          ? num(D.sum(...(debt as number[])))
          : null,
      liquidityUsd: null,
      independentTvlUsd: null,
    };
  });
  return {
    ...meta,
    totals,
    topByAsset: sorted.filter(
      (x, i, l) =>
        x.active &&
        i ===
          l.findIndex(
            (v) => v.active && x.slug === v.slug && v.chainId === x.chainId,
          ),
    ),
    note: "Sums cover loaded PMs, including inactive tiers. Asset-reported equity can omit individual PMs without snapshots. The stricter equitySnapshotUsd requires every PM. Deposits are snapshot equity, not historical contributions. No synchronized protocol TVL or independent available liquidity.",
  };
}
export async function detail(api: Api, p: Selector, days: number) {
  const item = await selection(api, p),
    { v, a, c } = item;
  const [r, state, h, contracts] = await Promise.all([
    api.optional("Registry", () => api.registry()),
    api.optional("Vault state", () => api.vault(c, v.address)),
    api.optional("History", () => api.history(c, v.address, days)),
    api.optional("Contracts", () => api.protocol(c)),
  ]);
  const e = { ...item, r };
  return {
    ...row(e),
    ...linked(e),
    strategy: a.description,
    categories: a.categories,
    contracts,
    state,
    apyBreakdown: v.apyBreakdown,
    calendar: calendar(a, v),
    timing,
    historyDaysRequested: days,
    historyPoints: h?.length ?? null,
    recentHistory: h?.slice(-10) ?? null,
    note: "Raw API state, APY components and history rates are fractions. Chain data and windows may be sampled at different blocks.",
  };
}
