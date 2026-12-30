import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { application } from "./http.js";
import { makeServer } from "./tools.js";
const chains = [
  ...new Set((process.env.CHAIN_IDS ?? "1,8453").split(",").map(Number)),
];
if (chains.length > 8 || chains.some((c) => !Number.isSafeInteger(c) || c <= 0))
  throw new Error("Invalid CHAIN_IDS");
if (process.argv.includes("--http")) {
  const port = Number(process.env.PORT ?? 8787);
  const app = application(process.env, chains);
  const http = app.listen(
    port,
    process.env.CONTAINER_BIND === "true" ? "0.0.0.0" : "127.0.0.1",
  );
  http.on("listening", () =>
    console.error("3F MCP HTTP backend ready on " + port),
  );
  for (const signal of ["SIGINT", "SIGTERM"])
    process.on(signal, () => http.close());
} else {
  const server = makeServer(undefined, chains);
  await server.connect(new StdioServerTransport());
}
