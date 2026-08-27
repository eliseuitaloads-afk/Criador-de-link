import type { Product, SortKey } from "@/lib/types";
import type { NormalizedFilters } from "@/lib/adapters/adapter";

/**
 * Filtro e ordenacao aplicados depois que o adaptador normalizou os produtos.
 *
 * Cada loja aceita um subconjunto diferente de parametros. Repetir o filtro
 * aqui garante que o resultado exibido respeite o que o usuario pediu, mesmo
 * quando a origem ignorou parte da requisicao.
 *
 * Produtos sem preco nunca sao descartados por um filtro de preco: eles apenas
 * caem para o fim da ordenacao por preco. Descartar seria decidir por um dado
 * que a loja nao publicou.
 */

export function applyFilters(products: Product[], filters: NormalizedFilters): Product[] {
  return products.filter((p) => {
    if (filters.minPrice !== null && p.currentPrice !== undefined && p.currentPrice < filters.minPrice) {
      return false;
    }
    if (filters.maxPrice !== null && p.currentPrice !== undefined && p.currentPrice > filters.maxPrice) {
      return false;
    }
    if (filters.minDiscount !== null) {
      // Sem desconto informado, o produto nao pode comprovar que atende ao
      // criterio, entao sai do resultado.
      if (p.discountPercentage === undefined) return false;
      if (p.discountPercentage < filters.minDiscount) return false;
    }
    return true;
  });
}

/** Compara colocando valores ausentes sempre no fim, em ordem decrescente. */
function byDescending(a: number | undefined, b: number | undefined): number {
  if (a === undefined && b === undefined) return 0;
  if (a === undefined) return 1;
  if (b === undefined) return -1;
  return b - a;
}

export function applySort(products: Product[], sort: SortKey): Product[] {
  const list = [...products];

  switch (sort) {
    case "price_asc":
      return list.sort((a, b) => {
        if (a.currentPrice === undefined && b.currentPrice === undefined) return 0;
        if (a.currentPrice === undefined) return 1;
        if (b.currentPrice === undefined) return -1;
        return a.currentPrice - b.currentPrice;
      });
    case "discount_desc":
      return list.sort((a, b) => byDescending(a.discountPercentage, b.discountPercentage));
    case "rating_desc":
      return list.sort((a, b) => {
        const cmp = byDescending(a.rating, b.rating);
        if (cmp !== 0) return cmp;
        return byDescending(a.reviewCount, b.reviewCount);
      });
    case "relevance":
    default:
      // A ordem da origem ja e a relevancia dela. Nao reordenamos.
      return list;
  }
}

/** Remove duplicatas por id, preservando a primeira ocorrencia. */
export function dedupe(products: Product[]): Product[] {
  const seen = new Set<string>();
  return products.filter((p) => {
    if (seen.has(p.id)) return false;
    seen.add(p.id);
    return true;
  });
}
