#!/usr/bin/env node
/**
 * Autorização inicial do Mercado Livre.
 *
 * Roda uma vez, na sua máquina, e devolve o ML_REFRESH_TOKEN.
 *
 *   node scripts/ml-auth.mjs
 *
 * Por que isso é necessário: o Mercado Livre não aceita
 * `grant_type=client_credentials`. Só existem "authorization_code" e
 * "refresh_token". Então alguém precisa autorizar a aplicação uma vez, no
 * navegador, com uma conta real. Daí em diante o servidor se vira sozinho
 * trocando o refresh token por access tokens de 6 horas.
 *
 * O script não sobe servidor local nem abre porta. Você cola o código que
 * aparece na barra de endereços depois do redirecionamento.
 */

import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";

const TOKEN_URL = "https://api.mercadolibre.com/oauth/token";
const AUTH_URL = "https://auth.mercadolivre.com.br/authorization";

const rl = createInterface({ input: stdin, output: stdout });

function abort(message) {
  console.error(`\n✗ ${message}`);
  rl.close();
  process.exit(1);
}

console.log(`
┌────────────────────────────────────────────────────────────┐
│  Busca Ofertas — autorização do Mercado Livre              │
└────────────────────────────────────────────────────────────┘

Antes de começar, você precisa ter criado uma aplicação em
https://developers.mercadolivre.com.br → "Suas aplicações" → "Criar aplicação".

Anote de lá: App ID, Secret Key e a Redirect URI que você cadastrou.
A Redirect URI precisa ser exatamente igual à cadastrada no painel, inclusive
a barra final, e não pode conter informação variável. Se o painel aceitou
http://localhost:3000/oauth/callback, use esse mesmo valor aqui.
`);

const clientId = (await rl.question("App ID (client_id): ")).trim();
const clientSecret = (await rl.question("Secret Key (client_secret): ")).trim();
const redirectUri = (await rl.question("Redirect URI cadastrada: ")).trim();

if (!clientId || !clientSecret || !redirectUri) {
  abort("Os três valores são obrigatórios.");
}

// O state protege contra respostas que não vieram de um pedido nosso.
const state = randomUUID();

const authorizeUrl =
  `${AUTH_URL}?response_type=code` +
  `&client_id=${encodeURIComponent(clientId)}` +
  `&redirect_uri=${encodeURIComponent(redirectUri)}` +
  `&state=${state}`;

console.log(`
─────────────────────────────────────────────────────────────
1. Abra este endereço no navegador, logado na conta que vai
   ser dona da integração:

${authorizeUrl}

2. Autorize a aplicação.

3. Você será redirecionado para a sua Redirect URI com um
   parâmetro "code" na barra de endereços. A página pode dar
   erro — isso não importa, o que interessa é a URL.

   Exemplo:  ${redirectUri}?code=TG-abc123...&state=${state}

   Confira que o state na URL é exatamente:
   ${state}

4. Copie o valor de "code" e cole abaixo.
   Ele expira em poucos minutos e só pode ser usado uma vez.
─────────────────────────────────────────────────────────────
`);

const code = (await rl.question("code: ")).trim();
if (!code) abort("Nenhum código informado.");

console.log("\nTrocando o código pelo token…");

const body = new URLSearchParams({
  grant_type: "authorization_code",
  client_id: clientId,
  client_secret: clientSecret,
  code,
  redirect_uri: redirectUri,
});

let res;
try {
  res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: body.toString(),
  });
} catch (err) {
  abort(`Falha de rede: ${err.message}`);
}

const payload = await res.json().catch(() => ({}));

if (!res.ok || !payload.refresh_token) {
  console.error(`\n✗ O Mercado Livre recusou a troca (HTTP ${res.status}).`);
  console.error(JSON.stringify(payload, null, 2));
  console.error(`
Causas comuns:
  invalid_grant          o code expirou, já foi usado, ou a redirect_uri
                         não é idêntica à cadastrada na aplicação
  invalid_client         App ID ou Secret Key errados
  unsupported_grant_type você alterou o grant_type — deixe authorization_code
  sem refresh_token      a aplicação não pediu o escopo offline_access;
                         confira as permissões dela no painel
`);
  rl.close();
  process.exit(1);
}

const tokenFile = process.env.ML_TOKEN_FILE?.trim() || ".ml-token.json";
try {
  writeFileSync(
    tokenFile,
    JSON.stringify({ refreshToken: payload.refresh_token, updatedAt: new Date().toISOString() }, null, 2),
    { mode: 0o600 },
  );
} catch (err) {
  console.error(`\n⚠ Não consegui gravar ${tokenFile}: ${err.message}`);
}

console.log(`
✓ Autorização concluída. Token gravado em ${tokenFile}.

Adicione ao seu .env.local:

ML_CLIENT_ID=${clientId}
ML_CLIENT_SECRET=${clientSecret}
ML_REFRESH_TOKEN=${payload.refresh_token}

O access_token dura ${payload.expires_in ?? 21600} segundos e a aplicação
renova sozinha. Guarde o refresh token como senha: ele dá acesso à conta.

Importante: o refresh token do Mercado Livre é de uso único e expira em 6
meses. A cada renovação a API devolve um novo, que a aplicação grava em
${tokenFile}. Não versione esse arquivo e não o sobrescreva com o valor
antigo do .env — ele deixa de valer depois da primeira renovação.
`);

rl.close();
