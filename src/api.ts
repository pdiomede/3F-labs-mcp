import { z } from "zod";
import * as S from "./schema.js";
export class Problem extends Error {}
type Info = {
  source: string;
  chainId: number | null;
  fetchedAt: string;
  block: string | null;
  cached: boolean;
};
const host = "https://lp.3f.xyz/v2/chains/";
export const registryUrl = "https://docs.3f.xyz/deployments.json";
export function day(ms = Date.now()) {
  return new Date(ms).toISOString().slice(0, 10);
}
export function range(days: number) {
  return "?from=" + day(Date.now() - (days - 1) * 86400000) + "&to=" + day();
}
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
type Item = { at: number; data: unknown };
export class Reader {
  private cache = new Map<string, Item>();
  private pending = new Map<string, Promise<Item>>();
  private active = 0;
  constructor(private request: typeof fetch = fetch) {}
  private async download(url: string, chainId: number | null): Promise<Item> {
    if (this.active >= 24)
      throw new Problem("Read limit reached, retry later.");
    this.active++;
    try {
      for (let i = 0; i < 2; i++) {
        try {
          const response = await this.request(url, {
            headers: { accept: "application/json" },
            redirect: "error",
            signal: AbortSignal.timeout(8500),
          });
          const header = response.headers.get("x-3f-chain-id");
          if (chainId && header !== null && Number(header) !== chainId)
            throw new Problem("Wrong chain returned by gateway.");
          if (!response.ok) {
            await response.body?.cancel();
            if (response.status >= 500 && i === 0) {
              await pause(300);
              continue;
            }
            throw new Problem(
              "Official upstream returned HTTP " + response.status + ".",
            );
          }
          if (!response.body) throw new Problem("Empty upstream response.");
          const reader = response.body.getReader(),
            chunks: Uint8Array[] = [];
          let size = 0;
          for (;;) {
            const x = await reader.read();
            if (x.done) break;
            size += x.value.length;
            if (size > 4 * 1024 * 1024) {
              await reader.cancel();
              throw new Problem("Upstream response too large.");
            }
            chunks.push(x.value);
          }
          return {
            at: Date.now(),
            data: JSON.parse(Buffer.concat(chunks).toString("utf8")),
          };
        } catch (e) {
          if (e instanceof Problem) throw e;
          if (i === 0) await pause(300);
        }
      }
      throw new Problem("Upstream unreachable, timed out or invalid JSON.");
    } finally {
      this.active--;
    }
  }
  async get(url: string, chain: number | null, privateRead: boolean) {
    if (privateRead)
      return { ...(await this.download(url, chain)), cached: false };
    const hit = this.cache.get(url);
    if (hit && Date.now() - hit.at < (chain ? 30000 : 900000))
      return { ...hit, cached: true };
    let pending = this.pending.get(url);
    if (!pending) {
      pending = this.download(url, chain)
        .then((item) => {
          this.cache.delete(url);
          // A full overview reads about 70 URLs, so keep room for all of them.
          if (this.cache.size >= 128)
            this.cache.delete(this.cache.keys().next().value!);
          this.cache.set(url, item);
          return item;
        })
        .finally(() => this.pending.delete(url));
      this.pending.set(url, pending);
    }
    return { ...(await pending), cached: false };
  }
  forget(url: string) {
    this.cache.delete(url);
  }
}
export class Api {
  sources: Info[] = [];
  warnings = new Set<string>();
  constructor(
    private reader: Reader,
    private allowed: number[] = [1, 8453],
  ) {}
  async optional<T>(label: string, fn: () => Promise<T>) {
    try {
      return await fn();
    } catch (e) {
      this.warnings.add(
        label + ": " + (e instanceof Problem ? e.message : "Data unavailable."),
      );
      return null;
    }
  }
  private async read<T extends z.ZodType>(
    chainId: number | null,
    path: string,
    schema: T,
    personal = false,
  ): Promise<z.output<T>> {
    if (chainId !== null && !this.allowed.includes(chainId))
      throw new Problem("Network not enabled.");
    const source = chainId === null ? registryUrl : host + chainId + path;
    const { data, at, cached } = await this.reader.get(
      source,
      chainId,
      personal,
    );
    const result = schema.safeParse(data);
    if (!result.success) {
      this.reader.forget(source);
      throw new Problem(
        "Unexpected response shape at " +
          result.error.issues[0].path.join(".") +
          ".",
      );
    }
    const item = result.data as Record<string, unknown>;
    if (chainId !== null && item.chainId != null && item.chainId !== chainId) {
      this.reader.forget(source);
      throw new Problem("Chain mismatch in response.");
    }
    this.sources.push({
      source: personal
        ? source.replace(/0x[0-9a-fA-F]{40}/g, "[address]")
        : source,
      chainId,
      block: item.blockNumber == null ? null : String(item.blockNumber),
      fetchedAt: new Date(at).toISOString(),
      cached,
    });
    return result.data;
  }
  registry() {
    return this.read(null, "", S.registry);
  }
  assets(c: number) {
    return this.read(c, "/assets", S.assets);
  }
  protocol(c: number) {
    return this.read(c, "/protocol", S.protocol);
  }
  async state(c: number, s: string) {
    const res = await this.read(
      c,
      "/assets/" + S.slug.parse(s) + "/state",
      S.assetState,
    );
    if (res.slug !== s) throw new Problem("Asset mismatch.");
    return res;
  }
  vault(c: number, a: string) {
    return this.read(c, "/vaults/" + S.addr.parse(a) + "/state", S.vaultState);
  }
  history(c: number, a: string, d: number) {
    return this.read(
      c,
      "/vaults/" + S.addr.parse(a) + "/history-range" + range(d),
      S.history,
    );
  }
  costs(c: number, a: string, d: number) {
    return this.read(
      c,
      "/vaults/" + S.addr.parse(a) + "/bridge-costs" + range(d),
      S.bridge,
    );
  }
  portfolio(c: number, w: string) {
    return this.read(c, "/portfolio/" + S.addr.parse(w), S.portfolio, true);
  }
  positions(c: number, w: string) {
    return this.read(
      c,
      "/portfolio/" + S.addr.parse(w) + "/positions",
      S.positions,
      true,
    );
  }
  basis(c: number, w: string, v: string) {
    return this.read(
      c,
      "/portfolio/" +
        S.addr.parse(w) +
        "/positions/" +
        S.addr.parse(v) +
        "/history",
      S.basis,
      true,
    );
  }
  intents(c: number, w: string, s: string, page: number) {
    return this.read(
      c,
      "/intents/" +
        S.slug.parse(s) +
        "?address=" +
        S.addr.parse(w) +
        "&nonZeroOnly=true&pageSize=50&page=" +
        page,
      S.intents,
      true,
    );
  }
  intent(c: number, id: string) {
    return this.read(
      c,
      "/intents/" + S.raw.parse(id) + "/state",
      S.intentState,
      true,
    );
  }
}
export async function batch<T, U>(list: T[], fn: (t: T) => Promise<U>) {
  const out: U[] = [];
  for (let i = 0; i < list.length; i += 4)
    out.push(...(await Promise.all(list.slice(i, i + 4).map(fn))));
  return out;
}
