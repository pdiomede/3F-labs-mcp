import { beforeAll, afterAll, it, expect } from "vitest";
import { type Server } from "node:http";
import { once } from "node:events";
import { generateKeyPair, SignJWT } from "jose";
import { application } from "../src/http.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
const env = {
  OAUTH_ISSUER: "https://auth.example.org/",
  OAUTH_JWKS: "https://auth.example.org/keys",
  PUBLIC_ORIGIN: "https://127.0.0.1",
  OAUTH_SUBJECT: "allowed",
};
const keys = await generateKeyPair("ES256");
let listener: Server, url: string;
beforeAll(async () => {
  // Listen on an ephemeral port with a local reverse-proxy stand-in.
  const { createServer } = await import("node:http");
  let app: ReturnType<typeof application>;
  listener = createServer((req, res) => app(req, res));
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const a = listener.address();
  if (!a || typeof a === "string") throw new Error();
  env.PUBLIC_ORIGIN += ":" + a.port;
  url = "http://127.0.0.1:" + a.port;
  app = application(env, [1], async () => keys.publicKey);
});
afterAll(() => {
  listener?.close();
});
const token = (
  sub = "allowed",
  scope = "3f:read",
  aud = env.PUBLIC_ORIGIN + "/mcp",
  expiration = "1m",
) =>
  new SignJWT({ scope })
    .setProtectedHeader({ alg: "ES256" })
    .setSubject(sub)
    .setAudience(aud)
    .setIssuer(env.OAUTH_ISSUER)
    .setIssuedAt()
    .setExpirationTime(expiration)
    .sign(keys.privateKey);
it("fails closed without configuration", () =>
  expect(() => application({}, [1])).toThrow());
it("publishes metadata and 401 challenge", async () => {
  const r = await fetch(url + "/mcp");
  expect(r.status).toBe(401);
  expect(r.headers.get("www-authenticate")).toContain("resource_metadata");
  const meta = await fetch(url + "/.well-known/oauth-protected-resource/mcp");
  expect((await meta.json()).resource).toBe(env.PUBLIC_ORIGIN + "/mcp");
});
it("rejects incorrect audience, subject, expiry, scope and origin", async () => {
  const check = async (t: string) =>
    (await fetch(url + "/mcp", { headers: { authorization: "Bearer " + t } }))
      .status;
  expect(await check(await token("other"))).toBe(401);
  expect(await check(await token("allowed", "other"))).toBe(403);
  expect(await check(await token("allowed", "3f:read", "wrong"))).toBe(401);
  expect(await check(await token("allowed", "3f:read", undefined, "0s"))).toBe(
    401,
  );
  expect(
    (
      await fetch(url + "/mcp", {
        headers: { origin: "https://other.invalid" },
      })
    ).status,
  ).toBe(403);
});
it("negotiates MCP, enumerates read-only tools and calls an offline model over HTTP", async () => {
  const client = new Client({ name: "test", version: "1" });
  const transport = new StreamableHTTPClientTransport(new URL(url + "/mcp"), {
    requestInit: { headers: { Authorization: "Bearer " + (await token()) } },
  });
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    expect(tools.length).toBe(12);
    expect(
      tools.every(
        (t) => t.annotations?.readOnlyHint && !t.annotations.destructiveHint,
      ),
    ).toBe(true);
    const args = {
      asset: "FalconX",
      offline: true,
      leverage: 6.5,
      amountUsdc: 1000,
      underlyingBasis: "apr",
      underlyingRatePct: 7.9,
      borrowAprPct: 6,
      bridgeAprPct: 6,
      bridgeDays: 30,
      yieldDays: 30,
      depositDate: "2027-01-10",
      redemptionRequestDate: "2027-01-10",
      unwindDate: "2027-01-10",
    };
    const result = await client.callTool({
      name: "simulate_redemption",
      arguments: args,
    });
    expect(result.structuredContent).toMatchObject({
      data: { estimate: { netDuringExitUsdc: expect.closeTo(15.08, 2) } },
    });
    const bad = await client.callTool({
      name: "get_vault_details",
      arguments: { asset: "http://bad", leverage: 5 },
    });
    expect(bad.isError).toBe(true);
  } finally {
    await client.close();
  }
});
it("rate limits each forwarded client separately", async () => {
  const from = async (ip: string) =>
    (await fetch(url + "/mcp", { headers: { "x-forwarded-for": ip } })).status;
  for (let i = 0; i < 90; i++) await from("203.0.113.1");
  expect(await from("203.0.113.1")).toBe(429);
  expect(await from("203.0.113.2")).toBe(401);
});
