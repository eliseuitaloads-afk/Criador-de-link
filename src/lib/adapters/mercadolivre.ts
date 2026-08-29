import {
  BaseStoreAdapter,
  discountFrom,
  toCount,
  toPrice,
  type AdapterSearchResult,
  type AdapterStatus,
  type NormalizedFilters,
} from "./adapter";
import { env, missingVars } from "@/lib/env";
import { fetchJson } from "@/lib/http";
import { SearchError } from "@/lib/errors";
import type { Product } from "@/lib/types";
import { demoSearch, isDemoEnabled } from "./demo/demo-source";
import {
  persistRefreshToken,
  resetRefreshTokenStore,
  storedRefreshToken,
} from "./ml-token-store";

/**
 * Mercado Livre - API oficial de Items & Searches.
 *
 * Endpoint: GET https://api.mercadolibre.com/sites/MLB/search
 * Desde 2025 esse recurso exige `Authorization: Bearer <access_token>`.
 *
 * ATENCAO AO FLUXO DE AUTENTICACAO: o Mercado Livre NAO aceita
 * `grant_type=client_credentials`. A documentacao lista apenas
 * "authorization_code" e "refresh_token"; qualquer outro valor devolve
 * `unsupported_grant_type`. Nao existe token puramente de aplicacao.
 *
 * Consequencia pratica: e preciso uma autorizacao manual, feita uma vez no
 * navegador com a conta que vai figurar como dona da integracao, que produz um
 * `refresh_token` de longa duracao. Esse token vai para `ML_REFRESH_TOKEN` e o
 * servidor o troca por um `access_token` de 6 horas quando necessario.
 *
 * Use `node scripts/ml-auth.mjs` para obter o refresh token inicial.
 *
 * Documentacao:
 *   https://developers.mercadolivre.com.br/pt_br/itens-e-buscas
 *   https://developers.mercadolivre.com.br/pt_br/autenticacao-e-autorizacao
 */

const API_ORIGIN = "https://api.mercadolibre.com";
const SITE_ID = "MLB";

type MlRawItem = {
  id?: unknown;
  title?: unknown;
  permalink?: unknown;
  thumbnail?: unknown;
  price?: unknown;
  original_price?: unknown;
  currency_id?: unknown;
  available_quantity?: unknown;
  condition?: unknown;
  shipping?: { free_shipping?: unknown } | null;
};

type MlSearchResponse = { results?: MlRawItem[]; paging?: { total?: number } };
type MlTokenResponse = {
  access_token?: string;
  expires_in?: number;
  refresh_token?: string;
};

let tokenCache: { token: string; expiresAt: number } | null = null;

/**
 * Quando o endpoint de busca devolve 403, o Mercado Livre está bloqueando o
 * recurso para esta aplicação — situação relatada por muitos desenvolvedores
 * em 2026, sem correção do nosso lado. Guardamos isso por alguns minutos para
 * que a interface pare de anunciar "integração ativa" e mostre o motivo real.
 */
const BLOCKED_TTL_MS = 5 * 60_000;
let searchBlockedUntil = 0;

const BLOCKED_REASON =
  "O Mercado Livre está retornando 403 no endpoint de busca. Esse endpoint " +
  "passou a exigir liberação da plataforma para aplicações comuns; não há " +
  "ajuste possível do nosso lado até o Mercado Livre autorizar a aplicação.";

export function resetMercadoLivreHealth(): void {
  searchBlockedUntil = 0;
}

/**
 * O refresh token do Mercado Livre e de USO UNICO: cada renovacao devolve um
 * novo e invalida o anterior. Por isso a rotacao e persistida em disco, e nao
 * apenas em memoria — ver `ml-token-store.ts`.
 *
 * `ML_REFRESH_TOKEN` e so a semente da primeira execucao. Depois da primeira
 * rotacao, o valor gravado vence a variavel de ambiente.
 */
async function activeRefreshToken(): Promise<string | undefined> {
  return (await storedRefreshToken()) ?? env.mercadoLivre.refreshToken;
}

async function getAccessToken(signal: AbortSignal): Promise<string> {
  const { clientId, clientSecret } = env.mercadoLivre;
  const refreshToken = await activeRefreshToken();

  if (!clientId || !clientSecret || !refreshToken) {
    throw new SearchError(
      "MISSING_CREDENTIALS",
      "A busca no Mercado Livre não está configurada neste ambiente.",
      { retryable: false },
    );
  }

  if (tokenCache && tokenCache.expiresAt > Date.now() + 60_000) {
    return tokenCache.token;
  }

  const body = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
  });

  const data = await fetchJson<MlTokenResponse>(
    `${API_ORIGIN}/oauth/token`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: body.toString(),
    },
    signal,
    "mercadolivre:token",
  );

  if (!data.access_token) {
    throw new SearchError("UPSTREAM_ERROR", "Não foi possível autenticar na loja.", {
      retryable: false,
    });
  }

  if (data.refresh_token) await persistRefreshToken(data.refresh_token);

  tokenCache = {
    token: data.access_token,
    // A documentação cita 6 horas, mas os exemplos de resposta trazem 10800s.
    // Usamos sempre o valor devolvido; o padrão abaixo é o mais conservador.
    expiresAt: Date.now() + (data.expires_in ?? 10_800) * 1000,
  };
  return data.access_token;
}

