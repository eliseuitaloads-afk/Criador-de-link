import { describe, expect, it } from "vitest";
import { interpretQuery, parseBrlNumber } from "@/lib/search/query-intent";
import { applyFilters, applySort, dedupe } from "@/lib/search/rank";
import { emptyFilters, discountFrom, toPrice } from "@/lib/adapters/adapter";
import { MercadoLivreAdapter } from "@/lib/adapters/mercadolivre";
import { ShopeeAdapter } from "@/lib/adapters/shopee";
import { AmazonBrAdapter } from "@/lib/adapters/amazon";
import { detectStore, resolveAdapter, allowedDomains } from "@/lib/adapters/registry";
import type { Product } from "@/lib/types";

describe("interpretQuery — o que 'barato' significa", () => {
  it("converte 'barato' em ordenação por menor preço e limpa o termo", () => {
    const r = interpretQuery("roupas femininas baratas");
    expect(r.sort).toBe("price_asc");
    expect(r.cleanedQuery).toBe("roupas femininas");
  });

  it("converte 'promoção' em ordenação por maior desconto", () => {
    const r = interpretQuery("tênis feminino promoção");
    expect(r.sort).toBe("discount_desc");
    expect(r.cleanedQuery).toBe("tênis feminino");
  });

  it("extrai preço máximo de 'até 150 reais'", () => {
    const r = interpretQuery("bolsa feminina até 150 reais");
    expect(r.maxPrice).toBe(150);
    expect(r.cleanedQuery).toBe("bolsa feminina");
  });

  it("entende valores com centavos e separador de milhar", () => {
    const r = interpretQuery("notebook até R$ 3.499,90");
    expect(r.maxPrice).toBe(3499.9);
  });

  it("entende 'menos de' e 'abaixo de'", () => {
    expect(interpretQuery("fone menos de 80").maxPrice).toBe(80);
    expect(interpretQuery("panela abaixo de 200 reais").maxPrice).toBe(200);
  });

  it("extrai preço mínimo de 'a partir de'", () => {
    const r = interpretQuery("celular a partir de 900 reais");
    expect(r.minPrice).toBe(900);
  });

  it("prioriza preço quando 'barato' e 'promoção' aparecem juntos", () => {
    expect(interpretQuery("vestido barato em promoção").sort).toBe("price_asc");
  });

  it("não esvazia a consulta quando só há o termo de intenção", () => {
    const r = interpretQuery("promoção");
    expect(r.cleanedQuery).toBe("promoção");
  });

  it("deixa a consulta intacta quando não há intenção de preço", () => {
    const r = interpretQuery("notebook com 16 GB de RAM");
    expect(r.cleanedQuery).toBe("notebook com 16 GB de RAM");
    expect(r.sort).toBeUndefined();
    expect(r.maxPrice).toBeUndefined();
  });
});

describe("parseBrlNumber", () => {
  it.each([
    ["150", 150],
    ["99,90", 99.9],
    ["1.299,00", 1299],
    ["49.90", 49.9],
  ])("converte %s", (input, expected) => {
    expect(parseBrlNumber(input)).toBe(expected);
  });
});

const p = (over: Partial<Product>): Product => ({
  id: over.id ?? "x",
  source: "teste",
  title: over.title ?? "Produto",
  url: "https://exemplo.com.br/p",
  ...over,
});

describe("applyFilters", () => {
  const list = [
    p({ id: "a", currentPrice: 50, discountPercentage: 10 }),
    p({ id: "b", currentPrice: 150, discountPercentage: 40 }),
    p({ id: "c", currentPrice: 90 }),
    p({ id: "d" }),
  ];

  it("aplica preço máximo", () => {
    expect(applyFilters(list, emptyFilters({ maxPrice: 100 })).map((i) => i.id)).toEqual([
      "a",
      "c",
      "d",
    ]);
  });

  it("aplica preço mínimo", () => {
    expect(applyFilters(list, emptyFilters({ minPrice: 100 })).map((i) => i.id)).toEqual([
      "b",
      "d",
    ]);
  });

  it("remove produtos sem desconto informado quando há desconto mínimo", () => {
    expect(applyFilters(list, emptyFilters({ minDiscount: 20 })).map((i) => i.id)).toEqual(["b"]);
  });

  it("mantém produto sem preço em vez de descartá-lo por filtro de preço", () => {
    const r = applyFilters([p({ id: "sp" })], emptyFilters({ maxPrice: 10 }));
    expect(r).toHaveLength(1);
  });
});

