# Changelog

## v0.0.4 (2026-12-31)

- **HTTP:** rate limits now apply per visitor, so anonymous traffic can no longer lock out the owner. Existing nginx setups must add the `X-Forwarded-For` line from the template.

## v0.0.3 (2026-12-31)

Data accuracy and compatibility release with 8 bug fixes.

- **Clients:** full results now reach MCP clients that only read text.
- **Vaults:** correct USDC deposit capacity, no false figures for unlimited caps, earlier withdrawal locks shown, and inactive assets flagged.
- **Reliability:** bridge history accepts unclassified entries, bad responses are not cached, and overviews no longer overflow the cache.

## v0.0.2 (2026-12-30)

Reliability release with 8 bug fixes.

- **Simulations:** vault comparison rejects impossible yield periods and no longer fails when one option loses all equity.
- **Coverage:** no more false "incomplete" or "registry mismatch" flags.
- **Wallets:** mistyped checksummed addresses are rejected, share checks no longer skip silently, and failed intent reads are not shown as zero.
- **HTTP:** oversized requests return 413.

## v0.0.1 (2026-12-30)

Initial release with 12 read-only MCP tools.

- Discover and compare 3F vaults on Ethereum and Base.
- Track public wallet positions, pending requests and estimated claims.
- Review historical bridge costs and redemption windows.
- Simulate investment returns, withdrawal costs and market stress.
- Connect through local stdio or authenticated Streamable HTTP.
