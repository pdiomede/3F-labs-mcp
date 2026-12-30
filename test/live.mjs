// Explicit opt-in real network checks. Uses a public burn address, not a user's wallet.
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
const client = new Client({ name: "3f-smoke", version: "1" });
const env = Object.fromEntries(
  Object.entries(process.env).filter(([k]) =>
    /^(PATH|HTTPS_PROXY|HTTP_PROXY|NO_PROXY|NODE_USE_ENV_PROXY|NODE_EXTRA_CA_CERTS|NODE_USE_SYSTEM_CA|CHAIN_IDS|RPC_1|RPC_8453)$/i.test(
      k,
    ),
  ),
);
const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["dist/index.js"],
  env,
});
await client.connect(transport);
const s = { chainId: 1, asset: "FalconX", leverage: 6.5 };
const cash = { ...s, amountUsdc: 1000 };
const addr = { wallet: "0x000000000000000000000000000000000000dEaD" };
const now = new Date().toISOString().slice(0, 10);
let count = 0;
async function run(name, args, verify) {
  try {
    const r = await client.callTool({ name, arguments: args }, undefined, {
      timeout: 100000,
    });
    if (r.isError) throw Error(r.content[0].text);
    const { summary, data, meta } = r.structuredContent;
    assert(meta.sources.length > 0);
    assert(verify(data));
    console.log("PASS", name, summary, meta.warnings.join(" "));
    count++;
    if (process.env.SHOW_SAMPLES === "1") {
      if (name === "get_bridge_costs")
        console.log(JSON.stringify(data.groups[0]));
      if (name === "get_redemption_calendar")
        console.log(
          JSON.stringify(data.windows.filter((x) => x.type === "withdraw")),
        );
      if (name === "get_vault_details")
        console.log(
          "Sampled at",
          meta.generatedAt,
          "block",
          data.state.blockNumber,
          "address",
          data.address,
        );
    }
  } catch (e) {
    console.error("FAIL", name, e.message);
    process.exitCode = 1;
  }
}
try {
  const { tools } = await client.listTools();
  assert.equal(tools.length, 12);
  assert(tools.every((t) => t.annotations?.readOnlyHint));
  await run(
    "list_vaults",
    { limit: 60 },
    (d) =>
      d.total > 0 &&
      d.coverage.every((c) => c && c.loaded === c.discovered) &&
      d.vaults.some((v) => v.registryMatched),
  );
  await run(
    "get_vault_details",
    s,
    (d) => d.registryMatched && d.state?.blockNumber && d.historyPoints > 0,
  );
  await run(
    "get_bridge_costs",
    { ...s, days: 365 },
    (d) => d.groups.length === 1,
  );
  await run("get_redemption_calendar", s, (d) => d.withdrawCadence);
  await run("get_wallet_positions", addr, (d) =>
    d.networks.every((n) => n && Array.isArray(n.positions)),
  );
  await run("get_pending_intents", addr, (d) =>
    d.networks.every((n) => n && Array.isArray(n.results)),
  );
  await run("simulate_investment", cash, (d) => d.borrowedUsdc === 5500);
  await run(
    "simulate_redemption",
    {
      ...cash,
      depositDate: now,
      redemptionRequestDate: now,
      unwindDate: now,
      bridgeDays: 30,
      bridgeAprPct: 6,
    },
    (d) => d.estimate.bridgeCostUsdc > 0,
  );
  await run(
    "simulate_stress_test",
    { ...cash, bridgeDays: 30, bridgeAprPct: 6 },
    (d) => d.rates.length === 4,
  );
  await run(
    "compare_vaults",
    {
      amountUsdc: 1000,
      options: [s, { asset: "JAAA", chainId: 1, leverage: 10 }],
    },
    (d) => d.rows.length === 2,
  );
  await run("get_risk_report", s, (d) => d.healthFactor > 0);
  await run("get_protocol_overview", {}, (d) =>
    d.totals.every((t) => t.vaults > 0),
  );
  console.log(count + "/12 live tool checks passed.");
} finally {
  await client.close();
}
