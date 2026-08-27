import { redis } from "./kv";

/**
 * Rate limiting por janela fixa.
 *
 * Com Redis, a contagem e compartilhada entre instancias. Sem ele, cada
 * processo conta o seu — o que em serverless significa deixar passar N vezes o
 * limite, onde N e o numero de containers ativos. Por isso o Redis nao e
 * cosmetico aqui: e o que faz o limite existir de fato num deploy no Vercel.
 */
const WINDOW_MS = 60_000;
const MAX_REQUESTS = 20;

const local = new Map<string, { count: number; resetAt: number }>();

export type RateLimitResult = { allowed: boolean; remaining: number; resetAt: number };

export async function checkRateLimit(key: string, now = Date.now()): Promise<RateLimitResult> {
  const store = redis();

  if (store) {
    const bucket = Math.floor(now / WINDOW_MS);
    const redisKey = `busca-ofertas:rl:${key}:${bucket}`;
    const resetAt = (bucket + 1) * WINDOW_MS;
    try {
      const count = await store.incr(redisKey);
      if (count === 1) {
        // TTL um pouco maior que a janela, para cobrir relógios defasados.
        await store.expire(redisKey, Math.ceil(WINDOW_MS / 1000) + 5);
      }
      return {
        allowed: count <= MAX_REQUESTS,
        remaining: Math.max(0, MAX_REQUESTS - count),
        resetAt,
      };
    } catch (err) {
      // Redis fora do ar não deve derrubar a busca. Cai para o limite local,
      // que é mais fraco mas melhor do que nenhum.
      console.error("[rate-limit] Redis indisponível, usando contagem local:", err);
    }
  }

  const current = local.get(key);
  if (!current || current.resetAt <= now) {
    const resetAt = now + WINDOW_MS;
    local.set(key, { count: 1, resetAt });
    return { allowed: true, remaining: MAX_REQUESTS - 1, resetAt };
  }

  current.count += 1;
  return {
    allowed: current.count <= MAX_REQUESTS,
    remaining: Math.max(0, MAX_REQUESTS - current.count),
    resetAt: current.resetAt,
  };
}

export function clientKey(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for");
  const ip = forwarded?.split(",")[0]?.trim() || headers.get("x-real-ip") || "unknown";
  return ip;
}

export function resetRateLimit(): void {
  local.clear();
}
