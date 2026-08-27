import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { redis } from "@/lib/kv";

/**
 * Armazenamento do refresh token do Mercado Livre.
 *
 * O refresh token do Mercado Livre e de USO UNICO: cada renovacao devolve um
 * novo e invalida o anterior. Guardar so em memoria ou so no .env quebra a
 * integracao no primeiro restart depois de uma renovacao.
 *
 * Duas estrategias, escolhidas pelo ambiente:
 *
 *   Redis      quando a integracao esta configurada (producao, serverless).
 *              E a unica correta com varias instancias.
 *   Arquivo    fora disso. Simples e suficiente para uma instancia so.
 *
 * `ML_REFRESH_TOKEN` e apenas a semente da primeira execucao. Depois da
 * primeira rotacao, o valor guardado vence a variavel de ambiente.
 */

const REDIS_KEY = "busca-ofertas:ml:refresh_token";
const DEFAULT_PATH = ".ml-token.json";

type Stored = { refreshToken: string; updatedAt: string };

// Cache de processo, para nao ir ao Redis a cada chamada.
let cached: string | null = null;
let cacheLoaded = false;

function filePath(): string {
  return process.env.ML_TOKEN_FILE?.trim() || DEFAULT_PATH;
}

function readFromDisk(): string | undefined {
  try {
    const parsed = JSON.parse(readFileSync(filePath(), "utf8")) as Stored;
    if (typeof parsed.refreshToken === "string" && parsed.refreshToken) {
      return parsed.refreshToken;
    }
  } catch {
    // Ausencia do arquivo na primeira execucao e o caso normal.
  }
  return undefined;
}

function writeToDisk(token: string): void {
  const path = filePath();
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(
    path,
    JSON.stringify({ refreshToken: token, updatedAt: new Date().toISOString() } satisfies Stored, null, 2),
    { mode: 0o600 },
  );
}

/** Token guardado pela última rotação; `undefined` se ainda não houve nenhuma. */
export async function storedRefreshToken(): Promise<string | undefined> {
  if (cacheLoaded) return cached ?? undefined;

  const store = redis();
  if (store) {
    try {
      const value = await store.get<string>(REDIS_KEY);
      cacheLoaded = true;
      cached = value ?? null;
      return cached ?? undefined;
    } catch (err) {
      // Falha de leitura não deve derrubar a busca: a semente do .env ainda
      // pode servir. Mas não marcamos como carregado, para tentar de novo.
      console.error("[mercadolivre] falha ao ler o refresh token do Redis:", err);
      return undefined;
    }
  }

  cacheLoaded = true;
  cached = readFromDisk() ?? null;
  return cached ?? undefined;
}

/** Persiste o token devolvido pela renovação, substituindo o anterior. */
export async function persistRefreshToken(token: string): Promise<void> {
  cached = token;
  cacheLoaded = true;

  const store = redis();
  if (store) {
    try {
      await store.set(REDIS_KEY, token);
    } catch (err) {
      console.error(
        "[mercadolivre] NÃO foi possível gravar o refresh token rotacionado no Redis. " +
          "A integração vai parar assim que este container morrer. Detalhe:",
        err,
      );
    }
    return;
  }

  try {
    writeToDisk(token);
  } catch (err) {
    console.error(
      "[mercadolivre] não foi possível gravar o refresh token rotacionado em disco. " +
        "A integração vai parar após um restart. Detalhe:",
      err,
    );
  }
}

/** Exposto para os testes. */
export function resetRefreshTokenStore(): void {
  cached = null;
  cacheLoaded = false;
}
