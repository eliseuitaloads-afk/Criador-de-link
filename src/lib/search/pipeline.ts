import { z } from "zod";
import { SearchError } from "@/lib/errors";
import { TtlCache } from "@/lib/cache";
import { detectStore, resolveAdapter } from "@/lib/adapters/registry";
import type { NormalizedFilters } from "@/lib/adapters/adapter";
import { SORT_KEYS, type SearchSuccess, type SortKey } from "@/lib/types";
import { interpretQuery } from "./query-intent";
import { applyFilters, applySort, dedupe } from "./rank";

export const MAX_LIMIT = 48;
export const DEFAULT_LIMIT = 24;
const CACHE_TTL_MS = 90_000;

const cache = new TtlCache<SearchSuccess>(CACHE_TTL_MS, 200);

export function clearSearchCache(): void {
  cache.clear();
}

const priceField = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .transform((v) => {
    if (v === null || v === undefined || v === "") return null;
    const n = typeof v === "string" ? Number(v.replace(",", ".")) : v;
    return Number.isFinite(n) ? (n as number) : null;
  })
  .refine((v) => v === null || (v >= 0 && v <= 1_000_000), {
    message: "Valor fora da faixa aceita.",
  });

export const searchRequestSchema = z.object({
  storeUrl: z.string().min(1).max(2048),
  query: z.string().min(2, "Descreva o que você procura.").max(120),
  filters: z
    .object({
      minPrice: priceField,
      maxPrice: priceField,
      minDiscount: z
        .union([z.number(), z.string(), z.null()])
        .optional()
        .transform((v) => {
          if (v === null || v === undefined || v === "") return null;
          const n = typeof v === "string" ? Number(v) : v;
          return Number.isFinite(n) ? (n as number) : null;
        })
        .refine((v) => v === null || (v >= 0 && v <= 99), {
          message: "O desconto mínimo deve ficar entre 0 e 99.",
        }),
      sort: z.enum(SORT_KEYS as [SortKey, ...SortKey[]]).optional(),
      limit: z.number().int().min(1).max(MAX_LIMIT).optional(),
    })
    .optional(),
});

export type ParsedSearchRequest = z.infer<typeof searchRequestSchema>;

/** Remove marcacao e espacos redundantes do texto livre. */
export function sanitizeQuery(raw: string): string {
  return raw
    .replace(/[<>]/g, " ")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function cacheKey(adapterId: string, query: string, f: NormalizedFilters): string {
  return [adapterId, query.toLowerCase(), f.minPrice, f.maxPrice, f.minDiscount, f.sort, f.limit].join("|");
}

export async function runSearch(
  input: ParsedSearchRequest,
  signal: AbortSignal,
): Promise<SearchSuccess> {
  const detection = await detectStore(input.storeUrl);

  if (detection.kind === "invalid") {
    throw new SearchError("INVALID_URL", detection.message);
  }
  if (detection.kind === "unsupported") {
    throw new SearchError(
      "UNSUPPORTED_STORE",
      "Ainda não temos integração com esta loja.",
      { domain: detection.domain },
    );
  }

  const query = sanitizeQuery(input.query);
  if (query.length < 2) {
    throw new SearchError("INVALID_QUERY", "Descreva o que você procura.");
  }

  const intent = interpretQuery(query);
  const requested = input.filters;

  // O que o usuario definiu manualmente sempre vence a inferencia do texto.
  const filters: NormalizedFilters = {
    minPrice: requested?.minPrice ?? intent.minPrice ?? null,
    maxPrice: requested?.maxPrice ?? intent.maxPrice ?? null,
    minDiscount: requested?.minDiscount ?? null,
    sort: requested?.sort ?? intent.sort ?? "relevance",
    limit: requested?.limit ?? DEFAULT_LIMIT,
  };

  if (filters.minPrice !== null && filters.maxPrice !== null && filters.minPrice > filters.maxPrice) {
    throw new SearchError("INVALID_FILTERS", "O preço mínimo está acima do preço máximo.");
  }

  const inferredFromQuery =
    requested?.sort || requested?.maxPrice != null ? [] : intent.explanations;

  const adapter = resolveAdapter(input.storeUrl);
  if (!adapter) {
    throw new SearchError("UNSUPPORTED_STORE", "Ainda não temos integração com esta loja.", {
      domain: detection.domain,
    });
  }

  const key = cacheKey(adapter.id, intent.cleanedQuery, filters);
  const cached = cache.get(key);
  if (cached) return { ...cached, query, inferredFromQuery };

  const result = await adapter.search(intent.cleanedQuery, filters, signal);

  const ranked = applySort(
    applyFilters(dedupe(result.products), filters),
    filters.sort,
  ).slice(0, filters.limit);

  const notices = [...(result.notices ?? [])];
  if (filters.minDiscount !== null) {
    notices.push("Produtos sem desconto informado pela loja ficam fora quando há desconto mínimo.");
  }

  const response: SearchSuccess = {
    store: adapter.name,
    storeId: adapter.id,
    domain: detection.domain,
    query,
    appliedFilters: filters,
    inferredFromQuery,
    mode: result.demo ? "demo" : "live",
    total: ranked.length,
    products: ranked,
    notices,
  };

  cache.set(key, response);
  return response;
}
