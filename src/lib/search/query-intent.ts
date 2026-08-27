import type { SortKey } from "@/lib/types";

/**
 * Traduz linguagem natural em criterios objetivos.
 *
 * "barato" nao e um filtro. Aqui ele vira `sort: price_asc`.
 * "ate 150 reais" nao e uma palavra-chave de catalogo. Aqui vira
 * `maxPrice: 150` e sai do texto enviado a loja, porque termos numericos
 * soltos costumam degradar a relevancia da busca na origem.
 *
 * Nada disso sobrescreve o que o usuario escolheu na interface: a intencao
 * inferida so entra onde o campo ficou vazio.
 */

export type QueryIntent = {
  /** Consulta limpa, pronta para ir a API da loja. */
  cleanedQuery: string;
  maxPrice?: number;
  minPrice?: number;
  sort?: SortKey;
  /** Frases curtas explicando ao usuario o que foi deduzido. */
  explanations: string[];
};

const CHEAP_WORDS = /\b(barat[oa]s?|barat[íi]ssim[oa]s?|em conta|mais barat[oa]s?|menor pre[çc]o|pre[çc]o baixo|econ[ôo]mic[oa]s?)\b/gi;
const DEAL_WORDS = /\b(promo[çc][ãa]o|promo[çc][õo]es|oferta?s?|desconto?s?|liquida[çc][ãa]o|black friday)\b/gi;

/** "até 150 reais", "até R$ 99,90", "abaixo de 200", "menos de 80" */
const MAX_PRICE = /\b(?:at[ée]|abaixo de|menos de|no m[áa]ximo|m[áa]ximo de)\s*(?:r\$\s*)?(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(?:reais|conto?s?|pila)?\b/i;

/** "a partir de 100", "acima de 50" */
const MIN_PRICE = /\b(?:a partir de|acima de|no m[íi]nimo|m[íi]nimo de)\s*(?:r\$\s*)?(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(?:reais|conto?s?|pila)?\b/i;

/** Converte "1.299,90" e "99.90" para numero. */
export function parseBrlNumber(text: string): number | null {
  const cleaned = text.includes(",")
    ? text.replace(/\./g, "").replace(",", ".")
    : text;
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function interpretQuery(rawQuery: string): QueryIntent {
  let text = ` ${rawQuery} `;
  const explanations: string[] = [];
  const intent: QueryIntent = { cleanedQuery: rawQuery, explanations };

  const maxMatch = text.match(MAX_PRICE);
  if (maxMatch) {
    const value = parseBrlNumber(maxMatch[1]);
    if (value !== null) {
      intent.maxPrice = value;
      explanations.push(`preço máximo de R$ ${formatBrl(value)}`);
      text = text.replace(MAX_PRICE, " ");
    }
  }

  const minMatch = text.match(MIN_PRICE);
  if (minMatch) {
    const value = parseBrlNumber(minMatch[1]);
    if (value !== null) {
      intent.minPrice = value;
      explanations.push(`preço mínimo de R$ ${formatBrl(value)}`);
      text = text.replace(MIN_PRICE, " ");
    }
  }

  const hasCheap = CHEAP_WORDS.test(text);
  CHEAP_WORDS.lastIndex = 0;
  const hasDeal = DEAL_WORDS.test(text);
  DEAL_WORDS.lastIndex = 0;

  // "barato" fala de preco e vence "promoção", que fala de desconto.
  if (hasCheap) {
    intent.sort = "price_asc";
    explanations.push("ordenação por menor preço");
    text = text.replace(CHEAP_WORDS, " ");
  } else if (hasDeal) {
    intent.sort = "discount_desc";
    explanations.push("ordenação por maior desconto");
    text = text.replace(DEAL_WORDS, " ");
  }

  const cleaned = text.replace(/\s+/g, " ").trim();
  // Se a limpeza esvaziou tudo ("promoção"), preserva o texto original.
  intent.cleanedQuery = cleaned.length >= 2 ? cleaned : rawQuery.trim();

  return intent;
}

function formatBrl(value: number): string {
  return value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
