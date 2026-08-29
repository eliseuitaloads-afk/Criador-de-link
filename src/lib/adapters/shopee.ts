import { createHash } from "node:crypto";
import {
  BaseStoreAdapter,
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
 * Shopee Brasil - Open API do Programa de Afiliados.
 *
 * A Shopee nao publica uma API de busca aberta. O caminho autorizado para
 * consultar o catalogo por palavra-chave e a Open API de afiliados, em
 * GraphQL, com credenciais emitidas no painel do afiliado.
 *
 * Endpoint: POST https://open-api.affiliate.shopee.com.br/graphql
 * Autenticacao: cabecalho `Authorization: SHA256 Credential=<appId>,
 * Timestamp=<epoch>,Signature=<sha256(appId + timestamp + payload + secret)>`
 *
 * Sem `SHOPEE_APP_ID` e `SHOPEE_SECRET` o adaptador se declara indisponivel.
 */

const API_ORIGIN = "https://open-api.affiliate.shopee.com.br";
const GRAPHQL_URL = `${API_ORIGIN}/graphql`;

const PRODUCT_QUERY = `query ProductOffer($keyword: String, $limit: Int, $page: Int) {
  productOfferV2(keyword: $keyword, limit: $limit, page: $page) {
    nodes {
      itemId
      productName
      price
      priceMin
      priceMax
      priceDiscountRate
      imageUrl
      productLink
      offerLink
      ratingStar
      sales
      shopName
    }
  }
}`;

type ShopeeRawNode = {
  itemId?: unknown;
  productName?: unknown;
  price?: unknown;
  priceMin?: unknown;
  priceMax?: unknown;
  priceDiscountRate?: unknown;
  imageUrl?: unknown;
  productLink?: unknown;
  offerLink?: unknown;
  ratingStar?: unknown;
  sales?: unknown;
  shopName?: unknown;
};

type ShopeeResponse = {
  data?: { productOfferV2?: { nodes?: ShopeeRawNode[] } | null } | null;
  errors?: Array<{ message?: string }>;
};

function signPayload(appId: string, secret: string, payload: string, timestamp: number): string {
  return createHash("sha256")
    .update(`${appId}${timestamp}${payload}${secret}`)
    .digest("hex");
}

export class ShopeeAdapter extends BaseStoreAdapter {
  readonly id = "shopee";
  readonly name = "Shopee";
  readonly domains = ["shopee.com.br"] as const;
  readonly apiOrigins = [API_ORIGIN] as const;
  readonly accessMethod = "affiliate_api" as const;

  async status(): Promise<AdapterStatus> {
    const { appId, secret } = env.shopee;
    const missing = missingVars({ SHOPEE_APP_ID: appId, SHOPEE_SECRET: secret });
    return missing.length ? { kind: "needs_credentials", missing } : { kind: "ready" };
  }

  async search(
    query: string,
    filters: NormalizedFilters,
    signal: AbortSignal,
  ): Promise<AdapterSearchResult> {
    const { appId, secret } = env.shopee;
    if (!appId || !secret) {
      if (isDemoEnabled()) return demoSearch(this.id, this.name, query, filters);
      throw new SearchError(
        "MISSING_CREDENTIALS",
        "A busca na Shopee depende de credenciais do programa de afiliados, ainda não configuradas aqui.",
        { retryable: false },
      );
    }

    const payload = JSON.stringify({
      query: PRODUCT_QUERY,
      variables: { keyword: query, limit: Math.min(filters.limit, 50), page: filters.page },
    });
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = signPayload(appId, secret, payload, timestamp);

    const data = await fetchJson<ShopeeResponse>(
      GRAPHQL_URL,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `SHA256 Credential=${appId},Timestamp=${timestamp},Signature=${signature}`,
        },
        body: payload,
      },
      signal,
      "shopee:search",
    );

    if (data.errors?.length) {
      console.error("[shopee:search] erro graphql", data.errors.map((e) => e.message).join("; "));
      throw new SearchError("UPSTREAM_ERROR", "A Shopee recusou a consulta. Tente de novo.");
    }

    const products = (data.data?.productOfferV2?.nodes ?? [])
      .map((raw) => this.normalizeProduct(raw))
      .filter((p): p is Product => p !== null);

    return {
      products,
      hasMore: products.length >= Math.min(filters.limit, 50),
      notices: [
        "A Shopee informa o percentual de desconto, mas não o preço anterior. Por isso o valor riscado não aparece nestes cards.",
      ],
    };
  }

  normalizeProduct(raw: unknown): Product | null {
    if (!raw || typeof raw !== "object") return null;
    const node = raw as ShopeeRawNode;

    const id = node.itemId !== undefined && node.itemId !== null ? String(node.itemId) : null;
    const title = typeof node.productName === "string" ? node.productName.trim() : null;
    const link =
      typeof node.offerLink === "string" && node.offerLink
        ? node.offerLink
        : typeof node.productLink === "string"
          ? node.productLink
          : null;
    if (!id || !title || !link) return null;

    const product: Product = {
      id: `shopee:${id}`,
      source: "shopee",
      title,
      url: link,
      currency: "BRL",
    };

    // `price` costuma vir como string; `priceMin` cobre produtos com variacao.
    const price = toPrice(node.price) ?? toPrice(node.priceMin);
    if (price !== undefined) product.currentPrice = price;

    if (typeof node.imageUrl === "string" && node.imageUrl) product.imageUrl = node.imageUrl;

    // Desconto vem da fonte. `originalPrice` NAO e derivado dele: a propria
    // documentacao publica indica que o valor reconstruido diverge do exibido.
    const rate = toCount(node.priceDiscountRate);
    if (rate !== undefined && rate > 0 && rate < 100) product.discountPercentage = rate;

    const rating = toPrice(node.ratingStar);
    if (rating !== undefined && rating > 0 && rating <= 5) product.rating = rating;

    if (typeof node.shopName === "string" && node.shopName) {
      product.availability = `Vendido por ${node.shopName}`;
    }

    return product;
  }
}
