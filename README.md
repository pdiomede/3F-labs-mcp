# 3F Labs MCP · read-only analytics

Independent MCP server for 3F vault analytics on Ethereum and Base. This community project is unaffiliated with 3F Labs. All 12 tools are read-only. You do not need a wallet connection, private key or API token for public LP data.

## Start here on macOS

Use Node.js 26 LTS and npm. In the extracted project directory, run

```sh
node --version
npm ci --ignore-scripts
npm run check
npm run build
npm test
npm run smoke
```

The smoke suite connects a real MCP client to the built server over stdio. It uses public 3F data and a burn address for empty wallet checks. It does not use your own address. Set `SHOW_SAMPLES=1 npm run smoke` for example data. If your environment explicitly requires a trusted outbound proxy, launch with `NODE_USE_ENV_PROXY=1` and your existing proxy configuration.

Use `node dist/index.js` for an MCP client. The process waits silently for JSON-RPC on stdin. For an interactive development UI, run `npx @modelcontextprotocol/inspector node dist/index.js` after reviewing the package. Keep it local.

### Codex

From the repository folder in a shell with Codex CLI installed, register the absolute paths once.

```sh
codex mcp add threef -- "$(command -v node)" "$PWD/dist/index.js"
codex mcp list
```

Alternatively use the following section in your Codex config.toml. Replace both example paths with the actual results of `command -v node` and `pwd`.

```toml
[mcp_servers.threef]
command = "/opt/homebrew/bin/node"
args = ["/absolute/path/3f-mcp/dist/index.js"]
tool_timeout_sec = 120
```

Open a new session and ask it to use threef to list active FalconX vaults. To enable RPC verification use the Node argument `--env-file=/absolute/path/3f-mcp/.env` before the JavaScript path. Save only relevant configuration in that file. See [Codex MCP](https://developers.openai.com/codex/mcp/).

### ChatGPT

See [DEPLOYMENT.md](DEPLOYMENT.md) for a private stdio tunnel or an HTTPS resource server with OAuth. No remote service or plugin is installed by extracting this project.

## What to ask

| Tool | Example |
|---|---|
| get_protocol_overview | Show gross exposure, equity coverage and borrowing by chain. |
| list_vaults | Rank active Base vaults by published net APY. Which tiers are fractional? |
| get_vault_details | For Ethereum JAAA 10×, show the rebate, fees and realized 30-day APY. |
| get_wallet_positions | For my public address, show current debt, equity, 24-hour earnings and risk. Include available cost basis. |
| get_pending_intents | Check pending exits and estimated claim tokens by chain for this public address. |
| get_bridge_costs | For Ethereum FalconX 6.5× show the last 365 days of redemption fees. Include sample count. |
| get_redemption_calendar | Show the actual published withdrawal cutoff and estimated resolution in Rome time. |
| simulate_investment | Model 1,000 USDC in FalconX at 3× for 90 days. |
| simulate_redemption | Run the redemption scenario below and show each financing period. |
| simulate_stress_test | Stress FalconX 6.5× for 90 days plus 31 bridge days at an assumed 6% APR. |
| compare_vaults | Compare 2×, 3× and 6.5× FalconX and 10× JAAA over 180 active days. |
| get_risk_report | Check leverage limits, negative carry and exit risks for Ethereum FalconX 6.5×. |

### Reproducible redemption example

Call `simulate_redemption` with these inputs. The example uses explicit hypothetical rates and dates so it works without network access. The date of the deposit represents the start of earning. In a separate live simulation, omit offline and the underlying, borrowing and fee overrides. Omit unwindDate and bridgeDays only if the API shows an applicable open window.

```json
{
  "chainId": 1, "asset": "FalconX", "leverage": 6.5, "amountUsdc": 1000,
  "offline": true, "underlyingRatePct": 7.9, "underlyingBasis": "apr",
  "borrowAprPct": 6.5, "depositDate": "2027-01-10",
  "redemptionRequestDate": "2027-01-10", "unwindDate": "2027-01-10",
  "bridgeDays": 30, "yieldDays": 30, "bridgeAprPct": 6,
  "scenarioCeilingAprPct": 11.77
}
```

The example isolates 30 financing days. Gross interest is 42.205479 USDC, bridge cost is 27.123288 and net income is 15.082192. At 11.77% APR the net change is −11.001370. The break-even APR is about 9.34%. The high case is an illustrative scenario. No current auction ceiling is assumed.

## Interpretation

- **Rates** — Enter 7.9 for 7.9% in Pct fields. Raw LP fields use decimal fractions. The borrow input is an APR. Use an explicit basis whenever supplying an underlying rate.
- **Timing** — UTC throughout. Published resolution dates and hypothetical sale dates can change. Eligibility, weekends, delayed execution, credit losses and auction availability can affect proceeds.
- **Costs** — Bridge history reports USD fees and principal by day. APR requires a duration assumption. Missing quotes stay unavailable. Modelled returns are scenarios, not guaranteed distributions.
- **Data** — Prefer structuredContent.data and read meta.warnings with it. An unavailable chain is distinct from an empty account. Pooled vault metrics are not direct personal liabilities.
- **Scope** — This project does not execute, sign or prepare transactions. See [security](SECURITY.md), [architecture](ARCHITECTURE.md), [API coverage](API-COVERAGE.md) and [validation](VALIDATION.md).
