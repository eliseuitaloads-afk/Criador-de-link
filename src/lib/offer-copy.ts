import type { Product } from "@/lib/types";

/**
 * Gerador de copy para WhatsApp no formato BatOfertas.
 *
 * Função pura: recebe um produto e um preço confirmado, devolve o texto.
 * Não busca nada, não chama IA, não adivinha. As duas regras que regem tudo:
 *
 *  1. Só entra na mensagem o que a loja publicou. Campo ausente vira linha
 *     ausente — nunca um valor inventado para preencher o formato.
 *  2. O preço é o único dado que o humano confirma antes de copiar, porque é o
 *     que envelhece entre a busca e a postagem. Por isso ele é um parâmetro
 *     à parte, não lido direto do produto.
 */

const brl = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function money(value: number): string {
  return brl.format(value);
}

/**
 * Benefício por categoria, deduzido do título. Espelha a seção "Benefícios
 * seguros" do BatOfertas: só afirmações sustentadas pelo tipo de produto,
 * nada sensorial ("caimento perfeito") nem absoluto ("dura anos").
 *
 * A ordem importa: o primeiro padrão que casar vence, então termos mais
 * específicos vêm antes dos genéricos.
 */
const BENEFIT_RULES: Array<{ test: RegExp; benefit: string }> = [
  { test: /\b(air ?fryer|fritadeira)\b/i, benefit: "Pra fritar com pouco ou nenhum óleo no dia a dia." },
  { test: /\b(cafeteira)\b/i, benefit: "Pra preparar o café da manhã sem complicação." },
  { test: /\b(panela|frigideira)\b/i, benefit: "Pra facilitar o preparo das refeições." },
  { test: /\b(escrivaninha|mesa de escrit)/i, benefit: "Espaço pra estudo, trabalho ou home office." },
  { test: /\b(organizador|caixa organizadora|nicho)\b/i, benefit: "Pra deixar tudo no lugar e ganhar espaço." },
  { test: /\b(mochila|bolsa)\b/i, benefit: "Pra carregar o essencial com praticidade." },
  { test: /\b(fone|headphone|headset)\b/i, benefit: "Pra ouvir música e atender com liberdade." },
  { test: /\b(caixa de som|speaker)\b/i, benefit: "Pra levar o som pra onde quiser." },
  { test: /\b(smartwatch|rel[óo]gio)\b/i, benefit: "Pra acompanhar as notificações no pulso." },
  { test: /\b(carregador|power ?bank|cabo)\b/i, benefit: "Pra manter os aparelhos sempre com bateria." },
  { test: /\b(t[êe]nis|sapato|sand[áa]lia|chinelo)\b/i, benefit: "Pra compor o look com conforto." },
  { test: /\b(vestido|blusa|camiseta|cropped|conjunto|cal[çc]a)\b/i, benefit: "Pra usar no dia a dia com estilo." },
  { test: /\b(luminária|lâmpada|luz)\b/i, benefit: "Pra deixar o ambiente do jeito que você gosta." },
  { test: /\b(garrafa|copo|caneca)\b/i, benefit: "Pra levar sua bebida pra qualquer lugar." },
];

function benefitFor(title: string): string | null {
  for (const rule of BENEFIT_RULES) {
    if (rule.test.test(title)) return rule.benefit;
  }
  return null;
}

/**
 * Limpa a repetição de palavras que vendedores usam pra ranquear na busca,
 * preservando marca, modelo, medida e variante. Espelha "Limpeza do título".
 */
export function cleanTitle(raw: string): string {
  const words = raw.trim().split(/\s+/);
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const word of words) {
    const key = word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
    // Remove só repetição de palavra "cheia" (>3 letras); mantém medidas,
    // números e conectores curtos.
    if (key.length > 3 && seen.has(key)) continue;
    if (key.length > 3) seen.add(key);
    kept.push(word);
  }
  // Corta títulos quilométricos num ponto natural.
  const result = kept.join(" ");
  return result.length > 90 ? result.slice(0, 90).replace(/\s+\S*$/, "") : result;
}

/** Quando exibir o selo de cinco estrelas: nota ≥ 4,5 e ≥ 20 avaliações. */
function starsBlock(product: Product): string | null {
  const { rating, reviewCount } = product;
  if (rating === undefined || rating < 4.5) return null;
  const note = rating.toFixed(1).replace(".", ",");
  if (reviewCount !== undefined && reviewCount >= 20) {
    return `⭐⭐⭐⭐⭐ *${note}/5 — Bem avaliado (${reviewCount.toLocaleString("pt-BR")} avaliações)*`;
  }
  // Nota alta mas sem contagem suficiente: a base pede omitir o selo.
  return null;
}

export type OfferCopyInput = {
  product: Product;
  /** Preço confirmado pelo humano. Substitui o preço da busca na mensagem. */
  confirmedPrice: number;
  /** Variação (cor/tamanho), se o usuário quiser especificar. Opcional. */
  variant?: string;
};

/**
 * Monta a mensagem final. Segue a ordem fixa do BatOfertas:
 * nome, benefício, vendidos, De/Por, avaliação, CTA + link.
 */
export function buildOfferCopy({ product, confirmedPrice, variant }: OfferCopyInput): string {
  const lines: string[] = [];

  // Nome — colchetes são literais no formato BatOfertas.
  const name = cleanTitle(product.title);
  const heading = variant?.trim() ? `${name} — ${variant.trim()}` : name;
  lines.push(`*[${heading}]*`);

  // Benefício — só se sustentável pela categoria.
  const benefit = benefitFor(product.title);
  if (benefit) {
    lines.push("");
    lines.push(benefit);
  }

  // Vendidos — a Shopee expõe via availability ("Vendido por ..."), não uma
  // contagem de unidades; então esse bloco só aparece se um dia a fonte trouxer
  // quantidade. Hoje fica ausente, e ausente é melhor que inventado.

  // Preços. "De" só quando há preço anterior publicado.
  lines.push("");
  if (product.originalPrice !== undefined && product.originalPrice > confirmedPrice) {
    lines.push(`❌ De ~R$ ${money(product.originalPrice)}~`);
  }
  lines.push(`✅ Por *R$ ${money(confirmedPrice)}*`);

  // Avaliação.
  const stars = starsBlock(product);
  if (stars) {
    lines.push("");
    lines.push(stars);
  }

  // CTA + link (já é o link de afiliado que a Shopee devolveu).
  lines.push("");
  lines.push("*Compre no link*👇🏼🛍️");
  lines.push(`➡️ ${product.url}`);

  return lines.join("\n");
}
