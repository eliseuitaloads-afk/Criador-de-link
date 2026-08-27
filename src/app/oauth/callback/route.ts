import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { persistRefreshToken } from "@/lib/adapters/ml-token-store";
import { timingSafeEqual } from "node:crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Callback da autorização do Mercado Livre.
 *
 * Recebe o `code`, troca por tokens e grava o refresh token no armazenamento
 * compartilhado. É o que permite autorizar direto no domínio de produção —
 * necessário porque o Mercado Livre exige Redirect URI pública com HTTPS e
 * não aceita localhost.
 *
 * PROTEÇÃO: a rota só responde se `ML_AUTH_SECRET` estiver definido e o
 * parâmetro `state` for exatamente igual a ele. Sem o segredo configurado, a
 * rota responde 404. Isso evita que um terceiro chame o endpoint com um
 * código próprio e substitua a credencial da aplicação.
 *
 * O `state` viaja na barra de endereços, então trate esse segredo como algo
 * descartável: gere um valor aleatório, autorize, e troque depois se quiser.
 */

const TOKEN_URL = "https://api.mercadolibre.com/oauth/token";

function page(title: string, body: string, status: number) {
  return new NextResponse(
    `<!doctype html><html lang="pt-BR"><meta charset="utf-8">
<title>${title}</title>
<style>
 body{font:16px/1.6 ui-sans-serif,system-ui,sans-serif;max-width:44rem;margin:4rem auto;padding:0 1.5rem;color:#101522}
 h1{font-size:1.25rem} code,pre{font-family:ui-monospace,monospace;font-size:.85rem}
 pre{background:#f4f6fa;border:1px solid #dce2ed;border-radius:8px;padding:1rem;overflow-x:auto;white-space:pre-wrap;word-break:break-all}
 .ok{color:#076b45} .err{color:#b02a0c}
</style>
<h1>${title}</h1>${body}`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}

export async function GET(request: Request) {
  const secret = process.env.ML_AUTH_SECRET?.trim();
  if (!secret) {
    // Sem segredo configurado a rota não existe.
    return new NextResponse("Not Found", { status: 404 });
  }

  const params = new URL(request.url).searchParams;

  if (!timingSafeEqualStr(params.get("state") ?? "", secret)) {
    return new NextResponse("Not Found", { status: 404 });
  }

  const code = params.get("code");
  const oauthError = params.get("error");

  if (oauthError) {
    return page(
      "Autorização recusada",
      `<p class="err">O Mercado Livre devolveu <code>${escapeHtml(oauthError)}</code>.</p>
       <p>${escapeHtml(params.get("error_description") ?? "")}</p>`,
      400,
    );
  }

  if (!code) {
    return page(
      "Faltou o código",
      `<p>Esta rota espera o parâmetro <code>code</code>, enviado pelo Mercado Livre
       depois que você autoriza a aplicação. Comece a autorização pela URL indicada
       no README ou rode <code>node scripts/ml-auth.mjs</code>.</p>`,
      400,
    );
  }

  const { clientId, clientSecret } = env.mercadoLivre;
  const redirectUri = process.env.ML_REDIRECT_URI?.trim();

  if (!clientId || !clientSecret || !redirectUri) {
    return page(
      "Configuração incompleta",
      `<p class="err">Defina <code>ML_CLIENT_ID</code>, <code>ML_CLIENT_SECRET</code> e
       <code>ML_REDIRECT_URI</code> no <code>.env.local</code> antes de autorizar.</p>`,
      500,
    );
  }

  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: clientId,
    client_secret: clientSecret,
    code,
    redirect_uri: redirectUri,
  });

  const verifier = process.env.ML_CODE_VERIFIER?.trim();
  if (verifier) body.set("code_verifier", verifier);

  let payload: { refresh_token?: string; expires_in?: number; error?: string; message?: string };
  let ok = false;

  try {
    const res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
      cache: "no-store",
    });
    ok = res.ok;
    payload = await res.json();
  } catch (err) {
    return page("Falha de rede", `<pre>${escapeHtml(String(err))}</pre>`, 502);
  }

  if (!ok || !payload.refresh_token) {
    return page(
      "O Mercado Livre recusou a troca",
      `<pre>${escapeHtml(JSON.stringify(payload, null, 2))}</pre>
       <p>Causas comuns: o <code>code</code> expirou ou já foi usado, ou a
       <code>ML_REDIRECT_URI</code> não é idêntica à cadastrada no painel.</p>`,
      400,
    );
  }

  await persistRefreshToken(payload.refresh_token);

  return page(
    "Autorização concluída",
    `<p class="ok">O refresh token foi gravado. A busca no Mercado Livre já deve funcionar.</p>
     <p>Guarde este valor também no seu <code>.env.local</code>, como semente:</p>
     <pre>ML_REFRESH_TOKEN=${escapeHtml(payload.refresh_token)}</pre>
     <p>O Mercado Livre rotaciona esse token a cada renovação, então a partir daqui
     o valor vivo fica no armazenamento compartilhado (Redis em produção,
     <code>.ml-token.json</code> localmente). Ele vale como senha.</p>
     <p>Considere remover <code>ML_AUTH_SECRET</code> agora que a autorização
     terminou: sem ele esta rota volta a responder 404.</p>
     <p><a href="/">Voltar para a busca</a></p>`,
    200,
  );
}

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
}

/** Comparação de tempo constante, para o segredo não vazar por temporização. */
function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}
