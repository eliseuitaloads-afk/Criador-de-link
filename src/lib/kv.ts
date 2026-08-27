import { Redis } from "@upstash/redis";

/**
 * Armazenamento compartilhado entre instancias.
 *
 * POR QUE EXISTE: em serverless (Vercel, Lambda) cada requisicao pode cair
 * num container diferente, com memoria e disco proprios e efemeros. Duas
 * coisas deste projeto deixam de funcionar nesse modelo:
 *
 *  1. o refresh token do Mercado Livre, que e de uso unico — se cada instancia
 *     rotacionar por conta propria, uma invalida o token das outras;
 *  2. o rate limiting, que contando so na memoria local deixa passar N vezes
 *     o limite, onde N e o numero de instancias ativas.
 *
 * Quando as variaveis da integracao Redis existem, usamos Redis. Fora disso
 * (desenvolvimento local, `next start` numa VM) caimos para disco e memoria,
 * que resolvem bem o caso de instancia unica.
 */

let client: Redis | null = null;
let checked = false;

export function redis(): Redis | null {
  if (checked) return client;
  checked = true;

  const url =
    process.env.KV_REST_API_URL?.trim() || process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token =
    process.env.KV_REST_API_TOKEN?.trim() || process.env.UPSTASH_REDIS_REST_TOKEN?.trim();

  if (!url || !token) return null;

  client = new Redis({
    url,
    token,
    // O padrão tenta 5 vezes com backoff, o que gasta segundos antes de
    // desistir. Numa requisição com orçamento de 12s isso é caro demais:
    // preferimos falhar rápido e cair para o modo local.
    retry: { retries: 1, backoff: () => 100 },
  });
  return client;
}

/** `true` quando ha armazenamento compartilhado disponivel. */
export function hasSharedStore(): boolean {
  return redis() !== null;
}

/** Exposto para os testes. */
export function resetRedisClient(): void {
  client = null;
  checked = false;
}
