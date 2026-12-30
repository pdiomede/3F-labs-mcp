# Architecture and financial assumptions

## Components

- `src/index.ts` selects stdio or stateless HTTP. `src/http.ts` validates the deployment and OAuth access token before accepting MCP requests.
- `src/tools.ts` registers the twelve tools with the official TypeScript SDK and read-only annotations. Each tool creates its own provenance and warning collector. The MCP client receives summary text and structured data.
- `src/api.ts` builds allowlisted URLs, validates chain identity, bounds reads, coalesces identical public requests and caches public responses. The OpenAPI subset in `src/schema.ts` strips extra fields. Wallet reads bypass the cache.
- `src/catalog.ts` joins LP states to deployment proxy addresses by network, never by display name alone. It distinguishes active and legacy managers. Market IDs are integration-level candidates, not an assertion that every tier uses every market.
- `src/portfolio.ts` processes indexed positions and receipts separately. `src/chain.ts` can verify ERC-20 balances and supply at one block and resolve on-chain ENS.
- `src/finance.ts` uses Decimal with 42 significant digits. Token amounts use bigint until formatting. `src/simulate.ts` combines these models with live quotes or explicit inputs.

## Financial model

Let E be initial USDC equity, L the target multiple, C = E × L gross collateral, and B = C − E debt. The fixed-exposure model assumes USDC at par. It ignores gas, repeated retargeting, liquidation trades, slippage and default. Holding principal and debt constant through unwind makes the assumptions auditable. Actual positions may drift and continue to incur debt interest.

Active annualized carry uses ln(1 + base APY) for a compounded underlying quote, or the supplied APR directly. Gross income is C times this rate. Subtract B times borrow APR and C times the management rate. Performance fees are modeled on positive gains after financing and management, assuming the high-water mark is met. Add the modeled equity-based rebate. Multiply the result by active days / 365. The displayed monthly average is the annual amount divided by 12.

Effective annualized return is (final economic value / initial equity) raised to 365 / elapsed days, minus one. It is unavailable when duration or final value makes that calculation inappropriate. Annualizing a short interval can magnify small changes. Projected active returns differ from the official forward APY due to fee timing, compounding, rebates and changes in leverage. The official forward quote already incorporates fees. The engine starts with underlying rates instead of deducting those fees again from the quote.

The assumed active phase includes any wait between request and unwind. Once the model unwinds, bridge interest replaces Morpho financing. Underlying income uses C × APR × earning days / 365 or C × ((1 + APY) raised to earning days / 365 − 1). Subtract B × bridge APR × financing days / 365. A longer settlement delay can add costs after interest stops. The exit break-even rate divides settlement income by B and annualizes over financing days. A 1× position has no such rate.

3F's historical data aggregates settlements by direction and UTC day. Daily cost percentage is fee / principal × 100. Quantiles interpolate linearly over equally weighted valid days. Weighted cost uses the sum of known fees divided by their matching principal. The historical projection assumes past financing durations equal the scenario duration. This produces fee scenarios, not observations of the true auction rates. Fees can reflect contractual day rounding. Do not reverse-engineer actual APR or a guaranteed maximum from these figures.

For risk estimates, LTV equals debt divided by collateral. A fixed-debt health proxy is LLTV / LTV. The price decline to threshold equals 1 − LTV / LLTV. The model omits partial liquidation, oracle lag, discounts and pre-liquidation safeguards. Risk reports pair actual pooled LTV with a separate hypothetical 1,000 USDC stress case at target leverage.

## Data reconciliation

A wallet position with current LTV l and marked equity e has proportional exposure e/(1−l). Deduct e for attributed debt. This estimate never assigns the full pool's borrowing to the user. Balance verification compares a recent RPC block with the LP index and may show temporary discrepancies. Only matching share counts can supply a historical cost basis. Lifetime P&L can include withdrawn gains. Separate realized earnings are shown only when supplied at account level.

For a resolved receipt, multiply each remaining token balance by wallet receipt units and divide by receipt supply, flooring in raw units. Both IDs must match. These amounts can include unredeemed shares. No transaction is submitted. The wallet summary and intent outputs overlap and must never be summed together.

The LP gateway and the deployment registry update at different times. Never treat a missing block, fee, timestamp or snapshot as zero. Public chain results can reflect different blocks. Catalog-only addresses stay visible with provenance warnings.
