import type { StoreAdapter } from "./adapter";
import { MercadoLivreAdapter } from "./mercadolivre";
import { ShopeeAdapter } from "./shopee";
import { AmazonBrAdapter } from "./amazon";
import { validateStoreUrl } from "@/lib/security/url";

/**
 * Registro central de adaptadores.
 *
 * Adicionar uma loja nova = criar a classe e incluir uma linha aqui.
 * Nenhuma outra parte da aplicacao precisa mudar.
 *
 * Este array tambem e a allowlist de dominios do backend: um dominio que nao
 * esteja em nenhum adaptador nunca vira uma requisicao externa.
 */
const ADAPTERS: StoreAdapter[] = [
  new MercadoLivreAdapter(),
  new ShopeeAdapter(),
  new AmazonBrAdapter(),
];

export function listAdapters(): readonly StoreAdapter[] {
  return ADAPTERS;
}

/** Todos os dominios aceitos, sem duplicatas. */
export function allowedDomains(): string[] {
  return [...new Set(ADAPTERS.flatMap((a) => [...a.domains]))].sort();
}

/** Encontra o adaptador responsavel por uma URL, ou `null`. */
export function resolveAdapter(url: string): StoreAdapter | null {
  return ADAPTERS.find((a) => a.canHandle(url)) ?? null;
}

export type StoreDetection =
  | { kind: "invalid"; message: string }
  | { kind: "unsupported"; domain: string }
  | {
      kind: "supported";
      domain: string;
      adapterId: string;
      storeName: string;
      accessMethod: StoreAdapter["accessMethod"];
      available: boolean;
      missingCredentials: string[];
    };

/**
 * Identifica a loja a partir da URL. Usado tanto pela rota de busca quanto
 * pelo endpoint que alimenta o feedback ao vivo do formulario.
 */
export async function detectStore(url: string): Promise<StoreDetection> {
  const validation = validateStoreUrl(url);
  if (!validation.ok) return { kind: "invalid", message: validation.message };

  const adapter = resolveAdapter(url);
  if (!adapter) return { kind: "unsupported", domain: validation.domain };

  const status = await adapter.status();
  return {
    kind: "supported",
    domain: validation.domain,
    adapterId: adapter.id,
    storeName: adapter.name,
    accessMethod: adapter.accessMethod,
    available: status.kind === "ready",
    missingCredentials: status.kind === "needs_credentials" ? status.missing : [],
  };
}
