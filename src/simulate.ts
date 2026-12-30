import { z } from "zod";
import { Api, Problem } from "./api.js";
import {
  active,
  bridgeStats,
  exit,
  stress,
  type Model,
  pct,
} from "./finance.js";
import {
  calendar,
  percent,
  selection,
  timing,
  type Selector,
} from "./catalog.js";
import { chain, slug } from "./schema.js";

export const selector = {
  chainId: chain.default(1),
  asset: slug.describe("Asset symbol or slug from list_vaults"),
  leverage: z.number().min(1).max(100).describe("Target multiple, e.g. 6.5"),
};
const interval = z.number().int().min(1).max(3650);
const rate = z.number().min(0).max(500);
export const overrides = {
  offline: z
    .boolean()
    .default(false)
    .describe(
      "Custom hypothetical scenario without LP calls. Supply underlyingRatePct, underlyingBasis and borrowAprPct.",
    ),
  underlyingRatePct: z.number().gt(-100).max(500).optional(),
  underlyingBasis: z.enum(["apr", "apy"]).optional(),
  borrowAprPct: rate.optional(),
  managementPct: rate.optional(),
  performancePct: z.number().min(0).lt(100).optional(),
  rebatePct: rate.optional().describe("Annual percentage of equity"),
  lltvPct: z.number().positive().max(100).optional(),
};
export const amount = z
  .number()
  .positive()
  .max(1e12)
  .describe("USDC, decimal units, up to 6 decimals")
  .refine(
    (v) =>
      Number.isSafeInteger(Math.round(v * 1e6)) &&
      Math.round(v * 1e6) / 1e6 === v,
    "Use up to six decimals within safe numeric range.",
  );
export const modelSchema = z.strictObject({
  ...selector,
  ...overrides,
  amountUsdc: amount,
});
export const investSchema = modelSchema.extend({ days: interval.default(365) });
const bridgeApr = rate
  .optional()
  .describe("Illustrative APR on debt, in percent. No default live quote.");
export const compareSchema = z.strictObject({
  amountUsdc: amount,
  days: interval.default(180),
  options: z
    .array(
      z.strictObject({
        ...selector,
        ...overrides,
        bridgeAprPct: bridgeApr,
        bridgeDays: interval.optional(),
        yieldDays: interval.or(z.literal(0)).optional(),
      }),
    )
    .min(2)
    .max(10),
});
export const stressSchema = investSchema.extend({
  bridgeAprPct: bridgeApr,
  bridgeDays: interval,
});
export const exitSchema = modelSchema.extend({
  depositDate: z.iso
    .date()
    .describe("Date position starts earning, UTC YYYY-MM-DD."),
  redemptionRequestDate: z.iso.date(),
  unwindDate: z.iso
    .date()
    .optional()
    .describe(
      "Assumed date debt is repaid, otherwise use next matching indexed withdrawal window as a scenario.",
    ),
  bridgeDays: interval
    .optional()
    .describe("Override financing period, actual/365 in this scenario."),
  yieldDays: interval
    .or(z.literal(0))
    .optional()
    .describe(
      "Days earning underlying return after unwind. Required for non-FalconX and offline.",
    ),
  bridgeAprPct: bridgeApr,
  scenarioCeilingAprPct: rate
    .optional()
    .describe(
      "User-provided high case, never interpreted as a verified current cap.",
    ),
  historyDays: z.number().int().min(7).max(365).default(180),
});
type Base = z.infer<typeof modelSchema>;
const assumptions =
  "Fixed exposure and debt, ACT/365, no reinvestment or gas. APY converted via ln(1+APY) for active carry. Management on gross collateral, performance fee approximated on positive net gain assuming at high-water mark. Rebate on equity may be paid separately. Economic value includes rebates. No default, slippage or liquidation modeled.";
