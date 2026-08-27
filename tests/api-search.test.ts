import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/search/route";
import { clearSearchCache } from "@/lib/search/pipeline";
import { resetRateLimit } from "@/lib/rate-limit";
import { resetMercadoLivreToken } from "@/lib/adapters/mercadolivre";
import {
  resetRefreshTokenStore,
  storedRefreshToken,
} from "@/lib/adapters/ml-token-store";
import { fetchJson } from "@/lib/http";
import type { SearchFailure, SearchSuccess } from "@/lib/types";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

function post(body: unknown, ip = "203.0.113.10") {
  return new Request("http://localhost/api/search", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify(body),
  });
}

const ML = "https://www.mercadolivre.com.br";

let ipCounter = 0;
function freshIp() {
  ipCounter += 1;
  return `198.51.100.${ipCounter % 250}`;
}

const TOKEN_FILE = join(tmpdir(), `ml-token-test-${process.pid}.json`);

beforeEach(() => {
  clearSearchCache();
  resetRateLimit();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.stubEnv("ML_TOKEN_FILE", TOKEN_FILE);
  rmSync(TOKEN_FILE, { force: true });
  resetMercadoLivreToken();
  // Silencia os console.error esperados nos casos de falha externa.
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("validação de entrada", () => {
  it("rejeita URL de loja inválida", async () => {
    const res = await POST(post({ storeUrl: "não é uma url", query: "tênis" }, freshIp()));
    expect(res.status).toBe(400);
    const body = (await res.json()) as SearchFailure;
    expect(body.error.code).toBe("INVALID_URL");
  });

  it("rejeita localhost", async () => {
    const res = await POST(post({ storeUrl: "http://localhost:3000", query: "tênis" }, freshIp()));
    expect(res.status).toBe(400);
    expect(((await res.json()) as SearchFailure).error.code).toBe("INVALID_URL");
  });

  it("rejeita IP de rede privada", async () => {
    const res = await POST(post({ storeUrl: "http://192.168.0.10", query: "tênis" }, freshIp()));
    expect(res.status).toBe(400);
  });

  it("rejeita o endereço de metadados da nuvem", async () => {
    const res = await POST(post({ storeUrl: "http://169.254.169.254/latest/meta-data", query: "x1" }, freshIp()));
    expect(res.status).toBe(400);
  });

  it("responde 422 e devolve o domínio para loja não suportada", async () => {
    const res = await POST(
      post({ storeUrl: "https://www.magazineluiza.com.br", query: "geladeira" }, freshIp()),
    );
    expect(res.status).toBe(422);
    const body = (await res.json()) as SearchFailure;
    expect(body.error.code).toBe("UNSUPPORTED_STORE");
    expect(body.error.domain).toBe("magazineluiza.com.br");
  });

  it("rejeita consulta curta demais", async () => {
    const res = await POST(post({ storeUrl: ML, query: "a" }, freshIp()));
    expect(res.status).toBe(400);
  });

  it("rejeita filtros fora da faixa", async () => {
    const res = await POST(
      post({ storeUrl: ML, query: "tênis", filters: { minDiscount: 150 } }, freshIp()),
    );
    expect(res.status).toBe(400);
  });

  it("rejeita corpo que não é JSON", async () => {
    const req = new Request("http://localhost/api/search", {
      method: "POST",
      headers: { "x-forwarded-for": freshIp() },
      body: "{{{",
    });
    expect((await POST(req)).status).toBe(400);
  });

  it("rejeita preço mínimo acima do máximo", async () => {
    vi.stubEnv("DEMO_MODE", "true");
    const res = await POST(
      post({ storeUrl: ML, query: "tênis", filters: { minPrice: 500, maxPrice: 100 } }, freshIp()),
    );
    expect(res.status).toBe(400);
    expect(((await res.json()) as SearchFailure).error.code).toBe("INVALID_FILTERS");
  });
});

describe("sem credenciais", () => {
  it("responde 503 quando a integração não está configurada e o modo demo está desligado", async () => {
    vi.stubEnv("DEMO_MODE", "false");
    vi.stubEnv("ML_CLIENT_ID", "");
    vi.stubEnv("ML_CLIENT_SECRET", "");
    vi.stubEnv("ML_REFRESH_TOKEN", "");
    const res = await POST(post({ storeUrl: ML, query: "tênis feminino" }, freshIp()));
    expect(res.status).toBe(503);
    const body = (await res.json()) as SearchFailure;
    expect(body.error.code).toBe("MISSING_CREDENTIALS");
    expect(body.error.retryable).toBe(false);
  });
});

describe("fluxo completo em modo demonstração", () => {
  beforeEach(() => {
    vi.stubEnv("DEMO_MODE", "true");
    vi.stubEnv("ML_CLIENT_ID", "");
    vi.stubEnv("ML_CLIENT_SECRET", "");
    vi.stubEnv("ML_REFRESH_TOKEN", "");
  });

  it("devolve produtos com link para a loja e marca o modo demo", async () => {
    const res = await POST(post({ storeUrl: ML, query: "tênis feminino" }, freshIp()));
    expect(res.status).toBe(200);
    const body = (await res.json()) as SearchSuccess;
    expect(body.store).toBe("Mercado Livre");
    expect(body.mode).toBe("demo");
    expect(body.total).toBeGreaterThan(0);
    for (const product of body.products) {
      expect(product.url.startsWith("https://")).toBe(true);
      expect(product.title.length).toBeGreaterThan(0);
    }
  });

  it("aplica preço máximo vindo dos filtros", async () => {
    const res = await POST(
      post({ storeUrl: ML, query: "tênis", filters: { maxPrice: 100 } }, freshIp()),
    );
    const body = (await res.json()) as SearchSuccess;
    expect(body.total).toBeGreaterThan(0);
    for (const p of body.products) {
      expect(p.currentPrice ?? 0).toBeLessThanOrEqual(100);
    }
  });

  it("aplica preço máximo escrito no texto livre", async () => {
    const res = await POST(post({ storeUrl: ML, query: "bolsa até 120 reais" }, freshIp()));
    const body = (await res.json()) as SearchSuccess;
    expect(body.appliedFilters.maxPrice).toBe(120);
    expect(body.inferredFromQuery.join(" ")).toContain("preço máximo");
    for (const p of body.products) expect(p.currentPrice ?? 0).toBeLessThanOrEqual(120);
  });

  it("ordena por menor preço", async () => {
    const res = await POST(
      post({ storeUrl: ML, query: "celular", filters: { sort: "price_asc" } }, freshIp()),
    );
    const body = (await res.json()) as SearchSuccess;
    const prices = body.products.map((p) => p.currentPrice ?? Infinity);
    expect([...prices].sort((a, b) => a - b)).toEqual(prices);
  });

  it("deduz ordenação por menor preço a partir de 'barato'", async () => {
    const res = await POST(post({ storeUrl: ML, query: "notebook barato" }, freshIp()));
    const body = (await res.json()) as SearchSuccess;
    expect(body.appliedFilters.sort).toBe("price_asc");
  });

  it("ordena por maior desconto", async () => {
    const res = await POST(
      post({ storeUrl: ML, query: "cozinha", filters: { sort: "discount_desc" } }, freshIp()),
    );
    const body = (await res.json()) as SearchSuccess;
    const discounts = body.products.map((p) => p.discountPercentage ?? -1);
    expect([...discounts].sort((a, b) => b - a)).toEqual(discounts);
  });

  it("respeita o limite de resultados", async () => {
    const res = await POST(
      post({ storeUrl: ML, query: "casa", filters: { limit: 2 } }, freshIp()),
    );
    expect(((await res.json()) as SearchSuccess).products.length).toBeLessThanOrEqual(2);
  });

  it("devolve lista vazia quando nada corresponde", async () => {
    const res = await POST(
      post({ storeUrl: ML, query: "trator agrícola articulado" }, freshIp()),
    );
    const body = (await res.json()) as SearchSuccess;
    expect(body.total).toBe(0);
    expect(body.products).toEqual([]);
  });

  it("funciona igualmente para Shopee e Amazon", async () => {
    for (const url of ["https://shopee.com.br/", "https://www.amazon.com.br/"]) {
      const res = await POST(post({ storeUrl: url, query: "mochila" }, freshIp()));
      expect(res.status).toBe(200);
      expect(((await res.json()) as SearchSuccess).total).toBeGreaterThan(0);
    }
  });
});

describe("falhas da API externa", () => {
  beforeEach(() => {
    vi.stubEnv("DEMO_MODE", "false");
    vi.stubEnv("ML_CLIENT_ID", "id-de-teste");
    vi.stubEnv("ML_CLIENT_SECRET", "segredo-de-teste");
    vi.stubEnv("ML_REFRESH_TOKEN", "TG-semente-de-teste");
  });

  it("responde 502 quando a loja está fora do ar", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("fetch failed")),
    );
    const res = await POST(post({ storeUrl: ML, query: "tênis" }, freshIp()));
    expect(res.status).toBe(502);
    const body = (await res.json()) as SearchFailure;
    expect(body.error.code).toBe("UPSTREAM_ERROR");
    expect(body.error.retryable).toBe(true);
    // A mensagem interna nunca vaza para o usuário.
    expect(body.error.message).not.toContain("fetch failed");
  });

  it("responde 502 quando a loja devolve HTTP 500", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("erro interno do upstream", { status: 500 })),
    );
    const res = await POST(post({ storeUrl: ML, query: "tênis" }, freshIp()));
    expect(res.status).toBe(502);
    expect(((await res.json()) as SearchFailure).error.message).not.toContain("upstream");
  });

  it("trata 401 como falha não repetível", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 401 })));
    const res = await POST(post({ storeUrl: ML, query: "tênis" }, freshIp()));
    const body = (await res.json()) as SearchFailure;
    expect(body.error.retryable).toBe(false);
  });

  it("trata resposta que não é JSON", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("<html>manutenção</html>", { status: 200 })),
    );
    const res = await POST(post({ storeUrl: ML, query: "tênis" }, freshIp()));
    expect(res.status).toBe(502);
  });

  it("produz UPSTREAM_TIMEOUT quando a loja não responde a tempo", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            );
          }),
      ),
    );
    await expect(
      fetchJson("https://api.mercadolibre.com/x", {}, new AbortController().signal, "teste", 25),
    ).rejects.toMatchObject({ code: "UPSTREAM_TIMEOUT", status: 504 });
  });
});