describe("applySort", () => {
  const list = [
    p({ id: "a", currentPrice: 150, discountPercentage: 10, rating: 3.2 }),
    p({ id: "b", currentPrice: 50, discountPercentage: 40, rating: 4.8 }),
    p({ id: "c" }),
    p({ id: "d", currentPrice: 90, rating: 4.8, reviewCount: 900 }),
  ];

  it("ordena por menor preço com ausentes no fim", () => {
    expect(applySort(list, "price_asc").map((i) => i.id)).toEqual(["b", "d", "a", "c"]);
  });

  it("ordena por maior desconto com ausentes no fim", () => {
    expect(applySort(list, "discount_desc").map((i) => i.id).slice(0, 2)).toEqual(["b", "a"]);
  });

  it("desempata avaliação pelo número de avaliações", () => {
    expect(applySort(list, "rating_desc").map((i) => i.id).slice(0, 2)).toEqual(["d", "b"]);
  });

  it("preserva a ordem da origem em 'relevance'", () => {
    expect(applySort(list, "relevance").map((i) => i.id)).toEqual(["a", "b", "c", "d"]);
  });
});

describe("dedupe", () => {
  it("remove ids repetidos preservando o primeiro", () => {
    const r = dedupe([p({ id: "a", title: "1" }), p({ id: "a", title: "2" }), p({ id: "b" })]);
    expect(r.map((i) => i.title)).toEqual(["1", "Produto"]);
  });
});

describe("helpers de normalização", () => {
  it("descarta preços não numéricos, zero ou negativos", () => {
    expect(toPrice("abc")).toBeUndefined();
    expect(toPrice(0)).toBeUndefined();
    expect(toPrice(-5)).toBeUndefined();
    expect(toPrice("19.9")).toBe(19.9);
  });

  it("não calcula desconto sem os dois preços", () => {
    expect(discountFrom(100, undefined)).toBeUndefined();
    expect(discountFrom(undefined, 200)).toBeUndefined();
    expect(discountFrom(100, 80)).toBeUndefined();
    expect(discountFrom(80, 100)).toBe(20);
  });
});

describe("registro de adaptadores", () => {
  it("resolve cada loja do escopo", () => {
    expect(resolveAdapter("https://www.mercadolivre.com.br/ofertas")?.id).toBe("mercadolivre");
    expect(resolveAdapter("https://shopee.com.br/")?.id).toBe("shopee");
    expect(resolveAdapter("https://www.amazon.com.br/s?k=bolsa")?.id).toBe("amazon-br");
  });

  it("não resolve loja fora da allowlist", () => {
    expect(resolveAdapter("https://www.magazineluiza.com.br")).toBeNull();
  });

  it("reporta loja não suportada com o domínio detectado", async () => {
    const d = await detectStore("https://www.americanas.com.br/busca");
    expect(d.kind).toBe("unsupported");
    if (d.kind === "unsupported") expect(d.domain).toBe("americanas.com.br");
  });

  it("reporta URL inválida antes de procurar adaptador", async () => {
    expect((await detectStore("http://127.0.0.1:3000")).kind).toBe("invalid");
  });

  it("expõe os domínios permitidos sem duplicatas", () => {
    const domains = allowedDomains();
    expect(new Set(domains).size).toBe(domains.length);
    expect(domains).toContain("shopee.com.br");
  });
});

describe("normalizeProduct — Mercado Livre", () => {
  const adapter = new MercadoLivreAdapter();

  it("normaliza um item completo", () => {
    const r = adapter.normalizeProduct({
      id: "MLB123",
      title: "Tênis feminino",
      permalink: "https://produto.mercadolivre.com.br/MLB-123",
      thumbnail: "http://http2.mlstatic.com/foo.jpg",
      price: 199.9,
      original_price: 299.9,
      currency_id: "BRL",
      available_quantity: 4,
      shipping: { free_shipping: true },
    });
    expect(r).toMatchObject({
      id: "mercadolivre:MLB123",
      currentPrice: 199.9,
      originalPrice: 299.9,
      discountPercentage: 33,
      shippingText: "Frete grátis",
      availability: "Disponível",
    });
    expect(r?.imageUrl?.startsWith("https://")).toBe(true);
  });

  it("omite desconto quando não há preço anterior", () => {
    const r = adapter.normalizeProduct({
      id: "MLB9",
      title: "Bolsa",
      permalink: "https://x.com.br/p",
      price: 100,
    });
    expect(r?.discountPercentage).toBeUndefined();
    expect(r?.originalPrice).toBeUndefined();
  });

  it("omite imagem quando a loja não envia miniatura", () => {
    const r = adapter.normalizeProduct({
      id: "MLB8",
      title: "Item",
      permalink: "https://x.com.br/p",
    });
    expect(r?.imageUrl).toBeUndefined();
  });

  it("descarta item sem id, título ou link", () => {
    expect(adapter.normalizeProduct({ title: "Sem id" })).toBeNull();
    expect(adapter.normalizeProduct(null)).toBeNull();
    expect(adapter.normalizeProduct("texto")).toBeNull();
  });
});

