import type { AdapterSearchResult, NormalizedFilters } from "../adapter";
import { discountFrom } from "../adapter";
import { env } from "@/lib/env";
import type { Product } from "@/lib/types";

/**
 * Conjunto de demonstracao.
 *
 * Existe por um motivo unico: as tres lojas do escopo exigem credenciais
 * (Mercado Livre exige token OAuth, Shopee exige conta de afiliado, Amazon
 * exige Creators API com vendas qualificadas). Sem o modo demo nao haveria
 * como exercitar filtros, ordenacao, estados de carregamento e responsividade
 * antes de as credenciais existirem.
 *
 * Regras que tornam esse conjunto honesto:
 *  - so liga com DEMO_MODE=true, que vem desligado por padrao;
 *  - a resposta carrega `mode: "demo"` e a interface mostra um aviso fixo;
 *  - nenhum item tem imagem: nao ha foto de produto falsa;
 *  - o link de cada item aponta para a busca real daquela loja, nunca para
 *    uma pagina de produto que nao existe.
 */

type DemoItem = {
  slug: string;
  title: string;
  tags: string[];
  price: number;
  originalPrice?: number;
  rating?: number;
  reviewCount?: number;
  freeShipping?: boolean;
};

const CATALOG: DemoItem[] = [
  { slug: "vestido-midi", title: "Vestido midi de viscose manga curta", tags: ["vestido", "feminino", "roupa", "moda"], price: 79.9, originalPrice: 129.9, rating: 4.4, reviewCount: 312, freeShipping: true },
  { slug: "vestido-longo", title: "Vestido longo estampado alça fina", tags: ["vestido", "feminino", "roupa", "moda"], price: 118.5, originalPrice: 159.9, rating: 4.1, reviewCount: 87 },
  { slug: "blusa-cropped", title: "Blusa cropped canelada básica", tags: ["blusa", "feminino", "roupa", "moda"], price: 34.9, rating: 4.6, reviewCount: 1204 },
  { slug: "calca-wide", title: "Calça pantalona alfaiataria cintura alta", tags: ["calca", "feminino", "roupa", "moda"], price: 149.0, originalPrice: 219.0, freeShipping: true },
  { slug: "conjunto-tricot", title: "Conjunto tricot blusa e short", tags: ["conjunto", "feminino", "roupa", "moda"], price: 96.4, rating: 3.9, reviewCount: 45 },
  { slug: "tenis-corrida", title: "Tênis feminino de corrida amortecimento leve", tags: ["tenis", "feminino", "calcado", "esporte"], price: 189.9, originalPrice: 299.9, rating: 4.7, reviewCount: 2410, freeShipping: true },
  { slug: "tenis-casual", title: "Tênis casual feminino em lona", tags: ["tenis", "feminino", "calcado"], price: 89.9, originalPrice: 119.9, rating: 4.2, reviewCount: 530 },
  { slug: "sandalia-plataforma", title: "Sandália plataforma salto bloco", tags: ["sandalia", "feminino", "calcado"], price: 129.9, rating: 4.0, reviewCount: 168 },
  { slug: "bolsa-tiracolo", title: "Bolsa tiracolo média couro sintético", tags: ["bolsa", "feminino", "acessorio"], price: 139.9, originalPrice: 189.9, rating: 4.5, reviewCount: 640 },
  { slug: "bolsa-tote", title: "Bolsa tote grande para notebook", tags: ["bolsa", "feminino", "acessorio", "notebook"], price: 99.0, freeShipping: true },
  { slug: "mochila-escolar", title: "Mochila escolar reforçada com bolso térmico", tags: ["mochila", "escolar", "acessorio"], price: 119.9, originalPrice: 179.9, rating: 4.3, reviewCount: 890 },
  { slug: "mochila-notebook", title: "Mochila para notebook 15,6 polegadas antifurto", tags: ["mochila", "notebook", "acessorio"], price: 159.9, rating: 4.6, reviewCount: 1533, freeShipping: true },
  { slug: "celular-samsung-a", title: "Smartphone Samsung Galaxy 128 GB 6 GB RAM", tags: ["celular", "samsung", "smartphone", "eletronico"], price: 1099.0, originalPrice: 1499.0, rating: 4.4, reviewCount: 3120, freeShipping: true },
  { slug: "celular-samsung-m", title: "Smartphone Samsung Galaxy 256 GB bateria 6000 mAh", tags: ["celular", "samsung", "smartphone", "eletronico"], price: 1489.0, rating: 4.5, reviewCount: 980 },
  { slug: "celular-motorola", title: "Smartphone Motorola 128 GB tela 6,7 polegadas", tags: ["celular", "motorola", "smartphone", "eletronico"], price: 899.0, originalPrice: 1199.0, rating: 4.1, reviewCount: 410 },
  { slug: "notebook-16gb", title: "Notebook 16 GB RAM SSD 512 GB tela 15,6", tags: ["notebook", "computador", "eletronico", "ram"], price: 3299.0, originalPrice: 3999.0, rating: 4.5, reviewCount: 220, freeShipping: true },
  { slug: "notebook-8gb", title: "Notebook 8 GB RAM SSD 256 GB tela 14", tags: ["notebook", "computador", "eletronico", "ram"], price: 2199.0, rating: 4.0, reviewCount: 165 },
  { slug: "fone-bluetooth", title: "Fone de ouvido Bluetooth com cancelamento de ruído", tags: ["fone", "bluetooth", "eletronico", "audio"], price: 249.9, originalPrice: 399.9, rating: 4.3, reviewCount: 5210, freeShipping: true },
  { slug: "caixa-som", title: "Caixa de som portátil à prova d'água", tags: ["som", "bluetooth", "eletronico", "audio"], price: 179.0, rating: 4.2, reviewCount: 760 },
  { slug: "smartwatch", title: "Smartwatch com monitor de frequência cardíaca", tags: ["relogio", "smartwatch", "eletronico"], price: 199.9, originalPrice: 349.9, rating: 3.8, reviewCount: 1890 },
  { slug: "cafeteira", title: "Cafeteira elétrica 30 xícaras corta-pingos", tags: ["cafeteira", "cozinha", "casa"], price: 139.0, rating: 4.4, reviewCount: 2050 },
  { slug: "airfryer", title: "Fritadeira sem óleo 4 litros painel digital", tags: ["airfryer", "fritadeira", "cozinha", "casa"], price: 329.0, originalPrice: 499.0, rating: 4.6, reviewCount: 7300, freeShipping: true },
  { slug: "jogo-panelas", title: "Jogo de panelas antiaderente 5 peças", tags: ["panela", "cozinha", "casa"], price: 219.9, rating: 4.1, reviewCount: 340 },
  { slug: "kit-organizadores", title: "Kit 6 caixas organizadoras dobráveis", tags: ["organizador", "casa"], price: 59.9, originalPrice: 89.9, freeShipping: true },
];