describe("integração real simulada com o Mercado Livre", () => {
  beforeEach(() => {
    vi.stubEnv("DEMO_MODE", "false");
    vi.stubEnv("ML_CLIENT_ID", "id-de-teste");
    vi.stubEnv("ML_CLIENT_SECRET", "segredo-de-teste");
    vi.stubEnv("ML_REFRESH_TOKEN", "TG-semente-de-teste");
  });

  it("autentica, busca e normaliza a resposta da API", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        calls.push(url);
        if (url.includes("/oauth/token")) {
          return new Response(JSON.stringify({ access_token: "APP_USR-x", expires_in: 3600 }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(
          JSON.stringify({
            results: [
              {
                id: "MLB1",
                title: "Tênis feminino leve",
                permalink: "https://produto.mercadolivre.com.br/MLB-1",
                thumbnail: "http://http2.mlstatic.com/a.jpg",
                price: 149.9,
                original_price: 249.9,
                currency_id: "BRL",
                available_quantity: 3,
                shipping: { free_shipping: true },
              },
              { id: "MLB2", title: "Sem link" },
              {
                id: "MLB3",
                title: "Tênis feminino básico",
                permalink: "https://produto.mercadolivre.com.br/MLB-3",
                price: 89.9,
                currency_id: "BRL",
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }),
    );

    const res = await POST(
      post(
        { storeUrl: ML, query: "tênis feminino", filters: { sort: "price_asc", maxPrice: 200 } },
        freshIp(),
      ),
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as SearchSuccess;

    expect(body.mode).toBe("live");
    // O item sem permalink é descartado na normalização.
    expect(body.total).toBe(2);
    expect(body.products[0].currentPrice).toBe(89.9);
    expect(body.products[1].discountPercentage).toBe(40);
    expect(body.products[1].imageUrl).toBe("https://http2.mlstatic.com/a.jpg");
    // Produto sem imagem e sem avaliação continua no resultado.
    expect(body.products[0].imageUrl).toBeUndefined();
    expect(body.products[0].rating).toBeUndefined();

    // O backend só falou com a origem declarada pelo adaptador.
    for (const url of calls) {
      expect(url.startsWith("https://api.mercadolibre.com/")).toBe(true);
    }
    // A URL digitada pelo usuário nunca virou uma requisição.
    expect(calls.some((u) => u.includes("mercadolivre.com.br"))).toBe(false);
  });
});

describe("rate limiting", () => {
  it("bloqueia depois de exceder a janela e informa o tempo de espera", async () => {
    vi.stubEnv("DEMO_MODE", "true");
    const ip = "203.0.113.99";
    let last: Response | null = null;
    for (let i = 0; i < 22; i += 1) {
      last = await POST(post({ storeUrl: ML, query: `consulta ${i}` }, ip));
    }
    expect(last?.status).toBe(429);
    expect(last?.headers.get("Retry-After")).toBeTruthy();
    const body = (await last!.json()) as SearchFailure;
    expect(body.error.code).toBe("RATE_LIMITED");
  });
});

describe("autenticação do Mercado Livre", () => {
  beforeEach(() => {
    vi.stubEnv("DEMO_MODE", "false");
    vi.stubEnv("ML_CLIENT_ID", "id-de-teste");
    vi.stubEnv("ML_CLIENT_SECRET", "segredo-de-teste");
    vi.stubEnv("ML_REFRESH_TOKEN", "TG-semente");
  });

  function mockAuth(tokenBody: Record<string, unknown>) {
    const bodies: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        if (url.includes("/oauth/token")) {
          bodies.push(String(init.body));
          return new Response(JSON.stringify(tokenBody), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(JSON.stringify({ results: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }),
    );
    return bodies;
  }

  it("usa grant_type=refresh_token, não client_credentials", async () => {
    const bodies = mockAuth({ access_token: "APP_USR-a", expires_in: 21600 });
    await POST(post({ storeUrl: ML, query: "tênis" }, freshIp()));

    expect(bodies).toHaveLength(1);
    const sent = new URLSearchParams(bodies[0]);
    expect(sent.get("grant_type")).toBe("refresh_token");
    expect(sent.get("refresh_token")).toBe("TG-semente");
    // O Mercado Livre devolve unsupported_grant_type para client_credentials.
    expect(bodies[0]).not.toContain("client_credentials");
  });

  it("persiste o refresh token rotacionado e usa o novo na próxima renovação", async () => {
    mockAuth({ access_token: "APP_USR-a", expires_in: 21600, refresh_token: "TG-rotacionado" });
    await POST(post({ storeUrl: ML, query: "tênis" }, freshIp()));

    // O valor gravado substitui a semente do .env.
    expect(await storedRefreshToken()).toBe("TG-rotacionado");

    // Simula um restart: o access token some, o refresh persistido continua.
    // Um restart limpa o cache em memória, mas o arquivo sobrevive.
    resetMercadoLivreToken();
    resetRefreshTokenStore();
    const bodies = mockAuth({ access_token: "APP_USR-b", expires_in: 21600 });
    clearSearchCache();
    await POST(post({ storeUrl: ML, query: "bolsa" }, freshIp()));

    expect(new URLSearchParams(bodies[0]).get("refresh_token")).toBe("TG-rotacionado");
  });

  it("reaproveita o access token dentro da validade", async () => {
    const bodies = mockAuth({ access_token: "APP_USR-a", expires_in: 21600 });
    await POST(post({ storeUrl: ML, query: "tênis" }, freshIp()));
    clearSearchCache();
    await POST(post({ storeUrl: ML, query: "bolsa" }, freshIp()));
    // Uma única troca de token para duas buscas.
    expect(bodies).toHaveLength(1);
  });

  it("exige ML_REFRESH_TOKEN além de id e secret", async () => {
    vi.stubEnv("ML_REFRESH_TOKEN", "");
    const res = await POST(post({ storeUrl: ML, query: "tênis" }, freshIp()));
    expect(res.status).toBe(503);
    const body = (await res.json()) as SearchFailure;
    expect(body.error.code).toBe("MISSING_CREDENTIALS");
  });
});
