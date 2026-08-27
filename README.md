# Busca Ofertas

> Para publicar no Vercel, veja **[DEPLOY-VERCEL.md](DEPLOY-VERCEL.md)**.

Cole o endereço de uma loja, escreva o que procura e compare os resultados encontrados.

Next.js 16 · React 19 · TypeScript · Tailwind CSS 4 · Vitest

---

## 1. O que está pronto e o que não está

Esta é a parte mais importante do documento. Leia antes de qualquer outra coisa.

**Nenhuma das três integrações foi validada contra a API real da loja.** Os
conectores foram escritos contra a documentação atual de cada plataforma e
testados contra respostas simuladas, mas nunca chegaram a conversar com o
servidor de produção do Mercado Livre, da Shopee ou da Amazon. As três exigem
credenciais que não existiam no ambiente onde o projeto foi construído.

| Loja | Método de acesso | Estado |
|---|---|---|
| Mercado Livre | API oficial de Items & Searches, OAuth `authorization_code` + `refresh_token` | Implementado. **Aguardando validação com credencial real.** |
| Shopee | Open API do Programa de Afiliados (GraphQL, assinatura HMAC-SHA256) | Implementado. **Aguardando conta de afiliado aprovada.** |
| Amazon Brasil | Creators API (`POST /catalog/v1/searchItems`) | Implementado. **Aguardando credencial e elegibilidade.** |

### Sobre a Amazon

A **Product Advertising API 5.0 foi descontinuada em 15 de maio de 2026.** O
conector aqui usa a sucessora, a **Creators API**, que mudou:

- autenticação de AWS Signature v4 para OAuth2 `client_credentials`;
- host de `webservices.amazon.com.br` para `creatorsapi.amazon`;
- campos de `PascalCase` para `lowerCamelCase`;
- elegibilidade de 3 para **10 vendas qualificadas nos últimos 30 dias**.

Se a sua conta não atingir o piso de vendas, a Amazon responde HTTP 403 mesmo
com credenciais corretas. Isso é estado da conta, não defeito do código.

### Sobre o Mercado Livre

Duas coisas que a documentação deixa explícitas e que mudam o setup:

1. **`client_credentials` não existe.** Os únicos `grant_type` aceitos são
   `authorization_code` e `refresh_token`. O painel da aplicação exibe uma
   caixa "Client Credentials", mas ela não substitui a autorização da conta:
   não há token puramente de aplicação. Alguém precisa autorizar uma vez no
   navegador.
2. **O refresh token é de uso único** e expira em 6 meses. Cada renovação
   devolve um novo e invalida o anterior. Por isso a rotação é gravada em
   `.ml-token.json` — guardar só na variável de ambiente quebraria a
   integração no primeiro restart depois de uma renovação.

#### Como autorizar

Crie a aplicação em developers.mercadolivre.com.br → "Suas aplicações". No
formulário:

| Campo | Valor |
|---|---|
| URIs de redirect | `http://localhost:3000/oauth/callback` |
| Authorization Code | marcado |
| Refresh Token | marcado |
| Client Credentials | indiferente — não é usado |
| PKCE necessário | desmarcado |
| Negócios | Mercado Livre |

A Redirect URI precisa ser idêntica à usada depois e não pode conter
informação variável. Permissões de escrita, publicação, vendas ou métricas não
são necessárias: a busca de itens só lê.

Depois, dois caminhos equivalentes:

**A — script interativo**

```bash
npm run ml:auth
```

Ele monta a URL de autorização, você cola o `code` que aparece na barra de
endereços e ele grava o refresh token.

**B — rota de callback**

Preencha `ML_CLIENT_ID`, `ML_CLIENT_SECRET` e `ML_REDIRECT_URI` no
`.env.local`, suba `npm run dev` e abra:

```text
https://auth.mercadolivre.com.br/authorization?response_type=code&client_id=SEU_APP_ID&redirect_uri=http%3A%2F%2Flocalhost%3A3000%2Foauth%2Fcallback&state=algo-aleatorio
```

