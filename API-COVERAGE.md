# Data sources and contract coverage

Reviewed 30 December 2026 using [3F](https://3f.xyz), the [app](https://app.3f.xyz), [LLM index](https://docs.3f.xyz/llms.txt), full protocol documentation, [deployment API](https://docs.3f.xyz/developer/deployments-api/), [LP reference](https://lp.3f.xyz/docs) and its [OpenAPI document](https://lp.3f.xyz/docs/json). Current OpenAPI info version 0.0.1. Use src/schema.ts for the runtime-validated subset.

The LP base is https://lp.3f.xyz/v2/chains/{chainId}. V1 covers the legacy chain. Chain-scoped v2 is used here for both Ethereum and Base. Only GET operations below are invoked. Supported query parameters refer to the upstream service. MCP tools restrict which parameters are exposed.

| GET path | Query | Returned data and handling |
|---|---|---|
| /assets | categories, settlement, leverage, apy, sortBy, sortDir | Block, chain and asset items. Client applies sorting and filtering after reading tiers. |
| /assets/{slug}/state | optional address omitted | Slug, block, vaults, leverage, effective fees, current APY, components, deposits and open intents. |
| /vaults/{address}/state | none | Collateral and debt token/balance, PM supply, oracle price, target and actual leverage/LTV. |
| /vaults/{address}/history-range | from, to | Daily price per share, deposits, debt, exposure, LTV, leverage and borrow rate. Latest ten rows shown plus coverage count. |
| /vaults/{address}/bridge-costs | from, to | UTC day, direction, bridged USD principal, nullable fee USD and auction count. Inclusive ISO date bounds. |
| /portfolio/{wallet} | none | Account leverage and lending summaries including earnings, realized amounts and accuracy when supplied. |
| /portfolio/{wallet}/positions | none | Block and position or receipt items with value, risk and P&L. Kept distinct. |
| /portfolio/{wallet}/positions/{vault}/history | none | Daily raw shares, cost basis, value and P&L. Optional on request. |
| /intents/{asset} | address, nonZeroOnly, page, pageSize, optional vault and state | Paginated deposits and withdrawals. Uses nonzero wallet filter, up to 4 × 50 per slug, at most 40 expanded receipts per chain. |
| /intents/{id}/state | none | IDs, remaining token balances and supply for pro-rata estimates. |
| /protocol | none | Facility, Morpho and factory contracts for the selected network. |

Additional documented GET routes were evaluated but are not exposed as MCP tools.

| Endpoint | Parameters and result |
|---|---|
| /assets/{slug} | Asset metadata, links and underlying token descriptors. |
| /assets/{slug}/history-range | Inclusive from and optional to, NAV and AUM observations. |
| /portfolio/{wallet}/history | Required metric deposited, earnings or apy, optional period 7D, 1M, 3M or ALL. Returns timestamp and value pairs. |
| /portfolio/{wallet}/activity | Optional page and pageSize. Paginated activity and transaction hashes. |
| /activity/{asset} | Optional page, pageSize, user, vault. Public per-asset activity used only for a one-time validation sample. |
| /health and / | Service health and root metadata. |

Test-run and mutation APIs are excluded. [Deployment registry](https://docs.3f.xyz/deployments.json) version 1 supplies networks, proxy addresses and markets. Join on chain and address. The registry status is advisory. Default enabled networks are 1 and 8453. Extend CHAIN_IDS only after confirming a chain is a production deployment. New assets on enabled networks are discovered through the LP catalog. Registry-only managers are reported separately.

## Restrictions and documented uncertainties

- See [cash redemption](https://docs.3f.xyz/protocol/flows/cash-redemption/) and [manual redemption](https://docs.3f.xyz/protocol/guides/manual-redeem/). The walkthrough illustrates mGLO. Its precise timing does not establish a FalconX calendar.
- No additional exit fee is modeled. The 11.77% APR scenario is an illustrative input. The LP fields do not establish a current auction cap.
- Standard positive-rate Pareto withdrawals can include projected next-epoch interest. Early redemption, buffers, defaults and exceptional settlements differ. Actual entitlement, price and chargeable days must be determined at settlement.
- The 3F auction status documentation describes returning to SOLVABLE after insufficient liquidity or backoff. It does not guarantee a user's automatic rollover, a particular resolution date or a filled auction. The API exposes estimated times rather than a full future business calendar. No hard latest bound, independent liquidity, definitive current cap or claim guarantee is inferred.
- Bridge costs are aggregated. No per-wallet bridge APR, realized loan term or binding pre-lock estimate is exposed in the validated fields. Daily fee can be missing. Historical APR estimates require an explicit duration.
- The API's baseApy is annualized from historical NAV. borrowRate is a trailing average APR. Forward currentApy includes collateral rebates and fees. realizedApy30d excludes out-of-share rebates. Raw history and component rates are fractions. Arithmetic that ignores rebates can disagree with the app.
- A registry mismatch, null cost basis or missing snapshot is reported without fabricating a substitute. Balances use snapshots, not a reconstruction of every historical transfer. An RPC verifies ERC-20 share counts only, not off-chain solvency, fund settlement or liquidation prices.