async function model(api: Api, p: Base) {
  if ((p.underlyingRatePct == null) !== (p.underlyingBasis == null))
    throw new Problem("Specify both underlyingRatePct and underlyingBasis.");
  const live = p.offline ? null : await selection(api, p);
  const v = live?.v;
  if (!v)
    api.warnings.add(
      "Offline hypothetical. Tier unverified. Missing fees and rebates assumed zero.",
    );
  const underlyingRatePct = p.underlyingRatePct ?? percent(live?.a.baseApy);
  const borrowAprPct =
    p.borrowAprPct ?? (p.leverage === 1 ? 0 : percent(live?.a.borrowRate));
  const managementPct =
    p.managementPct ?? percent(v?.managementFeeRate) ?? (p.offline ? 0 : null);
  const performancePct =
    p.performancePct ??
    percent(v?.performanceFeeRate) ??
    (p.offline ? 0 : null);
  if (
    underlyingRatePct == null ||
    borrowAprPct == null ||
    managementPct == null ||
    performancePct == null
  )
    throw new Problem(
      "Missing yield, borrowing or fee data. Supply explicit rate assumptions.",
    );
  const m: Model = {
    amountUsdc: p.amountUsdc,
    leverage: p.leverage,
    underlyingRatePct,
    underlyingBasis: p.underlyingBasis ?? "apy",
    borrowAprPct,
    managementPct,
    performancePct,
    rebatePct:
      p.rebatePct ?? percent(v?.apyBreakdown?.collateralRebate?.value) ?? 0,
    lltvPct: p.lltvPct ?? percent(v?.lltv) ?? undefined,
    safeLtvPct: percent(v?.safeLtv) ?? undefined,
  };
  if (
    !p.offline &&
    p.rebatePct == null &&
    v?.apyBreakdown?.collateralRebate?.value == null
  )
    api.warnings.add("Unreported rebate assumed zero.");
  const info = {
    asset: p.asset,
    chainId: p.chainId,
    vault: v?.address ?? null,
    inputs: m,
    officialForwardNetApyPct: percent(v?.currentApy),
    assumptions,
  };
  return { m, info, live };
}
export async function invest(api: Api, p: z.infer<typeof investSchema>) {
  const { m, info } = await model(api, p);
  return { ...info, ...active(m, p.days).output };
}
export async function stressCase(api: Api, p: z.infer<typeof stressSchema>) {
  const { m, info } = await model(api, p);
  return {
    ...info,
    ...stress(m, p.days, p.bridgeDays, p.bridgeAprPct ?? null),
    scenario:
      "Instant price shocks ignore liquidation penalties and interventions. Delays extend bridge costs only, keeping earning days fixed at the original bridge duration. Base cases assume full underlying accrual for bridgeDays. Higher bridge outputs are final economic values in USDC.",
  };
}
export async function compare(api: Api, p: z.infer<typeof compareSchema>) {
  if (
    p.options.some(
      (o) =>
        o.bridgeDays != null &&
        o.yieldDays != null &&
        o.yieldDays > o.bridgeDays,
    )
  )
    throw new Problem("yieldDays must be between 0 and bridgeDays.");
  const rows = [];
  for (const option of p.options) {
    const { m, info, live } = await model(api, {
      ...option,
      amountUsdc: p.amountUsdc,
    });
    const activePhase = active(m, p.days);
    const cadence = live?.a.withdrawSettlement ?? live?.a.settlement;
    const exitRequested =
      Boolean(option.bridgeDays) && option.yieldDays != null;
    const depleted = activePhase.end.lte(0);
    if (exitRequested && depleted)
      api.warnings.add(
        option.asset +
          " " +
          option.leverage +
          "x: modeled equity depleted, no exit estimate.",
      );
    rows.push({
      ...info,
      cadence,
      category: live?.a.rwaType,
      creditExposure: live?.a.categories,
      active: activePhase.output,
      redemption:
        exitRequested && !depleted
          ? exit(
              m,
              p.days,
              option.bridgeDays!,
              option.yieldDays!,
              option.bridgeAprPct ?? null,
            )
          : null,
    });
  }
  return {
    days: p.days,
    rows,
    note: "Provide bridgeDays, yieldDays and a bridge APR for leveraged exit comparisons. Missing costs are not zero.",
  };
}
const diff = (a: string, b: string) =>
  (Date.parse(b) - Date.parse(a)) / 86400000;
