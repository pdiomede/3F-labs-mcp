import { Decimal as D } from "decimal.js";
import { Problem } from "./api.js";
import type { Costs } from "./schema.js";
D.set({ precision: 42 });
export const num = (v: D.Value) => new D(v).toDecimalPlaces(10).toNumber();
export const pct = (v: D.Value) => num(new D(v).mul(100));
export const fraction = (p: number) => new D(p).div(100);
const years = (days: number) => new D(days).div(365);
const earnings = (principal: D, rate: D, days: number) =>
  principal.mul(rate).mul(years(days));
function annual(total: D, initial: D, days: number) {
  if (!total.isPositive() || days <= 0) return null;
  const v = total.div(initial).pow(new D(365).div(days)).minus(1);
  return v.e > 12 ? null : pct(v);
}
function distribution(samples: D[]) {
  if (!samples.length) return null;
  const sorted = samples.slice().sort((x, y) => x.cmp(y));
  function q(p: number) {
    const idx = (samples.length - 1) * p,
      lo = Math.floor(idx);
    return num(
      sorted[lo].add(sorted[Math.ceil(idx)].minus(sorted[lo]).mul(idx - lo)),
    );
  }
  const first = samples[0],
    last = samples.at(-1)!;
  return {
    latest: num(last),
    average: num(D.sum(...samples).div(samples.length)),
    min: q(0),
    p50: q(0.5),
    p75: q(0.75),
    p90: q(0.9),
    p95: q(0.95),
    max: q(1),
    firstToLastChangePp: samples.length > 1 ? num(last.minus(first)) : null,
  };
}
export function bridgeStats(
  rows: Costs,
  dir: "subscription" | "redemption",
  assumedDays?: number,
) {
  const all = rows
    .filter((x) => x.direction === dir)
    .sort((a, b) => a.timestamp - b.timestamp);
  const valid = all.filter((x) => x.fee != null && x.amount > 0);
  const feePct = valid.map((x) => new D(x.fee!).mul(100).div(x.amount));
  const sum = (field: "amount" | "fee") =>
    valid.reduce((s, x) => s.plus(x[field]!), new D(0));
  return {
    direction: dir,
    daysObserved: all.length,
    auctions: all.reduce((a, b) => a + b.auctions, 0),
    usableDays: valid.length,
    latestUsableDay: valid.length
      ? new Date(valid.at(-1)!.timestamp * 1000).toISOString().slice(0, 10)
      : null,
    principalWithKnownFeeUsd: valid.length ? num(sum("amount")) : null,
    totalKnownFeeUsd: valid.length ? num(sum("fee")) : null,
    effectiveFeePct: distribution(feePct),
    weightedFeePct: valid.length ? pct(sum("fee").div(sum("amount"))) : null,
    assumedFinancingDays: assumedDays ?? null,
    estimatedAprPct: assumedDays
      ? distribution(feePct.map((f) => f.mul(365).div(assumedDays)))
      : null,
    observedAprPct: null,
    currentCapPct: null,
    recentDailyRows: all.slice(-12),
  };
}
export interface Model {
  amountUsdc: number;
  leverage: number;
  underlyingRatePct: number;
  underlyingBasis: "apr" | "apy";
  borrowAprPct: number;
  managementPct: number;
  performancePct: number;
  rebatePct: number;
  lltvPct?: number;
  safeLtvPct?: number;
}
export function active(m: Model, days: number) {
  const principal = new D(m.amountUsdc),
    gross = principal.mul(m.leverage),
    debt = gross.minus(principal);
  const r = fraction(m.underlyingRatePct);
  // Forward carry uses a continuous equivalent for an APY, or a supplied simple APR.
  const carry = m.underlyingBasis === "apy" ? r.plus(1).ln() : r;
  const grossAnnual = gross.mul(carry),
    borrowing = debt.mul(fraction(m.borrowAprPct));
  const management = gross.mul(fraction(m.managementPct)),
    rebate = principal.mul(fraction(m.rebatePct));
  const before = grossAnnual.minus(borrowing).minus(management);
  const performance = D.max(0, before).mul(fraction(m.performancePct));
  const net = before.minus(performance).plus(rebate);
  const unlevered = debt.isZero(),
    ltv = debt.div(gross);
  const period = (v: D) => num(v.mul(years(days)));
  const end = principal.plus(net.mul(years(days)));
  return {
    gross,
    debt,
    principal,
    end,
    carry,
    net,
    output: {
      days,
      amountUsdc: m.amountUsdc,
      exposureUsdc: num(gross),
      borrowedUsdc: num(debt),
      initialLtvPct: pct(ltv),
      aboveSafeLtv:
        m.safeLtvPct == null ? null : ltv.gt(fraction(m.safeLtvPct)),
      healthFactor:
        unlevered || !m.lltvPct ? null : num(fraction(m.lltvPct).div(ltv)),
      priceDropToLltvPct:
        unlevered || !m.lltvPct
          ? null
          : pct(new D(1).minus(ltv.div(fraction(m.lltvPct)))),
      grossIncomeUsdc: period(grossAnnual),
      borrowingUsdc: period(borrowing),
      managementUsdc: period(management),
      performanceUsdc: period(performance),
      rebateUsdc: period(rebate),
      netEarningsUsdc: period(net),
      endValueUsdc: num(end),
      dailyUsdc: num(net.div(365)),
      monthlyUsdc: num(net.div(12)),
      yearlyUsdc: num(net),
      simpleNetAprPct: pct(net.div(principal)),
      effectiveAnnualizedPct: annual(end, principal, days),
      breakEvenBorrowAprPct: unlevered
        ? null
        : pct(grossAnnual.minus(management).plus(rebate).div(debt)),
      negativeCarry: net.isNegative(),
    },
  };
}
export function exit(
  m: Model,
  days: number,
  bridgeDays: number,
  yieldDays: number,
  bridgeAprPct: number | null,
) {
  const a = active(m, days);
  if (a.end.lte(0)) throw new Problem("Modeled equity depleted before unwind.");
  const interest =
    m.underlyingBasis === "apr"
      ? earnings(a.gross, a.carry, yieldDays)
      : a.gross.mul(a.carry.mul(years(yieldDays)).exp().minus(1));
  const fee = a.debt.isZero()
    ? new D(0)
    : bridgeAprPct == null
      ? null
      : earnings(a.debt, fraction(bridgeAprPct), bridgeDays);
  const net = fee ? interest.minus(fee) : null,
    proceeds = net ? a.end.plus(net) : null;
  return {
    bridgeDays,
    yieldDays,
    bridgeAprPct: m.leverage === 1 ? null : bridgeAprPct,
    bridgePrincipalUsdc: num(a.debt),
    interestDuringExitUsdc: num(interest),
    bridgeCostUsdc: fee ? num(fee) : null,
    breakEvenBridgeAprPct:
      bridgeDays && !a.debt.isZero()
        ? pct(interest.div(a.debt).div(years(bridgeDays)))
        : null,
    netDuringExitUsdc: net ? num(net) : null,
    finalEconomicValueUsdc: proceeds ? num(proceeds) : null,
    effectiveAnnualizedPct: proceeds
      ? annual(proceeds, a.principal, days + bridgeDays)
      : null,
  };
}
export function stress(
  m: Model,
  days: number,
  bridgeDays: number,
  bridgeAprPct: number | null,
) {
  const a = active(m, days);
  const shock = (x: Model) => {
    const v = active(x, days).output;
    return {
      aprPct: v.simpleNetAprPct,
      annualizedPct: v.effectiveAnnualizedPct,
      equityUsdc: v.endValueUsdc,
      exitValueUsdc:
        v.endValueUsdc > 0
          ? exit(x, days, bridgeDays, bridgeDays, bridgeAprPct)
              .finalEconomicValueUsdc
          : null,
    };
  };
  return {
    baseline: a.output,
    rates: [1, 2, 3, 5].map((pp) => ({
      shockPp: pp,
      higherBorrow: shock({ ...m, borrowAprPct: m.borrowAprPct + pp }),
      lowerYield:
        m.underlyingRatePct - pp <= -100
          ? null
          : shock({ ...m, underlyingRatePct: m.underlyingRatePct - pp }),
      higherBridge:
        bridgeAprPct == null || a.end.lte(0)
          ? null
          : exit(m, days, bridgeDays, bridgeDays, bridgeAprPct + pp)
              .finalEconomicValueUsdc,
    })),
    instantaneousCollateralShocks: [1, 3, 5, 10].map((drop) => {
      const value = a.gross.mul(new D(1).minus(fraction(drop))),
        ltv = a.debt.div(value);
      return {
        dropPct: drop,
        equityUsdc: num(value.minus(a.debt)),
        ltvPct: pct(ltv),
        atOrAboveLltv: m.lltvPct == null ? null : ltv.gte(fraction(m.lltvPct)),
        equityLossPct: num(new D(drop).mul(m.leverage)),
      };
    }),
    delays: a.end.lte(0)
      ? []
      : [7, 15, 30, 60].map((extra) => ({
          additionalDays: extra,
          ...exit(m, days, bridgeDays + extra, bridgeDays, bridgeAprPct),
        })),
  };
}
