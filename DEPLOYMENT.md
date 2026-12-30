# Deployment guide

Nothing has been installed on a VPS. Use either the local stdio method or an authenticated HTTPS deployment. All commands assume the project root and Node.js 26.

## 1. Local and private access

Follow README.md to install, build and test. To run stdio in Docker with no published port, use

```sh
docker build -t threef-mcp:local .
docker run --rm -i --read-only --cap-drop ALL threef-mcp:local
```

For direct local development, set optional RPC variables in a private .env and run `node --env-file=.env dist/index.js`.

Register the server in your MCP client with the command `node` and the absolute path to `dist/index.js` as its argument. Check that the client lists 12 read-only tools, then test list_vaults.

A client that runs in the cloud cannot reach a local stdio server. Use the HTTPS deployment below, or a private tunnel if your client supports one. The stdio process has no OAuth layer, so restrict tunnel access to yourself and keep the tunnel credential in a secret manager, never in this repository or a chat.

## 2. Public HTTPS endpoint with OAuth

This project implements the MCP resource server. It does not host a sign-in page or issue tokens.

1. Assign an independent hostname, trusted TLS certificate and isolated backend. Set up an OAuth authorization server with PKCE S256, public authorization-server discovery and a client registration method supported by your MCP client. Configure resource indicators and a dedicated audience equal to the full HTTPS MCP URL including /mcp, with no trailing slash. Configure the 3f:read scope and an access policy restricted to your account. Access tokens must be RS256 or ES256 JWTs with space-separated scope, sub, iss, iat, exp and aud. Use your stable subject ID, not an email alias. Review [MCP authorization](https://modelcontextprotocol.io/specification/latest/basic/authorization).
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

6. In your MCP client, add a remote server with the HTTPS address ending in /mcp and configure OAuth. Copy the exact redirect URI shown by the client into the issuer's allowlist. Do not guess a generic callback. Review the tool permissions and sign in. Use the issuer's logs to resolve scope or audience errors. Refresh discovery after changing schemas.
7. Test a read-only query such as “List the active FalconX tiers on Ethereum with their net APYs and data timestamps.” Verify client discovery and compare against the live 3F app. For Docker, stop just this isolated project with `docker compose down`.

A tunnel or public endpoint is required for cloud access. A local stdio server alone is only accessible to local clients. Neither deployment method has been activated by this build.