Ao autorizar, o Mercado Livre redireciona para `/oauth/callback`, que troca o
código e grava o token. **Essa rota responde 404 em produção** — um endpoint
que aceita código de autorização e grava credencial não deve existir num
servidor público. Em produção, autorize localmente e leve o token para o
gerenciador de segredos do ambiente.

Para conferir por fora antes de usar o app:

```bash
curl -H 'Authorization: Bearer SEU_ACCESS_TOKEN' \
  'https://api.mercadolibre.com/sites/MLB/search?q=notebook&limit=10'
```

### Sobre a Shopee

A Shopee não publica API de busca aberta. O único caminho autorizado para
consultar o catálogo por palavra-chave é a Open API de afiliados. A API informa
o percentual de desconto mas **não** o preço anterior, então o valor riscado
nunca aparece nos cards da Shopee — reconstruir esse número a partir da taxa de
desconto produziria um valor que diverge do exibido na loja, e o projeto não
inventa dados.

---

## 2. Rodando localmente

```bash
npm install
cp .env.example .env.local
npm run dev            # http://localhost:3000
```

Sem credenciais, a busca responde `503 MISSING_CREDENTIALS` e a interface diz
que a integração está aguardando configuração. Para percorrer o fluxo completo
sem credencial nenhuma:

```bash
echo "DEMO_MODE=true" >> .env.local
npm run dev
```

### Modo demonstração

`DEMO_MODE` existe só para exercitar filtros, ordenação, estados de tela e
responsividade antes de as credenciais existirem. Vem desligado por padrão. O
que ele faz para não se passar por dado real:

- a resposta carrega `mode: "demo"`;
- a interface mostra uma faixa vermelha e um selo `demo` em cada card;
- nenhum item tem foto de produto;
- o link de cada card abre a **busca real** naquela loja, nunca uma página de
  produto que não existe.

### Scripts

```bash
npm run dev        # servidor de desenvolvimento
npm run build      # build de produção
npm start          # servidor de produção
npm test           # 91 testes (Vitest)
npm run typecheck  # tsc --noEmit
npm run lint       # ESLint 9 flat config
```

---

## 3. Variáveis de ambiente

Nenhuma usa o prefixo `NEXT_PUBLIC_`, portanto nenhuma chega ao navegador.

| Variável | Obrigatória para | Onde obter |
|---|---|---|
| `DEMO_MODE` | — | `true` ou `false` (padrão `false`) |
| `ML_CLIENT_ID` | Mercado Livre | developers.mercadolivre.com.br → Suas aplicações |
| `ML_CLIENT_SECRET` | Mercado Livre | idem |
| `ML_REDIRECT_URI` | Mercado Livre | idêntica à cadastrada no painel |
| `ML_REFRESH_TOKEN` | Mercado Livre | `npm run ml:auth` (semente inicial) |
| `ML_TOKEN_FILE` | opcional | caminho do token rotacionado, padrão `.ml-token.json` |
| `ML_CODE_VERIFIER` | opcional | só se a aplicação tiver PKCE habilitado |
| `SHOPEE_APP_ID` | Shopee | affiliate.shopee.com.br → Open API |
| `SHOPEE_SECRET` | Shopee | idem |
| `AMAZON_CREDENTIAL_ID` | Amazon | Associates Central → Tools → Creators API |
| `AMAZON_CREDENTIAL_SECRET` | Amazon | idem (mostrado uma única vez) |
| `AMAZON_PARTNER_TAG` | Amazon | seu store/tracking id, ex. `meusite-20` |

---

## 4. Estrutura

