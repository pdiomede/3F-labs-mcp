import { it, expect, vi } from "vitest";
import { Api, Reader } from "../src/api.js";
import { positions } from "../src/schema.js";
import { pending, metrics } from "../src/portfolio.js";
import { calendar } from "../src/catalog.js";
import { asset, vault } from "../src/schema.js";
const w = "0x0000000000000000000000000000000000000001";
const meta = { chainId: 1, blockNumber: "1234" };
const basic = {
  ...meta,
  items: [
    {
      slug: "example",
      asset: "EX",
      active: true,
      settlement: "Instant",
      withdrawSettlement: "Monthly",
    },
  ],
};
const h = {
  type: "position",
  chainId: 1,
  assetSlug: "example",
  balance: "100",
  valueUsd: 100,
  currentLtv: 0.8,
};
const token = { address: w, decimals: 6, symbol: "USDC" };
it("reads proportional debt and ignores receipt claims in metrics", () => {
  const [pos, rec] = positions.parse({
    ...meta,
    items: [h, { ...h, type: "intent" }],
  }).items;
  expect(metrics(pos, 0.9)?.proportionalDebtUsd).toBe(400);
  expect(metrics(pos, 0.9)?.healthFactor).toBe(1.125);
  expect(metrics(rec, 0.9)).toBeNull();
});
it("computes resolved claim pro rata using raw integers", async () => {
  const intent = {
    ...meta,
    total: 1,
    items: [
      {
        id: "100",
        onChainId: "101",
        type: "withdraw",
        balance: "1",
        totalSupply: "3",
        state: "resolved",
        assetSlug: "example",
        depositAsset: token,
        targetAsset: token,
      },
    ],
  };
  const client = new Api(
    new Reader(async (url) => {
      const u = String(url);
      if (u.includes("positions")) return Response.json({ ...meta, items: [] });
      if (u.includes("/intents/100/state"))
        return Response.json({
          ...meta,
          intentId: "100",
          onChainId: "101",
          totalSupply: "3",
          balances: [{ token, balance: "10000001" }],
        });
      if (u.includes("intents/example")) return Response.json(intent);
      return Response.json(basic);
    }),
  );
  const v = await pending(client, 1, w);
  expect(v.results[0].estimatedClaim?.[0].amount).toBe("3.333333");
  expect(JSON.stringify(client.sources)).not.toContain(w);
});
it("does not make uncapped amounts available when a shared cap is null", () => {
  const v = vault.parse({
    address: w,
    name: "tier",
    leverage: 1,
    active: true,
    shareDecimals: 18,
    openIntents: [
      {
        type: "deposit",
        depositAsset: token,
        targetAsset: token,
        totalSupply: "1",
        onChainId: "100",
        depositCap: null,
      },
    ],
  });
  const cal = calendar(asset.parse(basic.items[0]), v);
  expect(cal.windows[0].remainingAbsoluteCapacity).toBeNull();
  expect(cal.withdrawCadence).toBe("Monthly");
});
it("rejects cross-chain and malformed responses", async () => {
  await expect(
    new Api(new Reader(async () => Response.json(basic))).assets(8453),
  ).rejects.toThrow("mismatch");
  await expect(
    new Api(new Reader(async () => Response.json({}))).assets(1),
  ).rejects.toThrow("shape");
});
it("limits chain and slug input", async () => {
  const spy = vi.fn(async () => Response.json({}));
  const a = new Api(new Reader(spy));
  await expect(a.assets(42)).rejects.toThrow("Network");
  await expect(a.state(1, "../unsafe")).rejects.toThrow();
  expect(spy).not.toHaveBeenCalled();
});
it("caches public reads and skips caching wallet paths", async () => {
  const req = vi.fn(async () => Response.json(basic));
  const api = new Api(new Reader(req));
  await Promise.all([api.assets(1), api.assets(1)]);
  await api.assets(1);
  expect(req).toHaveBeenCalledTimes(1);
  await api.portfolio(1, w);
  await api.portfolio(1, w);
  expect(req).toHaveBeenCalledTimes(3);
});
it("preserves debt-free position data", () => {
  const x = positions.parse({ ...meta, items: [{ ...h, currentLtv: 0 }] })
    .items[0];
  expect(metrics(x, 0.9)).toMatchObject({
    proportionalDebtUsd: 0,
    economicLeverage: 1,
    healthFactor: null,
  });
});
