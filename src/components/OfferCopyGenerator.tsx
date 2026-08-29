"use client";

import { useState } from "react";
import type { Product } from "@/lib/types";
import { buildOfferCopy } from "@/lib/offer-copy";

/**
 * Gerador de copy para WhatsApp, embutido no card.
 *
 * O preço aparece destacado e editável: é o passo de confirmação que protege
 * contra divulgar um valor que envelheceu entre a busca e a postagem. A copy
 * só é montada com o valor que está no campo naquele momento.
 */

type Props = { product: Product };

export function OfferCopyGenerator({ product }: Props) {
  const [open, setOpen] = useState(false);
  const [priceText, setPriceText] = useState(
    product.currentPrice !== undefined ? product.currentPrice.toFixed(2).replace(".", ",") : "",
  );
  const [variant, setVariant] = useState("");
  const [copied, setCopied] = useState(false);

  const parsedPrice = parsePrice(priceText);
  const canGenerate = parsedPrice !== null;

  const copy = canGenerate
    ? buildOfferCopy({ product, confirmedPrice: parsedPrice, variant })
    : "";

  async function handleCopy() {
    if (!copy) return;
    try {
      await navigator.clipboard.writeText(copy);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Alguns navegadores bloqueiam a área de transferência sem HTTPS/gesto.
      // O texto continua visível e selecionável no painel, então não trava.
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-1 inline-flex items-center justify-center rounded-md border border-line bg-surface px-3 py-2 text-sm font-medium text-ink transition-colors hover:border-brand hover:bg-brand-soft hover:text-brand"
      >
        Gerar copy
      </button>
    );
  }

  return (
    <div className="mt-1 flex flex-col gap-3 rounded-md border border-brand/30 bg-brand-soft/40 p-3">
      <div className="flex flex-col gap-1">
        <label htmlFor={`price-${product.id}`} className="text-xs font-medium text-ink">
          Confirme o preço antes de copiar
        </label>
        <div className="relative">
          <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 font-mono text-xs text-muted">
            R$
          </span>
          <input
            id={`price-${product.id}`}
            type="text"
            inputMode="decimal"
            value={priceText}
            onChange={(e) => setPriceText(e.target.value)}
            className="numerals w-full rounded border border-line bg-surface py-1.5 pl-8 pr-2 text-sm text-ink focus:border-brand focus:outline-none"
          />
        </div>
        <p className="text-[11px] leading-snug text-muted">
          Preenchido com o preço da busca. O preço da Shopee muda ao longo do dia — confira
          se ainda é este antes de mandar pro grupo.
        </p>
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor={`variant-${product.id}`} className="text-xs font-medium text-ink">
          Variação (opcional)
        </label>
        <input
          id={`variant-${product.id}`}
          type="text"
          placeholder="ex.: Branco, 110cm, 128 GB"
          value={variant}
          onChange={(e) => setVariant(e.target.value)}
          className="w-full rounded border border-line bg-surface px-2 py-1.5 text-sm text-ink focus:border-brand focus:outline-none"
        />
      </div>

      {canGenerate ? (
        <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded border border-line bg-surface p-2.5 font-sans text-xs leading-relaxed text-ink">
          {copy}
        </pre>
      ) : (
        <p className="rounded border border-sale/30 bg-sale-soft px-2.5 py-2 text-xs text-sale">
          Informe um preço válido para gerar a mensagem.
        </p>
      )}

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={handleCopy}
          disabled={!canGenerate}
          className="rounded-md bg-brand px-3 py-1.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-40"
        >
          {copied ? "Copiado!" : "Copiar mensagem"}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="text-xs text-muted hover:text-brand hover:underline"
        >
          Fechar
        </button>
      </div>
    </div>
  );
}

/** Aceita "42,99", "42.99", "1.299,90". Devolve número ou null. */
function parsePrice(text: string): number | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const normalized = trimmed.includes(",")
    ? trimmed.replace(/\./g, "").replace(",", ".")
    : trimmed;
  const n = Number(normalized);
  return Number.isFinite(n) && n > 0 ? n : null;
}
