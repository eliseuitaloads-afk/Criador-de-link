import type { Product, SearchFilters, SortKey } from "@/lib/types";
import { validateStoreUrl, type UrlValidation } from "@/lib/security/url";

/** Filtros ja normalizados que o adaptador recebe. */
export type NormalizedFilters = {
  minPrice: number | null;
  maxPrice: number | null;
  minDiscount: number | null;
  sort: SortKey;
  limit: number;
};

export type AdapterSearchResult = {
  products: Product[];
  /** Avisos da fonte: campo indisponivel, ordenacao aproximada, etc. */
  notices?: string[];
  /** `true` quando a resposta veio do conjunto de demonstracao. */
  demo?: boolean;
};

export type AdapterStatus =
  /** Pronto para consultar a API real. */
  | { kind: "ready" }
  /** Implementado, mas faltam credenciais para operar. */
  | { kind: "needs_credentials"; missing: string[] }
  /** Ainda sem implementacao (nao deve ser registrado como suportado). */
  | { kind: "not_implemented" };

/**
 * Contrato que toda loja precisa cumprir.
 *
 * Um adaptador e a UNICA parte do sistema autorizada a falar com uma origem
 * externa, e sempre com um endpoint constante que ele mesmo declara em
 * `apiOrigins`. Nenhum adaptador recebe uma URL do usuario para buscar.
 */
export interface StoreAdapter {
  /** Identificador estavel, usado em logs, cache e no campo `source`. */
  readonly id: string;
  /** Nome exibido ao usuario. */
  readonly name: string;
  /** Dominios (sem `www.`) que este adaptador atende. */
  readonly domains: readonly string[];
  /** Origens externas que este adaptador pode chamar. Documental e auditavel. */
  readonly apiOrigins: readonly string[];
  /** Como os dados sao obtidos, exibido na interface. */
  readonly accessMethod: "official_api" | "affiliate_api";

  canHandle(url: string): boolean;
  validateUrl(url: string): UrlValidation;
  status(): Promise<AdapterStatus>;
  search(query: string, filters: NormalizedFilters, signal: AbortSignal): Promise<AdapterSearchResult>;
  normalizeProduct(raw: unknown): Product | null;
}

/**
 * Base com o comportamento que todo adaptador compartilha, para que uma loja
 * nova precise implementar apenas `search` e `normalizeProduct`.
 */
export abstract class BaseStoreAdapter implements StoreAdapter {
  abstract readonly id: string;
  abstract readonly name: string;
  abstract readonly domains: readonly string[];
  abstract readonly apiOrigins: readonly string[];
  abstract readonly accessMethod: "official_api" | "affiliate_api";

  canHandle(url: string): boolean {
    const v = this.validateUrl(url);
    if (!v.ok) return false;
    return this.domains.some(
      (d) => v.domain === d || v.domain.endsWith(`.${d}`),
    );
  }

  validateUrl(url: string): UrlValidation {
    return validateStoreUrl(url);
  }

  abstract status(): Promise<AdapterStatus>;
  abstract search(
    query: string,
    filters: NormalizedFilters,
    signal: AbortSignal,
  ): Promise<AdapterSearchResult>;
  abstract normalizeProduct(raw: unknown): Product | null;
}

/** Converte um valor desconhecido em numero finito positivo, ou `undefined`. */
export function toPrice(value: unknown): number | undefined {
  const n = typeof value === "string" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isFinite(n) || n <= 0) return undefined;
  return Math.round(n * 100) / 100;
}

/** Converte para inteiro >= 0, ou `undefined`. */
export function toCount(value: unknown): number | undefined {
  const n = typeof value === "string" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isFinite(n) || n < 0) return undefined;
  return Math.floor(n);
}

/**
 * Desconto derivado de dois precos publicados pela loja.
 * Retorna `undefined` se qualquer um dos dois faltar: nao inventamos desconto.
 */
export function discountFrom(
  current: number | undefined,
  original: number | undefined,
): number | undefined {
  if (current === undefined || original === undefined) return undefined;
  if (original <= current) return undefined;
  return Math.round(((original - current) / original) * 100);
}

export function emptyFilters(overrides: Partial<NormalizedFilters> = {}): NormalizedFilters {
  return {
    minPrice: null,
    maxPrice: null,
    minDiscount: null,
    sort: "relevance",
    limit: 24,
    ...overrides,
  };
}

export type { SearchFilters };
