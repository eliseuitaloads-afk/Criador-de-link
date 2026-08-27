import { NextResponse } from "next/server";
import { SearchError } from "@/lib/errors";
import { checkRateLimit, clientKey } from "@/lib/rate-limit";
import { runSearch, searchRequestSchema } from "@/lib/search/pipeline";
import type { SearchFailure } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const REQUEST_TIMEOUT_MS = 12_000;

function failure(error: SearchError): NextResponse<SearchFailure> {
  const body: SearchFailure = {
    error: {
      code: error.code,
      message: error.message,
      retryable: error.retryable,
      ...(error.domain ? { domain: error.domain } : {}),
    },
  };
  return NextResponse.json(body, { status: error.status });
}

export async function POST(request: Request) {
  const rate = await checkRateLimit(clientKey(request.headers));
  if (!rate.allowed) {
    const seconds = Math.max(1, Math.ceil((rate.resetAt - Date.now()) / 1000));
    return NextResponse.json(
      {
        error: {
          code: "RATE_LIMITED",
          message: `Muitas buscas seguidas. Tente de novo em ${seconds} segundos.`,
          retryable: true,
        },
      } satisfies SearchFailure,
      { status: 429, headers: { "Retry-After": String(seconds) } },
    );
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return failure(new SearchError("INVALID_QUERY", "A requisição não pôde ser lida."));
  }

  const parsed = searchRequestSchema.safeParse(payload);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const message =
      first?.path[0] === "storeUrl"
        ? "Informe o endereço da loja."
        : (first?.message ?? "Confira os dados da busca.");
    return failure(new SearchError("INVALID_QUERY", message));
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const result = await runSearch(parsed.data, controller.signal);
    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store", "X-RateLimit-Remaining": String(rate.remaining) },
    });
  } catch (error) {
    if (error instanceof SearchError) return failure(error);
    console.error("[api/search] erro nao tratado", error);
    return failure(
      new SearchError("INTERNAL_ERROR", "Algo saiu do lugar na nossa busca. Tente de novo."),
    );
  } finally {
    clearTimeout(timer);
  }
}
