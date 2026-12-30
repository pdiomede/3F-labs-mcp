import { it, expect, vi, afterEach } from "vitest";
import { shares } from "../src/chain.js";
import { Api, Reader } from "../src/api.js";
const wallet = "0x0000000000000000000000000000000000000001",
  vault = "0x0000000000000000000000000000000000000002";
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
function provider(chainId: string) {
  const calls: string[] = [];
  vi.stubEnv("RPC_1", "https://node.example.org/hidden-token");
  vi.stubGlobal("fetch", async (_url: unknown, init: RequestInit) => {
    const req = JSON.parse(String(init.body));
    calls.push(req.method);
    const result =
      req.method === "eth_chainId"
        ? chainId
        : req.method === "eth_blockNumber"
          ? "0x20"
          : req.method === "eth_call"
            ? "0x" +
              (req.params[0].data.startsWith("0x70a08231")
                ? "1"
                : "a"
              ).padStart(64, "0")
            : null;
    return Response.json({ jsonrpc: "2.0", id: req.id, result });
  });
  return calls;
}
it("pins ERC20 checks to one block and uses only read methods", async () => {
  const calls = provider("0x1"),
    api = new Api(new Reader());
  await expect(shares(api, 1, wallet, vault)).resolves.toEqual({
    block: "32",
    balanceRaw: "1",
    supplyRaw: "10",
  });
  expect(calls).toEqual([
    "eth_chainId",
    "eth_blockNumber",
    "eth_call",
    "eth_call",
  ]);
  expect(JSON.stringify(api.sources)).not.toContain("hidden-token");
});
it("refuses to read shares from another chain", async () => {
  const calls = provider("0x2105");
  await expect(shares(new Api(new Reader()), 1, wallet, vault)).rejects.toThrow(
    "mismatch",
  );
  expect(calls).toEqual(["eth_chainId"]);
});
