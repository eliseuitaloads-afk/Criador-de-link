import type { Product } from "@/lib/types";
import { OfferCopyGenerator } from "./OfferCopyGenerator";

const brl = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

function formatMoney(value: number, currency?: string): string {
  if (!currency || currency === "BRL") return brl.format(value);
  try {
    return new Intl.NumberFormat("pt-BR", { style: "currency", currency }).format(value);
  } catch {
    return `${currency} ${value.toFixed(2)}`;
  }
}

type Props = {
  product: Product;
  storeName: string;
  /** Marca o item de menor preço do conjunto atual. Calculado, nunca inventado. */
  isCheapest?: boolean;
  isDemo?: boolean;
};

export function ProductCard({ product, storeName, isCheapest, isDemo }: Props) {
  const {
    title,
    url,
    imageUrl,
    currentPrice,
    originalPrice,
    currency,
    discountPercentage,
    rating,
    reviewCount,
    shippingText,
    availability,
  } = product;

  return (
    <article className="group flex flex-col overflow-hidden rounded-(--radius-card) border border-line bg-surface transition-shadow focus-within:shadow-md hover:shadow-md">
      <div className="relative aspect-4/3 bg-paper">
        {imageUrl ? (
          // next/image exigiria cadastrar cada CDN de loja; <img> com
          // referrerPolicy evita vazar a página de origem para o marketplace.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={imageUrl}
            alt=""
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className="h-full w-full object-contain p-3"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center px-4 text-center font-mono text-[11px] text-muted">
            sem imagem disponível
          </div>
        )}

        {discountPercentage !== undefined && (
          <span className="absolute left-2 top-2 rounded bg-sale px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-white">
            −{discountPercentage}%
          </span>
        )}
        {isDemo && (
          <span className="absolute right-2 top-2 rounded bg-ink/75 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wide text-white">
            demo
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex flex-col gap-1.5">
          <span className="font-mono text-[11px] uppercase tracking-wide text-muted">
            {storeName}
          </span>
          <h3 className="text-sm leading-snug text-ink">
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="line-clamp-3 hover:text-brand hover:underline"
            >
              {title}
            </a>
          </h3>
        </div>

        <div className="mt-auto flex flex-col gap-1">
          {currentPrice !== undefined ? (
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="numerals text-xl font-semibold text-price">
                {formatMoney(currentPrice, currency)}
              </span>
              {originalPrice !== undefined && (
                <span className="numerals text-xs text-muted line-through">
                  {formatMoney(originalPrice, currency)}
                </span>
              )}
            </div>
          ) : (
            <span className="text-sm text-muted">Preço não informado</span>
          )}

          {isCheapest && (
            <span className="w-fit rounded bg-brand-soft px-1.5 py-0.5 text-[11px] font-medium text-brand">
              Menor preço desta busca
            </span>
          )}

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
            {rating !== undefined && (
              <span className="numerals">
                ★ {rating.toFixed(1)}
                {reviewCount !== undefined && ` (${reviewCount.toLocaleString("pt-BR")})`}
              </span>
            )}
            {shippingText && <span>{shippingText}</span>}
            {availability && <span className="truncate">{availability}</span>}
          </div>
        </div>

        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="mt-1 inline-flex items-center justify-center rounded-md border border-line bg-surface px-3 py-2 text-sm font-medium text-brand transition-colors hover:border-brand hover:bg-brand-soft"
        >
          Ver produto
          <span className="sr-only"> {title} — abre em nova aba</span>
        </a>

        <OfferCopyGenerator product={product} />
      </div>
    </article>
  );
}