export async function redeem(api: Api, p: z.infer<typeof exitSchema>) {
  if (diff(p.depositDate, p.redemptionRequestDate) < 0)
    throw new Problem("Request cannot precede deposit.");
  const { m, info, live } = await model(api, p);
  const cal = live ? calendar(live.a, live.v) : null;
  const window = cal?.windows
    .filter((w) => w.type === "withdraw" && !w.cutoffPast)
    .map((w) => ({
      lock: w.nextPotentialLock ?? w.indexedCutoff,
      settle: w.estimatedResolution,
      id: w.onChainId,
    }))
    .filter(
      (w) =>
        w.lock &&
        w.lock.slice(0, 10) >= p.redemptionRequestDate &&
        w.settle &&
        w.settle > w.lock,
    )
    .sort((a, b) => a.lock!.localeCompare(b.lock!))[0];
  const unwind = p.unwindDate ?? window?.lock?.slice(0, 10);
  if (!unwind)
    throw new Problem(
      "No applicable published window. Provide an assumed unwindDate and bridgeDays.",
    );
  if (unwind < p.redemptionRequestDate)
    throw new Problem("Unwind cannot precede request.");
  const days = diff(p.depositDate, unwind);
  const effectiveDays =
    p.bridgeDays ??
    (window?.settle && window.lock?.slice(0, 10) === unwind
      ? diff(unwind, window.settle.slice(0, 10))
      : 0);
  if (effectiveDays < 1 || effectiveDays > 3650 || days > 3650)
    throw new Problem(
      "Use a positive bridgeDays and durations up to 3650 days.",
    );
  const falcon = live?.a.slug === "pareto-falconx";
  const yieldDays = p.yieldDays ?? (falcon ? effectiveDays : null);
  if (yieldDays == null || yieldDays > effectiveDays)
    throw new Problem(
      "Specify yieldDays between 0 and bridgeDays, based on the asset terms.",
    );
  const activePhase = active(m, days);
  const scenario = (rate: number | null) =>
    exit(m, days, effectiveDays, yieldDays, rate);
  const costs =
    live && m.leverage > 1
      ? await api.optional("Bridge history", () =>
          api.costs(p.chainId, live.v.address, p.historyDays),
        )
      : null;
  const history = costs
    ? bridgeStats(costs, "redemption", effectiveDays)
    : null;
  const rates = history?.estimatedAprPct;
  if (history && history.usableDays < 5)
    api.warnings.add(
      "Sparse redemption history. Percentiles are not reliable forecasts.",
    );
  if (!p.unwindDate)
    api.warnings.add(
      "Assumed unwind on indexed lock/cutoff day. Actual auction and unwind may differ.",
    );
  if (p.bridgeAprPct == null && m.leverage > 1)
    api.warnings.add(
      "No bridge quote. Base-case proceeds unavailable. Historical scenarios are illustrative only.",
    );
  if (falcon)
    api.warnings.add(
      "Model assumes Pareto proceeds less bridge costs. No live auction ceiling is verified. Standard notice interest may differ from this model.",
    );
  return {
    ...info,
    calendar: cal,
    timing,
    active: activePhase.output,
    depositDate: p.depositDate,
    requestDate: p.redemptionRequestDate,
    modeledUnwind: unwind,
    modeledSettlement: new Date(Date.parse(unwind) + effectiveDays * 86400000)
      .toISOString()
      .slice(0, 10),
    postRequestDaysBeforeUnwind: diff(p.redemptionRequestDate, unwind),
    estimate: scenario(p.bridgeAprPct ?? null),
    verifiedCapPct: null,
    userHighCase:
      p.scenarioCeilingAprPct != null
        ? scenario(p.scenarioCeilingAprPct)
        : null,
    historyDays: p.historyDays,
    historyUsableDays: history?.usableDays ?? null,
    historicalScenarios: rates
      ? {
          low: scenario(rates.min),
          median: scenario(rates.p50),
          p95: scenario(rates.p95),
          observedHigh: scenario(rates.max),
        }
      : null,
    exitAssumptions:
      "One bridge replaces Morpho financing at unwind. No extra exit fee, active fees or rebates after unwind. Modeled gross principal earns for yieldDays. Daily historical fee ratios annualized assuming the modeled bridge duration, not observed APRs. No guarantee of fill, callback date or proceeds.",
  };
}
export async function risk(api: Api, p: Selector) {
  const { c, a, v } = await selection(api, p);
  const state = await api.vault(c, v.address);
  const l = state.currentLtv,
    lim = v.lltv;
  return {
    chainId: c,
    asset: a.asset,
    vault: v.address,
    creditAndCounterparty: {
      brand: a.brand,
      category: a.rwaType,
      exposures: a.categories,
      strategy: a.description,
      concentrationWeights: null,
    },
    ltvPct: percent(l),
    safeLtvPct: percent(v.safeLtv),
    lltvPct: percent(lim),
    bufferPp: l != null && lim != null ? pct(lim - l) : null,
    healthFactor: l && lim ? lim / l : null,
    aboveSafe: l != null && v.safeLtv != null ? l > v.safeLtv : null,
    netForwardApyPct: percent(v.currentApy),
    negativeCarry: v.currentApy == null ? null : v.currentApy < 0,
    borrowApr30dPct: percent(a.borrowRate),
    oracle: state.oraclePrice,
    calendar: calendar(a, v),
    timing,
    exposures: [
      "Fund credit, counterparty concentration and collateral losses can reduce NAV. Issuer holdings not measured.",
      "Contract, upgrade and oracle failures can affect collateral pricing or access. Oracle freshness unavailable.",
      "Rates can reset before exit. A bridge auction may lack liquidity or cost more than underlying income.",
      "An indexed cutoff may move and settlement can slip. Failed-auction rollover is unverified.",
    ],
    stress: await api.optional("Stress projection", () =>
      stressCase(api, {
        ...p,
        days: 30,
        amountUsdc: 1000,
        offline: false,
        bridgeDays: 30,
      }),
    ),
  };
}
