# Deploy no Vercel

O Vercel resolve o problema da Redirect URI: você ganha um domínio HTTPS
público, que é o que o Mercado Livre exige. Mas ele quebra três coisas do
projeto, e todas já foram adaptadas. Vale entender o porquê antes de seguir os
passos, porque duas delas falham em silêncio.

## Por que o projeto precisou mudar

Cada requisição no Vercel pode cair num container diferente, com memória e
disco próprios e efêmeros.

**1. O refresh token.** É de uso único: cada renovação devolve um novo e
invalida o anterior. Com o token em `.ml-token.json`, a primeira instância que
renovasse invalidaria o token de todas as outras. A integração morreria em
horas, com erro `invalid_grant`. Agora ele vive no Redis.

**2. O rate limiting.** Contando na memória local, o limite de 20/min passa a
valer *por container*. Com dez containers ativos, passam 200. Agora a contagem
é compartilhada.

**3. A rota de autorização.** Antes ela respondia 404 em produção. Como o
Mercado Livre não aceita `localhost` na Redirect URI, autorizar só era possível
no domínio de produção — então o 404 tornava a autorização impossível. Agora a
rota é liberada por um segredo (`ML_AUTH_SECRET`) em vez de bloqueada.

O cache de busca continua em memória. Ele não fica errado com várias
instâncias, só menos eficiente: cada container mantém o seu.

---

## Passo 1 — Subir o projeto

```bash
npm i -g vercel
vercel
```

Aceite os padrões. O Vercel detecta Next.js sozinho. Não configure variáveis
ainda.

Anote o domínio gerado, algo como `busca-ofertas-abc123.vercel.app`.

**Antes de continuar, fixe um domínio de produção.** Cada deploy de preview
gera uma URL nova, e a Redirect URI precisa ser estável. Use o domínio de
produção do projeto (Settings → Domains) ou um domínio seu.

## Passo 2 — Provisionar o Redis

O Vercel KV foi descontinuado. Hoje é uma integração do Marketplace:

Dashboard do projeto → **Storage** → **Create Database** → **Upstash for Redis**

Escolha a região mais próxima de onde suas funções rodam. O plano gratuito
sobra: o projeto grava uma chave de token e uma contagem por IP por minuto.

A integração injeta `KV_REST_API_URL` e `KV_REST_API_TOKEN` no projeto
automaticamente. Não precisa copiar nada.

Pela CLI, se preferir:

```bash
vercel install upstash
```

## Passo 3 — Configurar a aplicação no Mercado Livre

No painel de developers, em Configuração e scopes, cadastre a Redirect URI:

```
https://SEU-DOMINIO.vercel.app/oauth/callback
```

Clique em **Adicionar URI de redirect** e confirme que ela apareceu na lista.
Precisa ser HTTPS e um host público — `localhost` é recusado nos dois formatos.

Confira também: Authorization Code marcado, **Refresh Token marcado**, PKCE
desmarcado, Mercado Livre marcado em Negócios.

## Passo 4 — Variáveis de ambiente

Em Settings → Environment Variables, no escopo **Production**:

| Variável | Valor |
|---|---|
| `ML_CLIENT_ID` | App ID do painel |
| `ML_CLIENT_SECRET` | Secret Key do painel |
| `ML_REDIRECT_URI` | `https://SEU-DOMINIO.vercel.app/oauth/callback` |
| `ML_AUTH_SECRET` | um valor aleatório — veja abaixo |

Gere o segredo:

```bash
node -e "console.log(require('crypto').randomUUID())"
```

Deixe `ML_REFRESH_TOKEN` vazio. Ele vem do passo seguinte.

Não defina `DEMO_MODE` em produção. Sem ele, o padrão é desligado.

Faça um novo deploy para as variáveis valerem:

```bash
vercel --prod
```

## Passo 5 — Autorizar

Abra no navegador, logado na conta que será dona da integração:

```
https://auth.mercadolivre.com.br/authorization
  ?response_type=code
  &client_id=SEU_APP_ID
  &redirect_uri=https%3A%2F%2FSEU-DOMINIO.vercel.app%2Foauth%2Fcallback
  &state=SEU_ML_AUTH_SECRET
```

Tudo numa linha só, sem quebras. O `redirect_uri` precisa ir codificado e ser
idêntico ao cadastrado. O `state` precisa ser exatamente o `ML_AUTH_SECRET`.

Ao autorizar, você cai em `/oauth/callback`, que troca o código e grava o
refresh token no Redis. A página confirma.

Se aparecer 404, é o `state` divergindo do `ML_AUTH_SECRET`, ou a variável não
ter sido aplicada — refaça o deploy.

Se aparecer `invalid_grant`, o código expirou (dura minutos) ou já foi usado.
Repita a URL de autorização.

## Passo 6 — Remover o segredo

Terminada a autorização, apague `ML_AUTH_SECRET` das variáveis e faça deploy de
novo. Sem ela a rota `/oauth/callback` volta a responder 404, e some a
possibilidade de alguém injetar uma credencial própria na aplicação.

Guarde o valor num gerenciador de senhas: você vai precisar dele se algum dia
tiver que reautorizar.

## Passo 7 — Conferir

```bash
curl https://SEU-DOMINIO.vercel.app/api/stores
```

O Mercado Livre deve aparecer com `"available": true`. Se vier `false` com
`missingCredentials`, os nomes listados dizem exatamente o que falta.

Depois teste uma busca real pela interface.

---

## O que monitorar

**`invalid_grant` nos logs** significa que a cadeia do refresh token quebrou.
Causas: o Redis foi apagado, a autorização foi revogada no painel, ou passaram
6 meses (o refresh token expira). A solução é sempre refazer os passos 4 a 6.

**Erro de gravação no Redis.** O código registra uma linha explícita quando
não consegue gravar o token rotacionado. Essa mensagem é o aviso de que a
integração vai parar no próximo container — trate como incidente, não como
ruído.

## Limitações que continuam de pé

- O cache de busca é por instância. Funciona, só rende menos.
- A rotação do refresh token não tem lock. Se dois containers renovarem no
  mesmo instante, um dos dois perde e recebe `invalid_grant` na chamada
  seguinte, se recuperando na próxima renovação. Com o access token durando
  horas, a janela é estreita — mas existe. Resolver de verdade exige lock
  distribuído no Redis.
- Shopee e Amazon continuam sem credenciais. O deploy sobe com elas
  desabilitadas e a interface avisa.
