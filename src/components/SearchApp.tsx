"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { StoreDetection } from "@/lib/adapters/registry";
import {
  SORT_LABELS,
  isFailure,
  type Product,
  type SearchFailure,
  type SearchFilters,
  type SearchSuccess,
  type SortKey,
} from "@/lib/types";
import { ProductCard } from "./ProductCard";
import { RetryButton, SkeletonGrid, StatePanel } from "./States";
import { useRecentSearches } from "@/hooks/useRecentSearches";

type Status = "idle" | "loading" | "success" | "error";

type StoreSummary = {
  id: string;
  name: string;
  domains: string[];
  available: boolean;
  blockedReason?: string | null;
};

const EMPTY_FILTERS: SearchFilters = {
  minPrice: null,
  maxPrice: null,
  minDiscount: null,
  sort: "relevance",
  limit: 24,
};

const inputClass =
  "w-full rounded-md border border-line bg-surface px-3 py-2.5 text-sm text-ink placeholder:text-[13px] focus:border-brand focus:outline-none";

const labelClass = "block text-xs font-medium uppercase tracking-wide text-muted";

export function SearchApp() {
  const [storeUrl, setStoreUrl] = useState("");
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<SearchFilters>(EMPTY_FILTERS);
  const [showFilters, setShowFilters] = useState(false);

  // Guarda a URL junto do resultado: assim o render descarta uma detecção
  // antiga sem precisar de um setState síncrono dentro do efeito.
  const [detected, setDetected] = useState<{ url: string; result: StoreDetection } | null>(null);
  const [stores, setStores] = useState<StoreSummary[]>([]);

  const [status, setStatus] = useState<Status>("idle");
  const [result, setResult] = useState<SearchSuccess | null>(null);
  const [error, setError] = useState<SearchFailure["error"] | null>(null);
  // Acumula produtos ao longo das páginas de uma mesma busca. Zera quando a
  // loja, o texto ou os filtros mudam.
  const [accumulated, setAccumulated] = useState<Product[]>([]);
  const [loadingMore, setLoadingMore] = useState(false);

  const { items: recent, remember, clear } = useRecentSearches();
  const inFlight = useRef<AbortController | null>(null);

  useEffect(() => {
    fetch("/api/stores")
      .then((r) => r.json())
      .then((d: { stores: StoreSummary[] }) => setStores(d.stores ?? []))
      .catch(() => setStores([]));
  }, []);

  // Identificação da loja enquanto a pessoa digita, com folga entre as chamadas.
  useEffect(() => {
    const value = storeUrl.trim();
    if (!value) return;

    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/stores?url=${encodeURIComponent(value)}`, { signal: controller.signal })
        .then((r) => r.json())
        .then((result: StoreDetection) => setDetected({ url: value, result }))
        .catch(() => {});
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [storeUrl]);

  const detection = detected && detected.url === storeUrl.trim() ? detected.result : null;
  const storeAvailable = detection?.kind === "supported" && detection.available;
  const canSubmit = storeAvailable && query.trim().length >= 2 && status !== "loading";

  const runSearch = useCallback(
    async (overrides?: {
      storeUrl?: string;
      query?: string;
      filters?: SearchFilters;
      /** Quando true, anexa à lista atual em vez de substituir. */
      append?: boolean;
    }) => {
      const payloadStoreUrl = (overrides?.storeUrl ?? storeUrl).trim();
      const payloadQuery = (overrides?.query ?? query).trim();
      const payloadFilters = overrides?.filters ?? filters;
      const append = overrides?.append ?? false;

      if (!payloadStoreUrl || payloadQuery.length < 2) return;

      inFlight.current?.abort();
      const controller = new AbortController();
      inFlight.current = controller;

      if (append) setLoadingMore(true);
      else setStatus("loading");
      setError(null);

      try {
        const res = await fetch("/api/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            storeUrl: payloadStoreUrl,
            query: payloadQuery,
            filters: payloadFilters,
          }),
          signal: controller.signal,
        });
        const data = await res.json();

        if (isFailure(data)) {
          // Um "ver mais" que falha não deve apagar o que já está na tela.
          if (!append) {
            setError(data.error);
            setResult(null);
            setStatus("error");
          } else {
            setError(data.error);
          }
          return;
        }

        const success = data as SearchSuccess;
        setResult(success);
        setStatus("success");
        setAccumulated((prev) => {
          if (!append) return success.products;
          // Dedup por id ao juntar páginas: a fonte pode repetir um item entre
          // páginas, e mostrar duplicado seria pior que perder um.
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...success.products.filter((p) => !seen.has(p.id))];
        });

        if (!append) {
          remember({
            storeUrl: payloadStoreUrl,
            storeName: success.store,
            query: payloadQuery,
            filters: payloadFilters,
          });
        }
      } catch (err) {
        if ((err as Error)?.name === "AbortError") return;
        if (append) return; // silencia falha de "ver mais"; a lista atual fica
        setError({
          code: "INTERNAL_ERROR",
          message: "Não conseguimos falar com o serviço de busca. Verifique sua conexão.",
          retryable: true,
        });
        setResult(null);
        setStatus("error");
      } finally {
        setLoadingMore(false);
      }
    },
    [storeUrl, query, filters, remember],
  );

  const changeSort = useCallback(
    (sort: SortKey) => {
      // Trocar ordenação recomeça da página 1: misturar ordens entre páginas
      // acumuladas produziria uma lista sem ordem alguma.
      const next = { ...filters, sort, page: 1 };
      setFilters(next);
      if (status === "success") void runSearch({ filters: next });
    },
    [filters, status, runSearch],
  );

  const loadMore = useCallback(() => {
    if (!result || loadingMore) return;
    const nextPage = result.appliedFilters.page + 1;
    const next = { ...filters, page: nextPage };
    setFilters(next);
    void runSearch({ filters: next, append: true });
  }, [result, loadingMore, filters, runSearch]);

  const cheapestId = useMemo(() => {
    if (accumulated.length < 2) return null;
    let best: { id: string; price: number } | null = null;
    for (const p of accumulated) {
      if (p.currentPrice === undefined) continue;
      if (!best || p.currentPrice < best.price) best = { id: p.id, price: p.currentPrice };
    }
    return best?.id ?? null;
  }, [accumulated]);

  return (
    <div className="flex flex-col gap-8">
      <form
        className="rounded-(--radius-card) border border-line bg-surface p-5 sm:p-7"
        onSubmit={(e) => {
          e.preventDefault();
          const next = { ...filters, page: 1 };
          setFilters(next);
          void runSearch({ filters: next });
        }}
      >
        <div className="flex flex-col gap-5">
          {/* 1. Loja */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="store-url" className={labelClass}>
              Loja
            </label>
            <input
              id="store-url"
              name="storeUrl"
              type="url"
              inputMode="url"
              autoComplete="url"
              spellCheck={false}
              placeholder="Cole o link da loja"
              value={storeUrl}
              onChange={(e) => setStoreUrl(e.target.value)}
              aria-describedby="store-help store-status"
              className={`${inputClass} font-mono`}
            />
            <p id="store-help" className="text-xs text-muted">
              Exemplo: https://www.mercadolivre.com.br
            </p>
            <StoreStatus detection={detection} stores={stores} />
          </div>

          {/* 2. Busca */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="query" className={labelClass}>
              O que você procura?
            </label>
            <input
              id="query"
              name="query"
              type="search"
              placeholder="tênis feminino até 200 reais"
              value={query}
              maxLength={120}
              onChange={(e) => setQuery(e.target.value)}
              aria-describedby="query-help"
              className={inputClass}
            />
            <p id="query-help" className="text-xs text-muted">
              Pode escrever do seu jeito. &ldquo;até 200 reais&rdquo; vira preço máximo e
              &ldquo;barato&rdquo; vira ordenação por menor preço.
            </p>
          </div>

          {/* 3. Filtros */}
          <div className="border-t border-line pt-4">
            <button
              type="button"
              onClick={() => setShowFilters((v) => !v)}
              aria-expanded={showFilters}
              aria-controls="filters"
              className="text-sm font-medium text-brand hover:underline"
            >
              {showFilters ? "Ocultar filtros" : "Filtros"}
            </button>

            {showFilters && (
              <div id="filters" className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-5">
                <NumberField
                  id="min-price"
                  label="Preço mínimo"
                  prefix="R$"
                  value={filters.minPrice}
                  onChange={(v) => setFilters((f) => ({ ...f, minPrice: v }))}
                />
                <NumberField
                  id="max-price"
                  label="Preço máximo"
                  prefix="R$"
                  value={filters.maxPrice}
                  onChange={(v) => setFilters((f) => ({ ...f, maxPrice: v }))}
                />
                <NumberField
                  id="min-discount"
                  label="Desconto mínimo"
                  suffix="%"
                  max={99}
                  value={filters.minDiscount}
                  onChange={(v) => setFilters((f) => ({ ...f, minDiscount: v }))}
                />
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="limit" className={labelClass}>
                    Resultados
                  </label>
                  <select
                    id="limit"
                    value={filters.limit ?? 24}
                    onChange={(e) => setFilters((f) => ({ ...f, limit: Number(e.target.value) }))}
                    className={inputClass}
                  >
                    {[12, 24, 36, 48].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="col-span-2 flex flex-col gap-1.5 lg:col-span-1">
                  <label htmlFor="sort" className={labelClass}>
                    Ordenação
                  </label>
                  <select
                    id="sort"
                    value={filters.sort ?? "relevance"}
                    onChange={(e) => setFilters((f) => ({ ...f, sort: e.target.value as SortKey }))}
                    className={inputClass}
                  >
                    {(Object.keys(SORT_LABELS) as SortKey[]).map((key) => (
                      <option key={key} value={key}>
                        {SORT_LABELS[key]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* 4. Botão */}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={!canSubmit}
              className="rounded-md bg-brand px-5 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {status === "loading" ? "Pesquisando produtos..." : "Buscar ofertas"}
            </button>
            {status === "loading" && (
              <span className="text-sm text-muted">Consultando a loja…</span>
            )}
          </div>
        </div>
      </form>

      {recent.length > 0 && status !== "loading" && (
        <section aria-labelledby="recent-title">
          <div className="mb-3 flex items-baseline justify-between gap-4">
            <h2 id="recent-title" className={labelClass}>
              Pesquisas recentes
            </h2>
            <button type="button" onClick={clear} className="text-xs text-muted hover:text-brand hover:underline">
              Limpar
            </button>
          </div>
          <ul className="flex flex-wrap gap-2">
            {recent.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => {
                    setStoreUrl(item.storeUrl);
                    setQuery(item.query);
                    setFilters(item.filters);
                    void runSearch({
                      storeUrl: item.storeUrl,
                      query: item.query,
                      filters: { ...item.filters, page: 1 },
                    });
                  }}
                  className="rounded-full border border-line bg-surface px-3 py-1.5 text-xs text-ink hover:border-brand hover:text-brand"
                >
                  {item.query}
                  <span className="text-muted"> — {item.storeName}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-live="polite" aria-busy={status === "loading"}>
        {status === "loading" && <SkeletonGrid count={filters.limit && filters.limit < 12 ? filters.limit : 8} />}

        {status === "error" && error && (
          <StatePanel
            tone="alert"
            title={
              error.code === "UNSUPPORTED_STORE"
                ? "Ainda não temos integração com esta loja."
                : "A busca não foi concluída"
            }
            action={error.retryable ? <RetryButton onClick={() => void runSearch()} /> : undefined}
          >
            <p>{error.message}</p>
            {error.domain && (
              <p className="mt-2">
                Domínio detectado: <span className="font-mono text-ink">{error.domain}</span>
              </p>
            )}
          </StatePanel>
        )}

        {status === "success" && result && result.total === 0 && (
          <StatePanel title="Nenhum produto correspondente foi encontrado.">
            <p>
              Tente outras palavras-chave, remova o preço máximo ou aumente a faixa de
              desconto. Buscas curtas e específicas costumam trazer mais resultados.
            </p>
          </StatePanel>
        )}

        {status === "success" && result && result.total > 0 && (
          <div className="flex flex-col gap-5">
            {result.mode === "demo" && (
              <p className="rounded-md border border-sale/30 bg-sale-soft px-4 py-3 text-sm text-ink">
                <strong className="font-semibold">Modo demonstração.</strong> Estes não são
                produtos reais da {result.store}. Configure as credenciais da loja para ver o
                catálogo verdadeiro.
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-4">
              <p className="text-sm text-muted">
                <span className="numerals font-semibold text-ink">{accumulated.length}</span>{" "}
                {accumulated.length === 1 ? "produto" : "produtos"} em{" "}
                <span className="font-medium text-ink">{result.store}</span>
                {result.appliedFilters.page > 1 && (
                  <> · página {result.appliedFilters.page}</>
                )}
                {result.inferredFromQuery.length > 0 && (
                  <> · aplicamos {result.inferredFromQuery.join(" e ")}</>
                )}
              </p>

              <div className="flex items-center gap-2">
                <label htmlFor="sort-inline" className="text-xs text-muted">
                  Ordenar por
                </label>
                <select
                  id="sort-inline"
                  value={result.appliedFilters.sort}
                  onChange={(e) => changeSort(e.target.value as SortKey)}
                  className="rounded-md border border-line bg-surface px-2 py-1.5 text-sm text-ink"
                >
                  {(Object.keys(SORT_LABELS) as SortKey[]).map((key) => (
                    <option key={key} value={key}>
                      {SORT_LABELS[key]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {accumulated.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  storeName={result.store}
                  isCheapest={product.id === cheapestId}
                  isDemo={result.mode === "demo"}
                />
              ))}
            </div>

            {result.hasMore ? (
              <div className="flex justify-center pt-2">
                <button
                  type="button"
                  onClick={loadMore}
                  disabled={loadingMore}
                  className="rounded-md border border-brand bg-surface px-5 py-2.5 text-sm font-medium text-brand hover:bg-brand-soft disabled:opacity-50"
                >
                  {loadingMore ? "Carregando..." : "Ver mais produtos"}
                </button>
              </div>
            ) : (
              accumulated.length > 0 && (
                <p className="pt-2 text-center text-xs text-muted">
                  Fim dos resultados desta busca.
                </p>
              )
            )}

            {result.notices.length > 0 && (
              <ul className="flex flex-col gap-1 border-t border-line pt-4 text-xs text-muted">
                {result.notices.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function StoreStatus({
  detection,
  stores,
}: {
  detection: StoreDetection | null;
  stores: StoreSummary[];
}) {
  if (!detection) {
    return (
      <p id="store-status" className="text-xs text-muted">
        Lojas compatíveis:{" "}
        {stores.length > 0
          ? stores.map((s) => s.name).join(", ")
          : "Mercado Livre, Shopee, Amazon Brasil"}
        .
      </p>
    );
  }

  if (detection.kind === "invalid") {
    return (
      <p id="store-status" role="alert" className="text-xs font-medium text-sale">
        {detection.message}
      </p>
    );
  }

  if (detection.kind === "unsupported") {
    return (
      <p id="store-status" role="alert" className="text-xs text-sale">
        Ainda não temos integração com{" "}
        <span className="font-mono font-medium">{detection.domain}</span>.
      </p>
    );
  }

  const statusLabel = detection.available ? (
    <span className="text-price"> · integração ativa</span>
  ) : detection.blockedReason ? (
    <span className="text-sale"> · indisponível no momento</span>
  ) : (
    <span className="text-sale"> · integração aguardando credenciais neste ambiente</span>
  );

  return (
    <>
      <p id="store-status" className="text-xs text-muted">
        <span className="font-medium text-ink">{detection.storeName}</span>{" "}
        <span className="font-mono">({detection.domain})</span>
        {statusLabel}
      </p>
      {detection.blockedReason && (
        <p className="mt-1 text-xs leading-relaxed text-muted">{detection.blockedReason}</p>
      )}
    </>
  );
}

function NumberField({
  id,
  label,
  value,
  onChange,
  prefix,
  suffix,
  max,
}: {
  id: string;
  label: string;
  value: number | null | undefined;
  onChange: (v: number | null) => void;
  prefix?: string;
  suffix?: string;
  max?: number;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <div className="relative">
        {prefix && (
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-xs text-muted">
            {prefix}
          </span>
        )}
        <input
          id={id}
          type="number"
          inputMode="decimal"
          min={0}
          max={max}
          step="0.01"
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
          className={`${inputClass} numerals ${prefix ? "pl-9" : ""} ${suffix ? "pr-8" : ""}`}
        />
        {suffix && (
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-xs text-muted">
            {suffix}
          </span>
        )}
      </div>
    </div>
  );
}
