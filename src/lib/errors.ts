import type { SearchErrorCode } from "./types";

/**
 * Erro que pode ser convertido diretamente em resposta HTTP.
 * A `message` sempre e escrita para o usuario final: sem stack, sem host
 * interno, sem corpo de resposta da API externa.
 */
export class SearchError extends Error {
  readonly code: SearchErrorCode;
  readonly status: number;
  readonly retryable: boolean;
  readonly domain?: string;

  constructor(
    code: SearchErrorCode,
    message: string,
    opts: { status?: number; retryable?: boolean; domain?: string } = {},
  ) {
    super(message);
    this.name = "SearchError";
    this.code = code;
    this.status = opts.status ?? defaultStatus(code);
    this.retryable = opts.retryable ?? defaultRetryable(code);
    this.domain = opts.domain;
  }
}

function defaultStatus(code: SearchErrorCode): number {
  switch (code) {
    case "INVALID_URL":
    case "INVALID_QUERY":
    case "INVALID_FILTERS":
      return 400;
    case "UNSUPPORTED_STORE":
      return 422;
    case "MISSING_CREDENTIALS":
      return 503;
    case "RATE_LIMITED":
      return 429;
    case "UPSTREAM_TIMEOUT":
      return 504;
    case "UPSTREAM_ERROR":
      return 502;
    default:
      return 500;
  }
}

function defaultRetryable(code: SearchErrorCode): boolean {
  return (
    code === "UPSTREAM_ERROR" ||
    code === "UPSTREAM_TIMEOUT" ||
    code === "RATE_LIMITED" ||
    code === "INTERNAL_ERROR"
  );
}
