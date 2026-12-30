# Run locally or connect ChatGPT

Nothing has been installed on a VPS. Use either the local stdio method or an authenticated HTTPS deployment. All commands assume the project root and Node.js 26.

## 1. Local and private access

Follow README.md to install, build and test. To run stdio in Docker with no published port, use

```sh
docker build -t threef-mcp:local .
docker run --rm -i --read-only --cap-drop ALL threef-mcp:local
```

For direct local development, set optional RPC variables in a private .env and run `node --env-file=.env dist/index.js`. For ChatGPT, a private tunnel is the simplest option if your account supports it.

1. Follow [Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) to create a tunnel in your authorized project and install the official tunnel-client. Use the Platform setup page for the tunnel credential and tunnel ID. Keep the credential in your secret manager. Do not put it in this repository or into chat.
2. With the client credential configured as instructed by the Platform, export TUNNEL_ID in your shell. Run the following in a project path without spaces.

```sh
tunnel-client init --sample sample_mcp_stdio_local --profile threef \
  --tunnel-id "$TUNNEL_ID" --mcp-command "$(command -v node) $PWD/dist/index.js"
tunnel-client doctor --profile threef --explain
tunnel-client run --profile threef
```

3. Keep the tunnel client running. In ChatGPT Plugins select + → Add custom MCP server. Name it 3F Analytics. Choose Tunnel, then select the tunnel or enter its ID. Use the tunnel's access controls for this stdio process. There is no separate OAuth layer on stdio. Limit tunnel access to yourself.
4. Review the permissions, select Create as a plugin, check the 12 read-only tools and test list_vaults. The interface and availability vary by account and workspace policy. See [Connect and test](https://developers.openai.com/plugins/deploy/connect-chatgpt).

## 2. Public HTTPS endpoint with OAuth

This project implements the MCP resource server. It does not host a sign-in page or issue tokens.

1. Assign an independent hostname, trusted TLS certificate and isolated backend. Set up an OAuth authorization server with PKCE S256, public authorization-server discovery and a client registration method supported by your ChatGPT account. Configure resource indicators and a dedicated audience equal to the full HTTPS MCP URL including /mcp, with no trailing slash. Configure the 3f:read scope and an access policy restricted to your account. Access tokens must be RS256 or ES256 JWTs with space-separated scope, sub, iss, iat, exp and aud. Use your stable subject ID, not an email alias. Review [OpenAI OAuth](https://developers.openai.com/plugins/build/auth) and [MCP authorization](https://modelcontextprotocol.io/specification/latest/basic/authorization).
2. In a new installation copy the template and restrict permissions. Replace the sample values with your public HTTPS origin without a path, the exact issuer string including any trailing slash, the trusted JWKS endpoint and your permitted subject. Configure optional RPC endpoints separately. Never enter private keys.

```sh
cp -n .env.example .env
chmod 600 .env
```

3. Run only one of these methods. For a local process use `node --env-file=.env dist/index.js --http`. For Docker use

```sh
docker compose config --quiet
docker compose up --build -d
docker compose ps
```

4. Adapt deploy/nginx.conf.example as a separate virtual host on your own machine. Confirm domain, certificates and loopback port. Check configuration with `sudo nginx -t` before an authorized graceful reload. Keep the upstream private. The proxy must overwrite X-Forwarded-For with the client address, as in the template, or all visitors share one rate limit. The endpoint is stateless Streamable HTTP using POST with JSON responses. GET on /mcp is not an event stream.
5. Check the public metadata and the unauthorized challenge from a trusted terminal. Set PUBLIC_ORIGIN for these shell commands.

```sh
curl -fsS "$PUBLIC_ORIGIN/.well-known/oauth-protected-resource/mcp"
curl -i "$PUBLIC_ORIGIN/mcp"
```

Expect a JSON resource document and HTTP 401 with WWW-Authenticate. If these fail, correct the origin, TLS, Host forwarding or issuer metadata before proceeding.

6. In ChatGPT Plugins select + → Add custom MCP server. Choose a public endpoint, enter the HTTPS address ending in /mcp and configure OAuth. Copy the exact redirect URI shown by the management page into the issuer's allowlist. Do not guess a generic callback. Review tool permissions, create the plugin and sign in. Use the issuer's logs to resolve scope or audience errors. Refresh discovery after changing schemas.
7. Test a read-only query such as “Use 3F Analytics to list the active FalconX tiers on Ethereum with their net APYs and data timestamps.” Verify client discovery and compare against the live 3F app. For Docker, stop just this isolated project with `docker compose down`.

A tunnel or public endpoint is required for cloud access. A local stdio server alone is only accessible to local clients. Neither deployment method has been activated by this build.