describe("normalizeProduct — Shopee", () => {
  const adapter = new ShopeeAdapter();

  it("usa o link de oferta e não deriva preço anterior do desconto", () => {
    const r = adapter.normalizeProduct({
      itemId: 987,
      productName: "Tênis",
      price: "89.90",
      priceDiscountRate: 30,
      imageUrl: "https://cf.shopee.com.br/x.jpg",
      productLink: "https://shopee.com.br/p/1",
      offerLink: "https://s.shopee.com.br/abc",
      ratingStar: 4.7,
    });
    expect(r?.url).toBe("https://s.shopee.com.br/abc");
    expect(r?.currentPrice).toBe(89.9);
    expect(r?.discountPercentage).toBe(30);
    expect(r?.originalPrice).toBeUndefined();
    expect(r?.rating).toBe(4.7);
  });

  it("ignora avaliação fora da escala e desconto inválido", () => {
    const r = adapter.normalizeProduct({
      itemId: 1,
      productName: "X",
      productLink: "https://shopee.com.br/p",
      ratingStar: 0,
      priceDiscountRate: 0,
    });
    expect(r?.rating).toBeUndefined();
    expect(r?.discountPercentage).toBeUndefined();
  });
});

describe("normalizeProduct — Amazon", () => {
  const adapter = new AmazonBrAdapter();

  it("converte centavos e calcula desconto sobre savingBasis", () => {
    const r = adapter.normalizeProduct({
      asin: "B0ABC",
      detailPageUrl: "https://www.amazon.com.br/dp/B0ABC",
      itemInfo: { title: { displayValue: "Fone" } },
      images: { primary: { large: { url: "https://m.media-amazon.com/x.jpg" } } },
      offersV2: {
        listings: [
          { price: { amount: 24990, currency: "BRL" }, savingBasis: { amount: 39990 } },
        ],
      },
      customerReviews: { starRating: { value: 4.3 }, count: 5210 },
    });
    expect(r).toMatchObject({
      id: "amazon-br:B0ABC",
      currentPrice: 249.9,
      originalPrice: 399.9,
      discountPercentage: 38,
      rating: 4.3,
      reviewCount: 5210,
    });
  });

  it("sobrevive a um item sem ofertas e sem avaliação", () => {
    const r = adapter.normalizeProduct({
      asin: "B0XYZ",
      detailPageUrl: "https://www.amazon.com.br/dp/B0XYZ",
      itemInfo: { title: { displayValue: "Livro" } },
    });
    expect(r?.currentPrice).toBeUndefined();
    expect(r?.rating).toBeUndefined();
    expect(r?.reviewCount).toBeUndefined();
  });
});

describe("disponibilidade pública das lojas", () => {
  it("Mercado Livre se declara indisponível com motivo, mesmo com credenciais", async () => {
    const d = await detectStore("https://www.mercadolivre.com.br");
    expect(d.kind).toBe("supported");
    if (d.kind === "supported") {
      expect(d.available).toBe(false);
      expect(d.blockedReason).toContain("403");
    }
  });

  it("Amazon se declara indisponível por elegibilidade", async () => {
    const d = await detectStore("https://www.amazon.com.br");
    expect(d.kind).toBe("supported");
    if (d.kind === "supported") {
      expect(d.available).toBe(false);
      expect(d.blockedReason).toContain("Associado");
    }
  });

  it("Shopee não tem nota de indisponibilidade fixa", () => {
    const shopee = new ShopeeAdapter();
    expect(shopee.unavailabilityNote).toBeNull();
  });
});
