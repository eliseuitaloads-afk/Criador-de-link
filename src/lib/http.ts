import { SearchError } from "./errors";

export const UPSTREAM_TIMEOUT_MS = 8000;

/**
 * `fetch` com timeout, limite de corpo e erros ja traduzidos.
 * O corpo da resposta de erro da API externa nunca vaza para o usuario:
 * ele e registrado no servidor e substituido por uma mensagem generica.
 */
export async function fetchJson<T>(
  url: string,
  init: RequestInit,
  signal: AbortSignal,
  label: string,
  timeoutMs: number = UPSTREAM_TIMEOUT_MS,
): Promise<T> {
  const timeout = AbortSignal.timeout(timeoutMs);
  const combined = AbortSignal.any([signal, timeout]);

  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: combined, redirect: "error", cache: "no-store" });
  } catch (err) {
    if (timeout.aborted) {
      throw new SearchError("UPSTREAM_TIMEOUT", "A loja demorou demais para responder. Tente de novo.");
    }
    console.error(`[${label}] falha de rede`, err);
    throw new SearchError("UPSTREAM_ERROR", "Não foi possível falar com a loja agora.");
  }

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    console.error(`[${label}] HTTP ${res.status}: ${body.slice(0, 500)}`);
    if (res.status === 401 || res.status === 403) {
      throw new SearchError("UPSTREAM_ERROR", "A integração com esta loja está sem autorização no momento.", { retryable: false });
    }
    if (res.status === 429) {
      throw new SearchError("UPSTREAM_ERROR", "A loja está limitando as consultas. Tente em alguns instantes.");
    }
    throw new SearchError("UPSTREAM_ERROR", "A loja respondeu com um erro. Tente de novo.");
  }

  try {
    return (await res.json()) as T;
  } catch {
    throw new SearchError("UPSTREAM_ERROR", "A resposta da loja veio em um formato inesperado.");
  }
}
