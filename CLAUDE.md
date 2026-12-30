# 3F Labs MCP

Read-only MCP server for 3F vaults (TypeScript, ESM, Node 26). This is a public repository.

## Commands

```sh
npm ci --ignore-scripts
npm run check   # type check source and tests
npm test        # Vitest, no network needed
npm run build   # output in dist/
npm run smoke   # live calls to all 12 tools, needs a build and network
```

## Layout

- `src/index.ts`: entry point, stdio or `--http`
- `src/http.ts`: OAuth-protected Streamable HTTP
- `src/tools.ts`: registers the 12 tools
- `src/api.ts`, `src/schema.ts`: upstream reads and validation
- `src/catalog.ts`, `src/portfolio.ts`, `src/chain.ts`: vaults, wallets, RPC reads
- `src/finance.ts`, `src/simulate.ts`: calculations and simulations

Formulas are in `ARCHITECTURE.md`, upstream endpoints in `API-COVERAGE.md`, security model in `SECURITY.md`.

## Rules

- Read-only: no signing, transaction submission or private keys.
- Report missing data as null or a warning, never as zero.
- Use Decimal for financial math and bigint for token amounts.
- Show user-safe errors by throwing `Problem`.
- Never cache or log wallet reads.
- Add a regression test with every bug fix.

## Releases

Update the version in `package.json`, `package-lock.json`, `src/tools.ts` and `README.md`. Keep `CHANGELOG.md` brief.