/** Exposto para os testes: limpa token de acesso e refresh persistido. */
export function resetMercadoLivreToken(): void {
  tokenCache = null;
  resetRefreshTokenStore();
}

export class MercadoLivreAdapter extends BaseStoreAdapter {
  readonly id = "mercadolivre";
  readonly name = "Mercado Livre";
  readonly domains = ["mercadolivre.com.br", "mercadolibre.com", "produto.mercadolivre.com.br"] as const;
  readonly apiOrigins = [API_ORIGIN] as const;
  readonly accessMethod = "official_api" as const;
  readonly unavailabilityNote =
    "O Mercado Livre restringiu o endpoint público de busca em 2026: ele " +
    "passou a responder 403 para aplicações comuns, mesmo autenticadas. " +
    "A busca fica indisponível até que a plataforma libere o acesso.";

  async status(): Promise<AdapterStatus> {
    const { clientId, clientSecret } = env.mercadoLivre;
    const missing = missingVars({
      ML_CLIENT_ID: clientId,
      ML_CLIENT_SECRET: clientSecret,
      ML_REFRESH_TOKEN: await activeRefreshToken(),
    });
    if (missing.length) return { kind: "needs_credentials", missing };
    if (Date.now() < searchBlockedUntil) {
      return { kind: "blocked_upstream", reason: BLOCKED_REASON };
    }
    return { kind: "ready" };
  }

  async search(
    query: string,
    filters: NormalizedFilters,
    signal: AbortSignal,
  ): Promise<AdapterSearchResult> {
    if ((await this.status()).kind !== "ready") {
      if (isDemoEnabled()) return demoSearch(this.id, this.name, query, filters);
      throw new SearchError(
        "MISSING_CREDENTIALS",
        "A busca no Mercado Livre não está configurada neste ambiente.",
        { retryable: false },
      );
    }

    const token = await getAccessToken(signal);

    const perPage = Math.min(filters.limit, 50);
    const params = new URLSearchParams({
      q: query,
      limit: String(perPage),
      offset: String((filters.page - 1) * perPage),
    });

    // A API aceita `price=min-max`, com `*` para lado aberto.
    if (filters.minPrice !== null || filters.maxPrice !== null) {
      const min = filters.minPrice ?? "*";
      const max = filters.maxPrice ?? "*";
      params.set("price", `${min}-${max}`);
    }

    // `discount_desc` e `rating_desc` nao existem nesta API: ordenamos depois.
    if (filters.sort === "price_asc") params.set("sort", "price_asc");

    let data: MlSearchResponse;
    try {
      data = await fetchJson<MlSearchResponse>(
        `${API_ORIGIN}/sites/${SITE_ID}/search?${params.toString()}`,
        { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } },
        signal,
        "mercadolivre:search",
      );
    } catch (err) {
      // 403 no /search: a loja bloqueou o recurso. Marca o estado e responde
      // com uma mensagem honesta em vez do genérico "sem autorização".
      if (err instanceof SearchError && err.code === "UPSTREAM_ERROR" && !err.retryable) {
        searchBlockedUntil = Date.now() + BLOCKED_TTL_MS;
        throw new SearchError("UPSTREAM_ERROR", BLOCKED_REASON, { retryable: false });
      }
      throw err;
    }

    const products = (data.results ?? [])
      .map((raw) => this.normalizeProduct(raw))
      .filter((p): p is Product => p !== null);

    const notices = [
      "O Mercado Livre não retorna nota de avaliação na busca, então esse campo fica vazio.",
    ];

    return { products, notices };
  }

  normalizeProduct(raw: unknown): Product | null {
    if (!raw || typeof raw !== "object") return null;
    const item = raw as MlRawItem;

    const id = typeof item.id === "string" ? item.id : null;
    const title = typeof item.title === "string" ? item.title.trim() : null;
    const url = typeof item.permalink === "string" ? item.permalink : null;
    if (!id || !title || !url) return null;

    const currentPrice = toPrice(item.price);
    const originalPrice = toPrice(item.original_price);
    const available = toCount(item.available_quantity);

    const product: Product = {
      id: `mercadolivre:${id}`,
      source: "mercadolivre",
      title,
      url,
    };

    if (typeof item.thumbnail === "string" && item.thumbnail) {
      // As miniaturas vem em HTTP; forcamos HTTPS para nao quebrar o mixed content.
      product.imageUrl = item.thumbnail.replace(/^http:/, "https:");
    }
    if (currentPrice !== undefined) product.currentPrice = currentPrice;
    if (originalPrice !== undefined) product.originalPrice = originalPrice;
    if (typeof item.currency_id === "string") product.currency = item.currency_id;

    const discount = discountFrom(currentPrice, originalPrice);
    if (discount !== undefined) product.discountPercentage = discount;

    if (item.shipping && item.shipping.free_shipping === true) {
      product.shippingText = "Frete grátis";
    }
    if (available !== undefined) {
      product.availability = available > 0 ? "Disponível" : "Sem estoque";
    }
    if (item.condition === "new") product.availability = product.availability ?? "Novo";

    return product;
  }
}
