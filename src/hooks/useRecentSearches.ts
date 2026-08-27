"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { SearchFilters } from "@/lib/types";

/**
 * Histórico local, sem conta e sem servidor.
 * Fica em localStorage e nunca sai do navegador da pessoa.
 *
 * O localStorage é tratado como store externa via `useSyncExternalStore`:
 * é o caminho que a React recomenda para dados fora do React, evita
 * `setState` dentro de efeito e ainda sincroniza entre abas de graça.
 */

const STORAGE_KEY = "busca-ofertas:recent";
const MAX_ITEMS = 8;

export type RecentSearch = {
  id: string;
  storeUrl: string;
  storeName: string;
  query: string;
  filters: SearchFilters;
  at: number;
};

const EMPTY: RecentSearch[] = [];

// O snapshot precisa ser referencialmente estável entre renders, senão a React
// entra em laço. Guardamos a última string lida e só reparseamos quando muda.
let lastRaw: string | null = null;
let lastParsed: RecentSearch[] = EMPTY;

const listeners = new Set<() => void>();

function parse(raw: string | null): RecentSearch[] {
  if (!raw) return EMPTY;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return EMPTY;
    const valid = parsed.filter(
      (item): item is RecentSearch =>
        !!item &&
        typeof item === "object" &&
        typeof (item as RecentSearch).query === "string" &&
        typeof (item as RecentSearch).storeUrl === "string",
    );
    return valid.length ? valid : EMPTY;
  } catch {
    return EMPTY;
  }
}

function getSnapshot(): RecentSearch[] {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return EMPTY;
  }
  if (raw !== lastRaw) {
    lastRaw = raw;
    lastParsed = parse(raw);
  }
  return lastParsed;
}

function getServerSnapshot(): RecentSearch[] {
  return EMPTY;
}

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  window.addEventListener("storage", onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

function write(next: RecentSearch[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Modo privativo ou cota cheia: o histórico é opcional, seguimos sem ele.
  }
  for (const listener of listeners) listener();
}

export function useRecentSearches() {
  const items = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const remember = useCallback((entry: Omit<RecentSearch, "id" | "at">) => {
    const id = `${entry.storeName}|${entry.query.toLowerCase()}`;
    const current = getSnapshot();
    write(
      [{ ...entry, id, at: Date.now() }, ...current.filter((i) => i.id !== id)].slice(0, MAX_ITEMS),
    );
  }, []);

  const clear = useCallback(() => write([]), []);

  return { items, remember, clear };
}
