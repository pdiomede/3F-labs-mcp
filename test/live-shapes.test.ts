import { describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Api, Reader } from "../src/api.js";
import { catalog, selection } from "../src/catalog.js";
import { bridgeStats } from "../src/finance.js";
import { makeServer } from "../src/tools.js";

// Shapes below mirror responses observed from the LP gateway.
const pm = "0x0000000000000000000000000000000000000002";
const meta = { chainId: 1, blockNumber: "1" };
const usdc = { address: pm, symbol: "USDC", decimals: 6 },
  wrapped = { address: pm, symbol: "wEX", decimals: 18 },
  share = { address: pm, symbol: "EX-2X", decimals: 18 };
const future = Math.floor(Date.now() / 1000) + 86400;
const intent = {
  onChainId: "1",
  type: "deposit",
  depositAsset: usdc,
  targetAsset: share,
  depositCap: "5000000",
  totalSupply: "1000000",
  resolveStart: future + 100,
};
const tier = {
  address: pm,
  name: "tier",
  leverage: 2,
  active: true,
  shareDecimals: 18,
  openIntents: [] as object[],
};
const reader = (openIntents: object[] = [], active = true) =>
  new Reader(async (url) => {
    const u = String(url);
    if (u.includes("deployments")) return Response.json({}, { status: 404 });
    return u.includes("/state")
      ? Response.json({
          ...meta,
          slug: "example",
          vaults: [{ ...tier, openIntents }],
        })
      : Response.json({
          ...meta,
          items: [{ slug: "example", asset: "EX", active }],
        });
  });
const list = async (openIntents: object[]) => {
  const r = await catalog(new Api(reader(openIntents)), [1], {});
  if (!("vaults" in r)) throw new Error();
  return r.vaults[0];
};

describe("list_vaults windows", () => {
  it("reports USDC capacity, not an earlier in-kind window", async () => {
    const v = await list([
      {
        ...intent,
        depositAsset: wrapped,
        depositCap: "0",
        totalSupply: "0",
        resolveStart: future,
      },
      intent,
    ]);
    expect(v).toMatchObject({ depositCapRemaining: "4", capUnit: "USDC" });
  });
  it("does not print an effectively unlimited cap as capacity", async () => {
    const v = await list([{ ...intent, depositCap: "4" + "5".repeat(74) }]);
    expect(v.depositCapRemaining).toBeNull();
  });
  it("exposes a withdrawal lock that precedes the cutoff", async () => {
    const v = await list([
      {
        ...intent,
        type: "withdraw",
        depositAsset: share,
        targetAsset: usdc,
        nextPotentialLockAt: future,
        resolveStart: future + 864000,
        estimatedResolveAt: future + 86400,
      },
    ]);
    expect(v.nextWithdrawalLock).toBe(new Date(future * 1000).toISOString());
  });
});

it("warns when the asset itself is inactive", async () => {
  const api = new Api(reader([], false));
  await selection(api, { chainId: 1, asset: "EX", leverage: 2 });
  expect([...api.warnings].join(" ")).toContain("Inactive");
});

it("accepts bridge rows whose direction is null", async () => {
  const row = { timestamp: 1, amount: 100, fee: 1, auctions: 1 };
  const api = new Api(
    new Reader(async () =>
      Response.json([
        { ...row, direction: null },
        { ...row, direction: "redemption" },
      ]),
    ),
  );
  const rows = await api.costs(1, pm, 30);
  expect(bridgeStats(rows, "redemption").usableDays).toBe(1);
});

describe("cache", () => {
  it("does not keep a malformed response", async () => {
    let n = 0;
    const api = new Api(
      new Reader(async () =>
        Response.json(n++ ? { ...meta, items: [] } : { error: "busy" }),
      ),
    );
    await expect(api.assets(1)).rejects.toThrow("shape");
    await expect(api.assets(1)).resolves.toMatchObject({ items: [] });
  });
  it("holds a full protocol overview", async () => {
    const fetcher = vi.fn(async () => Response.json({ ok: true }));
    const r = new Reader(fetcher);
    for (let round = 0; round < 2; round++)
      for (let i = 0; i < 80; i++)
        await r.get("https://example.org/" + i, 1, false);
    expect(fetcher).toHaveBeenCalledTimes(80);
  });
});

it("returns the data as text for clients without structured output", async () => {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const server = makeServer(reader([intent]), [1]),
    client = new Client({ name: "test", version: "1" });
  await Promise.all([server.connect(a), client.connect(b)]);
  try {
    const r = await client.callTool({ name: "list_vaults", arguments: {} });
    const text = (r.content as { text: string }[]).map((x) => x.text);
    expect(text[0]).toContain("1 matching tiers");
    expect(JSON.parse(text[1])).toEqual(r.structuredContent);
  } finally {
    await client.close();
  }
});
