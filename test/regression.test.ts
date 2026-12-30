import { afterEach, describe, expect, it, vi } from "vitest";
import { createServer } from "node:http";
import { once } from "node:events";
import { generateKeyPair, SignJWT } from "jose";
import { Api, Reader } from "../src/api.js";
import { catalog } from "../src/catalog.js";
import { wallet } from "../src/chain.js";
import { holdings, pending } from "../src/portfolio.js";
import { compare, compareSchema } from "../src/simulate.js";
import { application } from "../src/http.js";

const w = "0x0000000000000000000000000000000000000001",
  pm = "0x0000000000000000000000000000000000000002";
const meta = { chainId: 1, blockNumber: "1" };
const items = [{ slug: "example", asset: "EX", active: true }];
const tier = {
  address: pm,
  name: "tier",
  leverage: 2,
  active: true,
  shareDecimals: 18,
  openIntents: [],
};
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const option = {
  asset: "EX",
  offline: true,
  leverage: 2,
  underlyingRatePct: 5,
  underlyingBasis: "apr" as const,
  borrowAprPct: 4,
  bridgeAprPct: 6,
  bridgeDays: 10,
  yieldDays: 10,
};

describe("compare_vaults", () => {
  it("rejects yield days longer than the bridge period", async () => {
    const p = compareSchema.parse({
      amountUsdc: 1000,
      options: [option, { ...option, yieldDays: 100 }],
    });
    await expect(compare(new Api(new Reader()), p)).rejects.toThrow(
      "yieldDays",
    );
  });
  it("keeps other options when one depletes its equity", async () => {
    const api = new Api(new Reader());
    const p = compareSchema.parse({
      amountUsdc: 1000,
      days: 3650,
      options: [
        option,
        { ...option, leverage: 10, underlyingRatePct: 0, borrowAprPct: 20 },
      ],
    });
    const r = await compare(api, p);
    expect(r.rows[0].redemption).not.toBeNull();
    expect(r.rows[1].redemption).toBeNull();
    expect([...api.warnings].join(" ")).toContain("depleted");
  });
});

describe("catalog", () => {
  const registry = {
    schemaVersion: 1,
    generatedAt: "2027-01-01",
    networks: [],
    markets: [],
    contracts: [
      {
        chainId: 1,
        address: pm,
        kind: "PositionManager",
        layer: "proxy",
        label: "tier",
        integration: { id: "example", label: "Example" },
      },
    ],
  };
  const reader = (stateStatus = 200, registryStatus = 200) =>
    new Reader(async (url) => {
      const u = String(url);
      if (u.includes("deployments"))
        return Response.json(registry, { status: registryStatus });
      if (u.includes("/state"))
        return Response.json(
          { ...meta, slug: "example", vaults: [tier] },
          { status: stateStatus },
        );
      return u.includes("/8453/")
        ? Response.json({ chainId: 8453, blockNumber: "1", items: [] })
        : Response.json({ ...meta, items });
    });
  it("treats an asset missing on one chain as complete coverage", async () => {
    const api = new Api(reader());
    const r = await catalog(api, [1, 8453], { asset: "EX" });
    expect(r.dataComplete).toBe(true);
    expect([...api.warnings]).toEqual([]);
  });
  it("does not report a registry mismatch after a failed load", async () => {
    const api = new Api(
      new Reader(async (url) => {
        const u = String(url);
        if (u.includes("deployments")) return Response.json(registry);
        if (u.includes("/bad/state")) return Response.json({}, { status: 404 });
        if (u.includes("/state"))
          return Response.json({
            ...meta,
            slug: "other",
            vaults: [{ ...tier, address: w }],
          });
        return Response.json({
          ...meta,
          items: [
            { slug: "other", asset: "OT", active: true },
            { slug: "bad", asset: "BAD", active: true },
          ],
        });
      }),
    );
    const r = await catalog(api, [1], {});
    expect("registryOnly" in r && r.registryOnly).toEqual([]);
  });
  it("does not report a registry mismatch without a registry", async () => {
    const api = new Api(reader(200, 404));
    const r = await catalog(api, [1], {});
    expect(r.outOfRegistry).toEqual([]);
  });
});

describe("wallet data", () => {
  it("rejects a mixed-case address with a bad checksum", async () => {
    await expect(
      wallet(
        new Api(new Reader()),
        "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045",
      ),
    ).resolves.toBeDefined();
    await expect(
      wallet(
        new Api(new Reader()),
        "0xD8dA6BF26964aF9D7eEd9e03E53415D37aA96045",
      ),
    ).rejects.toThrow("checksum");
  });
  it("verifies shares even when risk limits are unavailable", async () => {
    vi.stubEnv("RPC_1", "https://node.example.org/");
    vi.stubGlobal("fetch", async (_u: unknown, init: RequestInit) => {
      const q = JSON.parse(String(init.body));
      const result =
        q.method === "eth_chainId"
          ? "0x1"
          : q.method === "eth_blockNumber"
            ? "0x20"
            : "0x" + "64".padStart(64, "0");
      return Response.json({ jsonrpc: "2.0", id: q.id, result });
    });
    const api = new Api(
      new Reader(async (url) =>
        String(url).endsWith("/positions")
          ? Response.json({
              ...meta,
              items: [
                {
                  type: "position",
                  chainId: 1,
                  assetSlug: "example",
                  balance: "100",
                  vaultAddress: pm,
                },
              ],
            })
          : Response.json({}, { status: 404 }),
      ),
    );
    const r = await holdings(api, 1, w, true, false);
    expect(r.positions[0].onchain?.matchesIndexedBalance).toBe(true);
  });
  it("fails a network whose intent reads all fail", async () => {
    const api = new Api(
      new Reader(async (url) =>
        String(url).endsWith("/assets")
          ? Response.json({ ...meta, items })
          : Response.json({}, { status: 404 }),
      ),
    );
    await expect(pending(api, 1, w)).rejects.toThrow("Intent");
  });
});

it("answers an oversized HTTP body with 413", async () => {
  const keys = await generateKeyPair("ES256");
  let app: ReturnType<typeof application>;
  const server = createServer((req, res) => app(req, res));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const a = server.address() as { port: number };
  const origin = "https://127.0.0.1:" + a.port;
  app = application(
    {
      PUBLIC_ORIGIN: origin,
      OAUTH_ISSUER: "https://auth.example.org/",
      OAUTH_JWKS: "https://auth.example.org/keys",
      OAUTH_SUBJECT: "allowed",
    },
    [1],
    async () => keys.publicKey,
  );
  const token = await new SignJWT({ scope: "3f:read" })
    .setProtectedHeader({ alg: "ES256" })
    .setSubject("allowed")
    .setAudience(origin + "/mcp")
    .setIssuer("https://auth.example.org/")
    .setIssuedAt()
    .setExpirationTime("1m")
    .sign(keys.privateKey);
  try {
    const r = await fetch("http://127.0.0.1:" + a.port + "/mcp", {
      method: "POST",
      headers: {
        authorization: "Bearer " + token,
        "content-type": "application/json",
      },
      body: JSON.stringify({ x: "a".repeat(40000) }),
    });
    expect(r.status).toBe(413);
  } finally {
    server.close();
  }
});
