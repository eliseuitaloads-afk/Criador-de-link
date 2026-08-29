import { describe, expect, it } from "vitest";
import { buildOfferCopy, cleanTitle } from "@/lib/offer-copy";
import type { Product } from "@/lib/types";

const base: Product = {
  id: "shopee:1",
  source: "shopee",
  title: "Organizador de Mesa 6 Divisórias",
  url: "https://s.shopee.com.br/afiliado123",
  currentPrice: 42.99,
  currency: "BRL",
};

describe("cleanTitle", () => {
  it("remove palavras repetidas de SEO mantendo medida e marca", () => {
    const r = cleanTitle("Tênis Feminino Esporte Academia Tênis Feminino Esporte Conforto");
    expect(r).toBe("Tênis Feminino Esporte Academia Conforto");
  });

  it("preserva números e medidas curtas", () => {
    expect(cleanTitle("Escrivaninha 110cm com Pés de Aço")).toBe("Escrivaninha 110cm com Pés de Aço");
  });

  it("corta títulos muito longos num limite razoável", () => {
    const longo = "Palavra ".repeat(40).trim();
    expect(cleanTitle(longo).length).toBeLessThanOrEqual(90);
  });
});

describe("buildOfferCopy", () => {
  it("usa o preço confirmado, não o da busca", () => {
    const copy = buildOfferCopy({ product: base, confirmedPrice: 52.9 });
    expect(copy).toContain("✅ Por *R$ 52,90*");
    expect(copy).not.toContain("42,99");
  });

  it("coloca o nome entre colchetes literais e em negrito", () => {
    const copy = buildOfferCopy({ product: base, confirmedPrice: 42.99 });
    expect(copy).toContain("*[Organizador de Mesa 6 Divisórias]*");
  });

  it("inclui a variação quando informada", () => {
    const copy = buildOfferCopy({ product: base, confirmedPrice: 42.99, variant: "Branco" });
    expect(copy).toContain("*[Organizador de Mesa 6 Divisórias — Branco]*");
  });

  it("mostra 'De' apenas quando há preço anterior maior", () => {
    const comAnterior = buildOfferCopy({
      product: { ...base, originalPrice: 69.9 },
      confirmedPrice: 42.99,
    });
    expect(comAnterior).toContain("❌ De ~R$ 69,90~");

    const semAnterior = buildOfferCopy({ product: base, confirmedPrice: 42.99 });
    expect(semAnterior).not.toContain("De ~");
  });

  it("não mostra 'De' se o preço anterior não for maior que o atual", () => {
    const copy = buildOfferCopy({
      product: { ...base, originalPrice: 40 },
      confirmedPrice: 42.99,
    });
    expect(copy).not.toContain("De ~");
  });

  it("inclui o selo de estrelas com nota alta e avaliações suficientes", () => {
    const copy = buildOfferCopy({
      product: { ...base, rating: 4.8, reviewCount: 312 },
      confirmedPrice: 42.99,
    });
    expect(copy).toContain("⭐⭐⭐⭐⭐ *4,8/5 — Bem avaliado (312 avaliações)*");
  });

  it("omite o selo quando faltam avaliações suficientes", () => {
    const copy = buildOfferCopy({
      product: { ...base, rating: 5, reviewCount: 3 },
      confirmedPrice: 42.99,
    });
    expect(copy).not.toContain("Bem avaliado");
  });

  it("omite o selo quando a nota é baixa", () => {
    const copy = buildOfferCopy({
      product: { ...base, rating: 3.9, reviewCount: 500 },
      confirmedPrice: 42.99,
    });
    expect(copy).not.toContain("Bem avaliado");
  });

  it("gera um benefício sustentável pela categoria", () => {
    const copy = buildOfferCopy({ product: base, confirmedPrice: 42.99 });
    expect(copy).toContain("Pra deixar tudo no lugar e ganhar espaço.");
  });

  it("omite o benefício quando a categoria é desconhecida", () => {
    const copy = buildOfferCopy({
      product: { ...base, title: "Item genérico sem categoria conhecida" },
      confirmedPrice: 42.99,
    });
    // Sem benefício reconhecido, a segunda linha já é o preço.
    expect(copy).not.toMatch(/\n\nPra /);
  });

  it("preserva o link de afiliado exatamente como recebido", () => {
    const copy = buildOfferCopy({ product: base, confirmedPrice: 42.99 });
    expect(copy).toContain("➡️ https://s.shopee.com.br/afiliado123");
  });

  it("nunca inventa preço anterior a partir do desconto", () => {
    // Produto com desconto mas sem originalPrice publicado (caso Shopee).
    const copy = buildOfferCopy({
      product: { ...base, discountPercentage: 30 },
      confirmedPrice: 42.99,
    });
    expect(copy).not.toContain("De ~");
  });

  it("segue a ordem fixa: nome, benefício, preço, estrelas, link", () => {
    const copy = buildOfferCopy({
      product: { ...base, originalPrice: 69.9, rating: 4.7, reviewCount: 100 },
      confirmedPrice: 42.99,
    });
    const iNome = copy.indexOf("*[");
    const iBenef = copy.indexOf("Pra deixar");
    const iDe = copy.indexOf("❌ De");
    const iPor = copy.indexOf("✅ Por");
    const iEstrelas = copy.indexOf("⭐");
    const iLink = copy.indexOf("➡️");
    expect(iNome).toBeLessThan(iBenef);
    expect(iBenef).toBeLessThan(iDe);
    expect(iDe).toBeLessThan(iPor);
    expect(iPor).toBeLessThan(iEstrelas);
    expect(iEstrelas).toBeLessThan(iLink);
  });
});
