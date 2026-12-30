import express from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { Reader } from "./api.js";
import { makeServer } from "./tools.js";

function https(value: string | undefined) {
  if (!value)
    throw new Error("Missing HTTPS resource or identity configuration");
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error(
      "Expected HTTPS URL without credentials, query or fragment",
    );
  return url;
}
export function application(
  env: NodeJS.ProcessEnv,
  chains: number[],
  testKey?: JWTVerifyGetKey,
) {
  const app = express(),
    reader = new Reader();
  const origin = https(env.PUBLIC_ORIGIN);
  if (origin.pathname !== "/")
    throw new Error("PUBLIC_ORIGIN cannot include a path");
  const issuer = env.OAUTH_ISSUER!,
    jwks = https(env.OAUTH_JWKS);
  https(issuer);
  const subject = env.OAUTH_SUBJECT;
  if (!subject) throw new Error("Configure one authorized OAuth subject");
  const keys = testKey ?? createRemoteJWKSet(jwks, { timeoutDuration: 5000 });
  const scope = "3f:read",
    resource = origin.origin + "/mcp",
    metaPath = "/.well-known/oauth-protected-resource/mcp";
  app.disable("x-powered-by");
  // Rate limits need the real client address. Accept X-Forwarded-For only from
  // a proxy on this machine or a private network, never from public peers.
  app.set("trust proxy", ["loopback", "uniquelocal"]);
  app.use(helmet());
  app.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  app.use((req, res, next) => {
    if (
      req.headers.host !== origin.host ||
      (req.headers.origin && req.headers.origin !== origin.origin)
    ) {
      res.sendStatus(403);
      return;
    }
    next();
  });
  app.use(
    rateLimit({
      limit: 90,
      windowMs: 60000,
      standardHeaders: "draft-7",
      legacyHeaders: false,
    }),
  );
  app.get([metaPath, "/.well-known/oauth-protected-resource"], (_req, res) => {
    res.json({
      resource,
      authorization_servers: [issuer],
      scopes_supported: [scope],
      bearer_methods_supported: ["header"],
    });
  });
  app.use("/mcp", async (req, res, next) => {
    const challenge =
      'Bearer resource_metadata="' +
      origin.origin +
      metaPath +
      '", scope="' +
      scope +
      '"';
    try {
      const token = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
      if (!token) throw new Error();
      const { payload } = await jwtVerify(token, keys, {
        issuer,
        audience: resource,
        subject,
        algorithms: ["RS256", "ES256"],
        requiredClaims: ["exp", "iat", "sub", "aud", "iss"],
      });
      if (
        typeof payload.scope !== "string" ||
        !payload.scope.split(" ").includes(scope)
      ) {
        res
          .set("WWW-Authenticate", challenge + ', error="insufficient_scope"')
          .sendStatus(403);
        return;
      }
    } catch {
      res.set("WWW-Authenticate", challenge).sendStatus(401);
      return;
    }
    next();
  });
  let busy = 0;
  app.post("/mcp", express.json({ limit: "32kb" }), async (req, res) => {
    if (!req.is("application/json")) {
      res.sendStatus(415);
      return;
    }
    if (busy >= 4) {
      res.sendStatus(429);
      return;
    }
    busy++;
    const server = makeServer(reader, chains);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch {
      if (!res.headersSent) res.sendStatus(500);
    } finally {
      busy--;
      await server.close();
    }
  });
  app.all("/mcp", (_req, res) => {
    res.set("Allow", "POST").sendStatus(405);
  });
  const onError: express.ErrorRequestHandler = (err, _req, res, _next) => {
    if (!res.headersSent) res.sendStatus(err.status === 413 ? 413 : 400);
  };
  app.use(onError);
  return app;
}