```
src/
  app/
    page.tsx                    página principal
    layout.tsx
    globals.css                 tokens de design
    api/search/route.ts         POST /api/search
    api/stores/route.ts         GET  /api/stores[?url=]
    oauth/callback/route.ts     autorização do ML (somente em dev)
  lib/
    types.ts                    Product, SearchFilters, respostas
    errors.ts                   SearchError → resposta HTTP estruturada
    env.ts                      leitura centralizada de segredos
    http.ts                     fetch com timeout e erros traduzidos
    cache.ts  rate-limit.ts
    security/url.ts             validação anti-SSRF
    adapters/
      adapter.ts                StoreAdapter + BaseStoreAdapter
      registry.ts               registro central (= allowlist de domínios)
      mercadolivre.ts
      ml-token-store.ts         refresh token rotacionado, persistido
      shopee.ts
      amazon.ts
      demo/demo-source.ts
    search/
      query-intent.ts           "barato" / "até 150 reais" → critérios
      rank.ts                   filtro e ordenação
      pipeline.ts               orquestração
  components/
    SearchApp.tsx  ProductCard.tsx  States.tsx
  hooks/useRecentSearches.ts
tests/
  url-security.test.ts  search-logic.test.ts  api-search.test.ts
```

### Adicionando uma loja

```ts
// src/lib/adapters/magalu.ts
export class MagaluAdapter extends BaseStoreAdapter {
  readonly id = "magalu";
  readonly name = "Magazine Luiza";
  readonly domains = ["magazineluiza.com.br"] as const;
  readonly apiOrigins = ["https://api.exemplo.com.br"] as const;
  readonly accessMethod = "official_api" as const;

  status() { /* ... */ }
  async search(query, filters, signal) { /* ... */ }
  normalizeProduct(raw) { /* ... */ }
}
```

Depois, uma linha em `registry.ts`. Nada mais na aplicação precisa mudar:
o `canHandle`, a validação de URL, o filtro, a ordenação, o cache, o rate limit
e toda a interface já funcionam para a loja nova.

---

## 5. Segurança

**A URL digitada nunca vira uma requisição.** Ela só identifica a loja. Cada
adaptador declara em `apiOrigins` os endereços que pode chamar, e todos são
constantes do código. Isso elimina a classe inteira de SSRF por "buscar o que o
usuário mandou". Um teste verifica que, numa busca no Mercado Livre, todas as
chamadas de rede foram para `api.mercadolibre.com` e nenhuma para o domínio
digitado.

Camada adicional de validação, em `security/url.ts`:

- só `http:` e `https:`;
- sem usuário/senha embutidos, sem porta fora de 80/443;
- bloqueio de `localhost`, `127.0.0.0/8`, `10/8`, `172.16/12`, `192.168/16`,
  `169.254/16` (metadados de nuvem), `100.64/10` (CGNAT), multicast e `0.0.0.0`;
- bloqueio de IPv6 literal e de IP em forma decimal, hexadecimal ou octal
  (`2130706433`, `0x7f000001`, `0177.1`);
- bloqueio de `.local`, `.internal`, `.test`, `.invalid` e host sem ponto;
- rejeição de caracteres de controle, incluindo CRLF.

Também: validação de todos os parâmetros com Zod, sanitização do texto livre,
teto de 48 resultados, timeout de 8s por chamada externa e 12s por requisição,
rate limit de 20 requisições por minuto por IP, cache de 90s, `redirect: "error"`
no fetch e headers `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`.

Erros externos nunca vazam: o corpo da resposta da loja vai para o log do
servidor e o usuário recebe uma mensagem escrita para ele.

---

## 6. Regra de integridade dos dados

Campo que a loja não publicou fica ausente. Em nenhum ponto o sistema estima,
deriva ou completa:

- desconto só existe quando a loja informa preço atual **e** preço anterior;
- a Shopee não tem preço anterior porque a API não fornece;
- o Mercado Livre não tem nota de avaliação porque a busca não devolve;
- produto sem preço não é descartado por filtro de preço — ele vai para o fim
  da ordenação, porque descartar seria decidir com base num dado inexistente;
- produto sem desconto informado sai do resultado quando há desconto mínimo,
  já que não pode comprovar que atende ao critério.

Cada uma dessas escolhas aparece como aviso abaixo dos resultados.

---

## 7. Testes executados

`npm test` → **100 testes, todos passando.**