const SEARCH_URLS: Record<string, (q: string) => string> = {
  mercadolivre: (q) => `https://lista.mercadolivre.com.br/${encodeURIComponent(q)}`,
  shopee: (q) => `https://shopee.com.br/search?keyword=${encodeURIComponent(q)}`,
  "amazon-br": (q) => `https://www.amazon.com.br/s?k=${encodeURIComponent(q)}`,
};

export function isDemoEnabled(): boolean {
  return env.demoMode;
}

function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/** Pontuacao ingenua por sobreposicao de termos. Serve so ao modo demo. */
function score(item: DemoItem, terms: string[]): number {
  if (terms.length === 0) return 1;
  const haystack = normalizeText(`${item.title} ${item.tags.join(" ")}`);
  let hits = 0;
  for (const term of terms) {
    if (term.length < 3) continue;
    if (haystack.includes(term)) hits += 1;
  }
  return hits;
}

export function demoSearch(
  storeId: string,
  storeName: string,
  query: string,
  filters: NormalizedFilters,
): AdapterSearchResult {
  const terms = normalizeText(query)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

  const buildUrl = SEARCH_URLS[storeId] ?? ((q: string) => `https://www.google.com/search?q=${encodeURIComponent(q)}`);

  const products: Product[] = CATALOG.map((item) => ({ item, s: score(item, terms) }))
    .filter(({ s }) => s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, Math.max(filters.limit, 1))
    .map(({ item }) => {
      const product: Product = {
        id: `${storeId}:demo-${item.slug}`,
        source: storeId,
        title: item.title,
        // Aponta para a busca real na loja: link valido, nunca uma pagina inventada.
        url: buildUrl(query || item.title),
        currentPrice: item.price,
        currency: "BRL",
      };
      if (item.originalPrice !== undefined) product.originalPrice = item.originalPrice;
      const discount = discountFrom(item.price, item.originalPrice);
      if (discount !== undefined) product.discountPercentage = discount;
      if (item.rating !== undefined) product.rating = item.rating;
      if (item.reviewCount !== undefined) product.reviewCount = item.reviewCount;
      if (item.freeShipping) product.shippingText = "Frete grátis";
      return product;
    });

  return {
    products,
    demo: true,
    notices: [
      `Estes resultados são um conjunto de demonstração, não o catálogo real da ${storeName}. Cada link abre a busca correspondente na loja.`,
    ],
  };
}
