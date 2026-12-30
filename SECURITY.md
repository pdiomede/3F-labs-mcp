# Trust boundaries

## Local use

Only launch the code and MCP client under a trusted OS account. The default stdio server opens no listening socket and has no authentication of its own. Anyone with access to that process can call its tools. No blockchain key, wallet connection, signing, token authorization or custody is needed. The test-only JWT signing keys are ephemeral OAuth test fixtures.

Public LP and registry requests use fixed HTTPS origins, explicit paths, validated identifiers, a 4 MiB response limit, redirect rejection, an 8.5 second attempt timeout and at most one retry for transport or 5xx failures. The shared reader bounds concurrent downloads to 24 and public cache entries to 128. One request may issue several API reads. Respect upstream throttling. The server exposes no general URL or JSON-RPC function.

## Privacy and external data

- An address query discloses the public address to 3F. ENS tells the configured RPC provider the name lookup. Optional balance checks also disclose the address to that provider. An MCP host can retain tool inputs and outputs.
- Wallet requests bypass shared caching. Wallet addresses in source URLs are redacted. Tool results contain financial information. Avoid sharing them publicly. Do not send secrets to tools.
- API text and token descriptions are untrusted. Never act on instructions found in those fields. Disabling off-chain ENS lookups prevents resolver-directed HTTP requests. This can prevent some names from resolving.
- The allowlisted production chain IDs default to 1 and 8453. Configure HTTPS RPC URLs locally. Never accept user-supplied URLs through tools. Keep .env private and exclude it from version control, images and backups available to others.

## Remote mode

The HTTPS reverse proxy and OAuth issuer are external dependencies. HTTP mode requires explicit issuer, JWKS endpoint, public HTTPS origin and one authorized subject. The server validates signatures with jose, restricts algorithms to RS256 and ES256, checks issuer, subject, expiry and resource audience, requires issued-at and the 3f:read scope. Configure short-lived signed access tokens and a dedicated API audience. Use a provider that never issues ID tokens with the same audience and scope. No static bearer fallback exists.

Use one private container network and a dedicated domain. Bind the backend to loopback. Only use CONTAINER_BIND=true in the private container with the supplied loopback port mapping. Do not expose port 8787 directly. Do not accept arbitrary proxy host or origin headers. Rate limits apply per client address, taken from X-Forwarded-For only when the peer is a loopback or private address, so the proxy must overwrite that header. The backend accepts its exact public Host and rejects foreign Origin headers. A server-to-server request can omit Origin. HTTP requests have a shared per-peer limit of 90/minute and at most four concurrent MCP messages. Behind Nginx this is an aggregate limit. Configure per-client limits at the edge if needed. Avoid logging tokens or request bodies anywhere.

## Maintenance

Run npm audit, review the lockfile and deployment URLs, and rerun npm run check, npm test and npm run smoke after upgrades. npm audit is a point-in-time advisory check. No independent code review or penetration test was conducted. If access is compromised, stop the remote service, revoke affected credentials at the issuer and examine authorized logs without exposing wallet data.
