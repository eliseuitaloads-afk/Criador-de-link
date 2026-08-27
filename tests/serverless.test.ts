import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkRateLimit, resetRateLimit } from "@/lib/rate-limit";
import { resetRedisClient } from "@/lib/kv";
import {
  persistRefreshToken,
  resetRefreshTokenStore,
  storedRefreshToken,
} from "@/lib/adapters/ml-token-store";

/**
 * Comportamento em ambiente com várias instâncias, como o Vercel.
 * O Redis é simulado por um fake que responde ao protocolo REST do Upstash.
 */

type Store = Map<string, string>;

function fakeUpstash(store: Store) {
  function run(cmd: unknown[]): unknown {
    const [op, key, value] = cmd.map(String);
    switch (op.toLowerCase()) {
      case "get":
        return store.get(key) ?? null;
      case "set":
        store.set(key, value);
        return "OK";
      case "incr": {
        const next = Number(store.get(key) ?? "0") + 1;
        store.set(key, String(next));
        return next;
      }
      case "expire":
        return 1;
      default:
        return null;
    }
  }

  return vi.fn(async (url: string, init: RequestInit) => {
    void url;
    const body = JSON.parse(String(init.body)) as unknown[];

    // O cliente agrupa comandos em pipeline: o corpo vira um array de arrays,
    // e a resposta precisa ser um array de { result }.
    const isPipeline = Array.isArray(body[0]);
    const payload = isPipeline
      ? (body as unknown[][]).map((cmd) => ({ result: run(cmd) }))
      : { result: run(body) };

    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  });
}

let store: Store;

beforeEach(() => {
  store = new Map();
  resetRedisClient();
  resetRefreshTokenStore();
  resetRateLimit();
  vi.stubEnv("KV_REST_API_URL", "https://fake.upstash.io");
  vi.stubEnv("KV_REST_API_TOKEN", "token-de-teste");
  vi.stubGlobal("fetch", fakeUpstash(store));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  resetRedisClient();
});

describe("refresh token compartilhado", () => {
  it("grava no Redis em vez de disco quando a integração existe", async () => {
    await persistRefreshToken("TG-do-redis");
    expect([...store.values()]).toContain("TG-do-redis");
  });

  it("outra instância enxerga o token rotacionado pela primeira", async () => {
    await persistRefreshToken("TG-rotacionado-pela-instancia-A");

    // Simula um container novo: memória zerada, mesmo Redis.
    resetRefreshTokenStore();
    resetRedisClient();

    expect(await storedRefreshToken()).toBe("TG-rotacionado-pela-instancia-A");
  });

  it("não derruba a busca se o Redis falhar na gravação", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("redis fora do ar")));
    const erro = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(persistRefreshToken("TG-x")).resolves.toBeUndefined();
    expect(erro).toHaveBeenCalled();
  });
});

describe("rate limit compartilhado", () => {
  it("conta entre instâncias diferentes", async () => {
    const ip = "203.0.113.7";
    const agora = 1_700_000_000_000;

    for (let i = 0; i < 20; i += 1) {
      // Cada iteração simula um container novo atendendo a requisição.
      resetRedisClient();
      const r = await checkRateLimit(ip, agora);
      expect(r.allowed).toBe(true);
    }

    resetRedisClient();
    const excedente = await checkRateLimit(ip, agora);
    expect(excedente.allowed).toBe(false);
  });

  it("cai para contagem local se o Redis estiver fora", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("timeout")));
    const erro = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await checkRateLimit("198.51.100.5");
    expect(r.allowed).toBe(true);
    expect(erro).toHaveBeenCalled();
  });
});