- `url-security.test.ts` (28): localhost, IPs privados, metadados de nuvem, IP
  em decimal/hex/octal, IPv6, `file://`, `gopher://`, credenciais embutidas,
  porta não padrão, CRLF, entrada vazia, URL malformada.
- `search-logic.test.ts` (37): interpretação de "barato", "promoção",
  "até N reais", "menos de N", "a partir de N"; filtros de preço e desconto;
  as quatro ordenações com valores ausentes no fim; deduplicação;
  `normalizeProduct` das três lojas com item completo, item parcial, item sem
  imagem, item sem avaliação e item inválido.
- `serverless.test.ts` (5): gravação do refresh token no Redis em vez de
  disco, leitura do token rotacionado por outra instância, rate limit contado
  entre containers distintos, e degradação sem derrubar a busca quando o Redis
  falha.
- `api-search.test.ts` (30): URL inválida, localhost, IP privado, metadados,
  loja não suportada com domínio no erro, consulta curta, filtro fora da faixa,
  JSON malformado, preço mínimo acima do máximo, ausência de credenciais,
  fluxo completo nas três lojas, preço máximo por filtro e por texto livre,
  ordenação por preço e por desconto, limite de resultados, busca sem
  resultados, loja fora do ar, HTTP 500, HTTP 401, resposta não-JSON, timeout,
  integração simulada ponta a ponta do Mercado Livre, rate limiting,
  uso de `grant_type=refresh_token` (e não `client_credentials`), persistência
  do refresh token rotacionado, reaproveitamento do access token dentro da
  validade e exigência de `ML_REFRESH_TOKEN`.

Também executados: `npm run build` (compila), `npm run typecheck` (limpo),
`npm run lint` (sem erros).

Verificação manual sobre HTTP real, com `next start` e `curl`: página renderizada
no servidor em `pt-BR`, `GET /api/stores`, identificação de loja não suportada,
busca com preço máximo e menor preço, preço máximo extraído do texto livre,
"barato" virando ordenação, HTTP 422 para loja não suportada, HTTP 400 para
localhost e para `169.254.169.254`, busca sem resultados, headers de segurança
presentes e ausência de qualquer segredo ou endpoint privado no bundle enviado
ao navegador.

---

## 8. Limitações conhecidas

1. **As três integrações não foram validadas contra as APIs reais.** É a
   pendência principal. Ver seção 1.
2. Sem cobertura de teste de componente React. A interface foi verificada por
   renderização no servidor e por leitura, não por teste automatizado nem por
   inspeção visual em navegador.
3. Em serverless, o refresh token e o rate limit exigem Redis — ver
   `DEPLOY-VERCEL.md`. Sem ele o projeto cai para disco e memória, o que só
   funciona com uma instância.
4. A rotação do refresh token não usa lock distribuído. Dois containers
   renovando no mesmo instante: um recebe `invalid_grant` e se recupera na
   renovação seguinte.
5. O cache de busca vive na memória do processo. Com mais de uma instância,
   cada uma terá os seus. Trocar por Redis mantendo a mesma interface.
6. O IP do rate limit vem de `x-forwarded-for`, que só é confiável atrás de um
   proxy que reescreve o cabeçalho.
7. Sem paginação: a busca traz uma página de resultados por loja.
8. A operação de busca da Amazon devolve no máximo 10 itens por chamada.
9. `discount_desc` e `rating_desc` são aplicadas depois da resposta, sobre o
   conjunto recebido, porque as APIs não oferecem essas ordenações. O resultado
   é a melhor ordenação possível daquela página, não do catálogo inteiro.
10. A relevância do modo demonstração é sobreposição de palavras-chave, sem
   nenhuma inteligência. Uma busca por "tênis feminino" ordenada por preço pode
   trazer uma blusa que também é feminina.
11. Comparação simultânea entre lojas, alertas de preço, favoritos, histórico de
   preço e links de afiliado não foram implementados. A arquitetura de
   adaptadores não impede nenhum deles.
