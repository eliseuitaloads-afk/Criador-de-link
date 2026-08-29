import { NextResponse } from "next/server";
import { detectStore, listAdapters } from "@/lib/adapters/registry";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/stores           -> lojas com conector implementado
 * GET /api/stores?url=...   -> identificacao da loja para o campo do formulario
 *
 * Nao expoe segredo algum: apenas o NOME das variaveis que faltam, para que a
 * pessoa que hospeda a aplicacao saiba o que configurar.
 */
export async function GET(request: Request) {
  const url = new URL(request.url).searchParams.get("url");

  if (url) {
    return NextResponse.json(await detectStore(url), {
      headers: { "Cache-Control": "no-store" },
    });
  }

  const stores = await Promise.all(listAdapters().map(async (adapter) => {
    const status = await adapter.status();
    return {
      id: adapter.id,
      name: adapter.name,
      domains: [...adapter.domains],
      accessMethod: adapter.accessMethod,
      available: adapter.unavailabilityNote ? false : status.kind === "ready",
      missingCredentials: status.kind === "needs_credentials" ? status.missing : [],
      blockedReason:
        adapter.unavailabilityNote ??
        (status.kind === "blocked_upstream" ? status.reason : null),
    };
  }));

  return NextResponse.json({ stores });
}
