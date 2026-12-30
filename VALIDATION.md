# Verification report · 30 December 2026

## Checks performed

| Check | Result |
|---|---|
| Clean install from lock, macOS arm64, Node 26.9.0 | 163 packages installed, 164 audited, no reported advisories at test time |
| TypeScript strict source and test check, production build | Passed |
| Vitest | 25 passed in four suites |
| MCP over stdio | Client handshake, read-only annotations and all 12 tools passed against live public inputs |
| HTTP integration | Local loopback, SDK client with test OAuth JWT, discovery, tool call, invalid input and 401/403 checks passed |
| RPC methods | Mocked RPC verified exact read methods, block pinning and rejection of the wrong chain |
| Wallet accounting | Empty public address on both chains. Additional sample from the public 3F activity feed returned two positions with basis and one receipt. No sample address stored here. Resolved claim math tested with fixtures. |
| Docker Compose | YAML parsed, loopback port checked. No Docker runtime available |
| External services | No live OAuth provider, public HTTPS endpoint, ENS resolver, production RPC, Codex registration, ChatGPT installation or VPS deployment tested |

The four suites cover financial fixtures and shocks, gateway and portfolio accounting, RPC read constraints, and authenticated HTTP. Local test keys and simulated responses are confined to tests. Run npm run smoke to repeat the twelve live calls. Results and registry coverage can change each block.

## Live examples

On 30 December 2026 at 22:12 UTC the LP API returned 56 active tiers and 58 tiers including inactive managers. Ethereum returned 43 total and Base 15 total. The registry still marked Base Soon and contained an Ethereum USCC 1× manager absent from the LP catalog. Two inactive LP entries lacked matching proxies. The overview intentionally signaled partial reconciliation.

The Ethereum FalconX 6.5× manager at block 26746011 was 0x15ad372AA8b288FFAb36f3E260f8f41F03b23a62. The published forward APY was about 13.74%. The current pool LTV was about 84.23%. The current tier multiple and realized leverage may differ.

The 365-day bridge query for this manager returned two usable redemption settlement days (29 May and 31 August 2026). The combined known fee was 774.539637 USD on 135,198.089611 USD of principal, about 0.5729% of bridged principal. That percentage covers the observed financing periods. It is not an annual rate. Two observations cannot establish a dependable forecast.

### January scenario using a live withdrawal intent

Input to simulate_redemption, with bridge rates supplied as hypothetical assumptions

```json
{
  "chainId": 1, "asset": "FalconX", "leverage": 6.5,
  "amountUsdc": 1000, "depositDate": "2027-01-10",
  "redemptionRequestDate": "2027-01-12",
  "bridgeAprPct": 6, "scenarioCeilingAprPct": 11.77
}
```

The catalog specified instant deposits and monthly withdrawals. Withdrawal intent 12650 showed an indexed cutoff of 29 January 2027 at 05:13 UTC and estimated resolution on 1 March 2027 at 05:13 UTC. Eligibility and execution were not tested.

The model assumed earning starts January 10, Morpho debt is repaid at cutoff after 19 active days, and all 31 bridge days earn underlying income. It held the observed base APY of 8.0166%, borrowing APR of 6.5956% and 0.15% gross management rate constant during the active phase. The position has 6,500 USDC in gross exposure and 5,500 USDC in debt.

| USDC | 6% assumed bridge APR | 11.77% high-case input |
|---|---:|---:|
| Net income before unwind | 6.70 | 6.70 |
| Underlying interest during bridge | 42.71 | 42.71 |
| Financing cost | 28.03 | 54.98 |
| Net change during bridge | +14.68 | −12.27 |
| Final modeled economic value | 1,021.39 | 994.43 |

The modeled exit break-even rate was 9.14% APR. The rate actually charged is unknown before the auction. The separate 7.90% simple-APR unit fixture in README.md deliberately uses different inputs. No deposits, withdrawals or wallet connections were made.
