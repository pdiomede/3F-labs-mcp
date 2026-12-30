# 3F Labs MCP

**v0.0.3** · [MIT License](LICENSE.md)

This is independent work by Paolo Diomede. The project is not affiliated with, endorsed by, or maintained by 3F Labs.

A read-only Model Context Protocol (MCP) server for exploring [3F](https://3f.xyz) vaults on Ethereum and Base. Its 12 tools let you compare yields, monitor public wallet positions, inspect redemption windows and simulate leverage and bridge costs.

No wallet connection or private key is required. The server cannot sign or submit transactions.

## Quick start

Install Node.js 26 LTS, then run the following commands.

```sh
git clone https://github.com/pdiomede/3F-labs-mcp.git
cd 3F-labs-mcp
npm ci --ignore-scripts
npm run build
npm test
```

## Connect

The server works with any MCP client.

**Local (stdio):** register this command in your client, using the absolute path to the project.

```json
{
  "mcpServers": {
    "threef": {
      "command": "node",
      "args": ["/absolute/path/to/3F-labs-mcp/dist/index.js"]
    }
  }
}
```

The configuration format varies between clients.

**Remote (Streamable HTTP):** for Docker or authenticated HTTPS, see the [deployment guide](DEPLOYMENT.md).

## Try it

- Compare FalconX, mGLO and JAAA over 180 days with 10,000 USDC.
- Show my pending withdrawals for a public wallet address.
- Estimate how a 2 percentage point rise in borrowing rates affects a 3× position.

Simulations depend on the assumptions you supply. Actual bridge rates and settlement dates can change.

[Changelog](CHANGELOG.md) · [API coverage](API-COVERAGE.md) · [Security](SECURITY.md) · [Calculations](ARCHITECTURE.md)
