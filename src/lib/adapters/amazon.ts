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

/**
 * Amazon Brasil - Creators API.
 *
 * IMPORTANTE: a Product Advertising API 5.0 foi descontinuada em 15/05/2026.
 * A sucessora e a Creators API, com autenticacao OAuth2 client_credentials no
 * lugar do AWS Signature v4 e campos em lowerCamelCase.
 *
 *   Token:  POST https://api.amazon.com/auth/o2/token
 *           scope "creatorsapi::default"
 *   Busca:  POST https://creatorsapi.amazon/catalog/v1/searchItems
 *           cabecalho `x-marketplace: www.amazon.com.br`
 *
 * Elegibilidade: conta de Associado aprovada com vendas qualificadas nos
 * ultimos 30 dias. Sem isso a Amazon responde 403 mesmo com credenciais
 * validas, e nao ha nada a corrigir no codigo.
 *
 * Documentacao oficial:
 *   https://affiliate-program.amazon.com/creatorsapi/docs
 */

const TOKEN_ORIGIN = "https://api.amazon.com";
const API_ORIGIN = "https://creatorsapi.amazon";
const MARKETPLACE = "www.amazon.com.br";

const RESOURCES = [
  "images.primary.large",
  "itemInfo.title",
  "offersV2.listings.price",
  "offersV2.listings.savingBasis",
  "customerReviews.starRating",
  "customerReviews.count",
];

type AmazonPrice = { amount?: unknown; currency?: unknown; displayAmount?: unknown };
type AmazonListing = { price?: AmazonPrice; savingBasis?: AmazonPrice };
type AmazonRawItem = {
  asin?: unknown;
  detailPageUrl?: unknown;
  itemInfo?: { title?: { displayValue?: unknown } } | null;
  images?: { primary?: { large?: { url?: unknown } } } | null;
  offersV2?: { listings?: AmazonListing[] } | null;
  customerReviews?: { starRating?: { value?: unknown }; count?: unknown } | null;
};

type AmazonSearchResponse = { searchResult?: { items?: AmazonRawItem[] } | null };
type AmazonTokenResponse = { access_token?: string; expires_in?: number };

let tokenCache: { token: string; expiresAt: number } | null = null;

export function resetAmazonToken(): void {
  tokenCache = null;
}

async function getAccessToken(signal: AbortSignal): Promise<string> {
  const { credentialId, credentialSecret } = env.amazon;
  if (!credentialId || !credentialSecret) {
    throw new SearchError("MISSING_CREDENTIALS", "A busca na Amazon não está configurada neste ambiente.", {
      retryable: false,
    });
  }

  if (tokenCache && tokenCache.expiresAt > Date.now() + 60_000) return tokenCache.token;

  const data = await fetchJson<AmazonTokenResponse>(
    `${TOKEN_ORIGIN}/auth/o2/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        grant_type: "client_credentials",
        client_id: credentialId,
        client_secret: credentialSecret,
        scope: "creatorsapi::default",
      }),
    },
    signal,
    "amazon:token",
  );

  if (!data.access_token) {
    throw new SearchError("UPSTREAM_ERROR", "Não foi possível autenticar na loja.", { retryable: false });
  }

  tokenCache = {
    token: data.access_token,
    expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
  };
  return data.access_token;
}

export class AmazonBrAdapter extends BaseStoreAdapter {
  readonly id = "amazon-br";
  readonly name = "Amazon Brasil";
  readonly domains = ["amazon.com.br"] as const;
  readonly apiOrigins = [API_ORIGIN, TOKEN_ORIGIN] as const;
  readonly accessMethod = "official_api" as const;
  readonly unavailabilityNote =
    "A Amazon Brasil exige uma conta de Associado aprovada com vendas " +
    "qualificadas recentes para liberar a Creators API. Enquanto essa " +
    "elegibilidade não é atingida, a busca fica indisponível.";

  async status(): Promise<AdapterStatus> {
    const { credentialId, credentialSecret, partnerTag } = env.amazon;
    const missing = missingVars({
      AMAZON_CREDENTIAL_ID: credentialId,
      AMAZON_CREDENTIAL_SECRET: credentialSecret,
      AMAZON_PARTNER_TAG: partnerTag,
    });
    return missing.length ? { kind: "needs_credentials", missing } : { kind: "ready" };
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
        "A busca na Amazon depende de credenciais da Creators API, ainda não configuradas aqui.",
        { retryable: false },
      );
    }

    const token = await getAccessToken(signal);
    const { partnerTag } = env.amazon;

    const body: Record<string, unknown> = {
      keywords: query,
      searchIndex: "All",
      itemCount: Math.min(filters.limit, 10), // teto da operacao searchItems
      resources: RESOURCES,
      partnerTag,
      partnerType: "Associates",
      marketplace: MARKETPLACE,
    };
    if (filters.sort === "price_asc") body.sortBy = "Price:LowToHigh";
    if (filters.minPrice !== null) body.minPrice = Math.round(filters.minPrice * 100);
    if (filters.maxPrice !== null) body.maxPrice = Math.round(filters.maxPrice * 100);

    const data = await fetchJson<AmazonSearchResponse>(
      `${API_ORIGIN}/catalog/v1/searchItems`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          "x-marketplace": MARKETPLACE,
        },
        body: JSON.stringify(body),
      },
      signal,
      "amazon:search",
    );

    const products = (data.searchResult?.items ?? [])
      .map((raw) => this.normalizeProduct(raw))
      .filter((p): p is Product => p !== null);

    return {
      products,
      notices: ["A Amazon devolve no máximo 10 itens por consulta na operação de busca."],
    };
  }

  normalizeProduct(raw: unknown): Product | null {
    if (!raw || typeof raw !== "object") return null;
    const item = raw as AmazonRawItem;

    const asin = typeof item.asin === "string" ? item.asin : null;
    const title =
      typeof item.itemInfo?.title?.displayValue === "string"
        ? item.itemInfo.title.displayValue.trim()
        : null;
    const url = typeof item.detailPageUrl === "string" ? item.detailPageUrl : null;
    if (!asin || !title || !url) return null;

    const product: Product = { id: `amazon-br:${asin}`, source: "amazon-br", title, url };

    const image = item.images?.primary?.large?.url;
    if (typeof image === "string" && image) product.imageUrl = image;

    const listing = item.offersV2?.listings?.[0];
    // A Creators API expressa valores em centavos.
    const current = toPrice(centsToUnits(listing?.price?.amount));
    const original = toPrice(centsToUnits(listing?.savingBasis?.amount));
    if (current !== undefined) product.currentPrice = current;
    if (original !== undefined) product.originalPrice = original;
    if (typeof listing?.price?.currency === "string") product.currency = listing.price.currency;

    const discount = discountFrom(current, original);
    if (discount !== undefined) product.discountPercentage = discount;

    const rating = toPrice(item.customerReviews?.starRating?.value);
    if (rating !== undefined && rating <= 5) product.rating = rating;
    const reviews = toCount(item.customerReviews?.count);
    if (reviews !== undefined) product.reviewCount = reviews;

    return product;
  }
}

function centsToUnits(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return value / 100;
}
