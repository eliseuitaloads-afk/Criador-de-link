/**
 * Tipos compartilhados entre backend e frontend.
 *
 * Regra invariante do projeto: campos opcionais representam dados que a loja
 * NAO forneceu. Eles ficam ausentes. Nunca sao preenchidos com estimativas,
 * medias ou valores derivados que a fonte nao publicou.
 */

export type SortKey =
  | "relevance"
  | "price_asc"
  | "discount_desc"
  | "rating_desc";

export const SORT_KEYS: SortKey[] = [
  "relevance",
  "price_asc",
  "discount_desc",
  "rating_desc",
];

export const SORT_LABELS: Record<SortKey, string> = {
  relevance: "Mais relevantes",
  price_asc: "Menor preço",
  discount_desc: "Maior desconto",
  rating_desc: "Melhor avaliação",
};

export type SearchFilters = {
  minPrice?: number | null;
  maxPrice?: number | null;
  minDiscount?: number | null;
  sort?: SortKey;
  limit?: number;
  /** Página de resultados, começando em 1. Usada para "ver mais". */
  page?: number;
};

export type SearchRequest = {
  storeUrl: string;
  query: string;
  filters?: SearchFilters;
};

export type Product = {
  id: string;
  source: string;
  title: string;
  url: string;
  imageUrl?: string;
  currentPrice?: number;
  originalPrice?: number;
  currency?: string;
  discountPercentage?: number;
  rating?: number;
  reviewCount?: number;
  shippingText?: string;
  availability?: string;
};

/** De onde vieram os produtos desta resposta. */
export type ResultMode = "live" | "demo";

export type SearchSuccess = {
  store: string;
  storeId: string;
  domain: string;
  query: string;
  /** Filtros efetivamente aplicados, ja incluindo o que foi inferido do texto. */
  appliedFilters: Required<Omit<SearchFilters, "sort" | "limit" | "page">> & {
    sort: SortKey;
    limit: number;
    page: number;
  };
  /** `true` quando a fonte indica que ainda há mais páginas. */
  hasMore: boolean;
  /** Filtros que o backend deduziu da linguagem natural da busca. */
  inferredFromQuery: string[];
  mode: ResultMode;
  total: number;
  products: Product[];
  /** Avisos legiveis: campo indisponivel na fonte, ordenacao aproximada, etc. */
  notices: string[];
};

export type SearchErrorCode =
  | "INVALID_URL"
  | "UNSUPPORTED_STORE"
  | "INVALID_QUERY"
  | "INVALID_FILTERS"
  | "MISSING_CREDENTIALS"
  | "UPSTREAM_ERROR"
  | "UPSTREAM_TIMEOUT"
  | "RATE_LIMITED"
  | "INTERNAL_ERROR";

export type SearchFailure = {
  error: {
    code: SearchErrorCode;
    /** Mensagem segura para exibir ao usuario. Nunca contem detalhe interno. */
    message: string;
    /** Dominio detectado, quando aplicavel (usado na tela "loja nao suportada"). */
    domain?: string;
    retryable: boolean;
  };
};

export type SearchResponse = SearchSuccess | SearchFailure;

export function isFailure(r: SearchResponse): r is SearchFailure {
  return "error" in r;
}
