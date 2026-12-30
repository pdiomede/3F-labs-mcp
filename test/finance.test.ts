import { describe, expect, it } from "vitest";
import {
  active,
  bridgeStats,
  exit,
  stress,
  type Model,
} from "../src/finance.js";
import { Api, Reader } from "../src/api.js";
import { exitSchema, redeem } from "../src/simulate.js";

const f: Model = {
  amountUsdc: 1000,
  leverage: 6.5,
  underlyingRatePct: 7.9,
  underlyingBasis: "apr",
  borrowAprPct: 6.5,
  managementPct: 0,
  performancePct: 0,
  rebatePct: 0,
  lltvPct: 91.5,
};
describe("cash flows", () => {
  it("passes the supplied 30 day example without rounding components early", () => {
    const r = exit(f, 0, 30, 30, 6);
    expect(r.interestDuringExitUsdc).toBeCloseTo(42.21);
    expect(r.bridgeCostUsdc).toBeCloseTo(27.12);
    expect(r.netDuringExitUsdc).toBeCloseTo(15.08);
    expect(r.breakEvenBridgeAprPct).toBeCloseTo(9.34);
    expect(r.finalEconomicValueUsdc).toBeCloseTo(1015.08);
  });
  it("models a loss at the dated high rate", () => {
    const r = exit(f, 0, 30, 30, 11.77);
    expect(r.netDuringExitUsdc).toBeCloseTo(-11);
    expect(r.bridgeCostUsdc).toBeCloseTo(53.21);
  });
  it("does not charge both loan types during settlement", () => {
    const base = exit(f, 0, 30, 30, 6);
    expect(exit({ ...f, borrowAprPct: 40 }, 0, 30, 30, 6)).toEqual(base);
    expect(exit(f, 60, 30, 30, 6).finalEconomicValueUsdc).toBeCloseTo(
      base.finalEconomicValueUsdc! + active(f, 60).output.netEarningsUsdc,
    );
  });
  it("distinguishes APY from APR", () => {
    const x = exit({ ...f, underlyingBasis: "apy" }, 0, 30, 30, 0);
    expect(x.interestDuringExitUsdc).toBeCloseTo(
      6500 * (1.079 ** (30 / 365) - 1),
      7,
    );
  });
  it("keeps unknown rates unavailable", () =>
    expect(exit(f, 0, 30, 30, null).finalEconomicValueUsdc).toBeNull());
  it("handles zero debt", () => {
    const p = { ...f, leverage: 1 };
    expect(exit(p, 0, 30, 30, null).bridgeCostUsdc).toBe(0);
    expect(active(p, 30).output.breakEvenBorrowAprPct).toBeNull();
  });
  it("includes management fee on all collateral and performance only on gains", () => {
    const r = active(
      { ...f, borrowAprPct: 30, managementPct: 1, performancePct: 10 },
      365,
    );
    expect(r.output.managementUsdc).toBe(65);
    expect(r.output.performanceUsdc).toBe(0);
    expect(r.output.negativeCarry).toBe(true);
  });
  it("models delayed funding without inventing extra days of yield", () => {
    const r = stress(f, 60, 30, 6);
    expect(r.delays.at(-1)?.interestDuringExitUsdc).toEqual(
      r.delays[0].interestDuringExitUsdc,
    );
    expect(r.delays.at(-1)?.bridgeCostUsdc).toBeGreaterThan(
      r.delays[0].bridgeCostUsdc!,
    );
    expect(r.instantaneousCollateralShocks.at(-1)?.atOrAboveLltv).toBe(true);
  });
  it("rejects reversed dates", async () => {
    const p = exitSchema.parse({
      ...f,
      asset: "FalconX",
      depositDate: "2027-01-10",
      redemptionRequestDate: "2027-01-09",
      offline: true,
    });
    await expect(redeem(new Api(new Reader()), p)).rejects.toThrow("precede");
  });
});
describe("history", () => {
  const rows = [
    {
      timestamp: 1,
      direction: "redemption" as const,
      fee: 10,
      amount: 1000,
      auctions: 2,
    },
    {
      timestamp: 3,
      direction: "redemption" as const,
      fee: 6,
      amount: 200,
      auctions: 1,
    },
    {
      timestamp: 2,
      direction: "redemption" as const,
      fee: null,
      amount: 25,
      auctions: 1,
    },
  ];
  it("uses day observations and excludes missing fees", () => {
    const r = bridgeStats(rows, "redemption");
    expect(r.effectiveFeePct?.p50).toBe(2);
    expect(r.weightedFeePct).toBeCloseTo(1.33333);
    expect(r.effectiveFeePct?.p95).toBe(2.9);
    expect(r.observedAprPct).toBeNull();
    expect(r.estimatedAprPct).toBeNull();
    expect(r.usableDays).toBe(2);
  });
  it("requires explicit duration to estimate APR", () =>
    expect(bridgeStats(rows, "redemption", 10).estimatedAprPct?.p50).toBe(73));
  it("does not mix directions", () =>
    expect(bridgeStats(rows, "subscription").effectiveFeePct).toBeNull());
});
