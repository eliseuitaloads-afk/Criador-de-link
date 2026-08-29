import { SearchApp } from "@/components/SearchApp";
import { listAdapters } from "@/lib/adapters/registry";

export default function Home() {
  const stores = listAdapters();

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 sm:py-16">
      <header className="mb-10 max-w-2xl sm:mb-14">
        <p className="mb-3 font-mono text-xs uppercase tracking-[0.2em] text-muted">
          Busca Ofertas
        </p>
        <h1 className="text-3xl font-semibold leading-tight tracking-tight text-ink sm:text-4xl">
          Encontre os melhores produtos em qualquer loja compatível
        </h1>
        <p className="mt-4 text-base leading-relaxed text-muted">
          Cole o endereço da loja, diga o que procura e compare os resultados encontrados.
        </p>
      </header>

      <SearchApp />

      <footer className="mt-16 border-t border-line pt-6">
        <h2 className="font-mono text-xs uppercase tracking-wide text-muted">
          Lojas e disponibilidade
        </h2>
        <ul className="mt-3 flex flex-col gap-3 text-sm text-muted">
          {stores.map((store) => (
            <li key={store.id} className="flex flex-col gap-0.5">
              <span>
                <span className="font-medium text-ink">{store.name}</span> ·{" "}
                <span className="font-mono text-xs">{store.domains[0]}</span> ·{" "}
                {store.accessMethod === "official_api"
                  ? "API oficial da loja"
                  : "API do programa de afiliados"}
                {store.unavailabilityNote ? (
                  <span className="text-sale"> · indisponível</span>
                ) : (
                  <span className="text-price"> · disponível</span>
                )}
              </span>
              {store.unavailabilityNote && (
                <span className="text-xs leading-relaxed">{store.unavailabilityNote}</span>
              )}
            </li>
          ))}
        </ul>
        <p className="mt-4 max-w-prose text-xs leading-relaxed text-muted">
          Consultamos apenas as APIs que cada loja disponibiliza para uso programático.
          Nenhum resultado vem de raspagem de página, e campos que a loja não publica
          ficam em branco em vez de serem estimados. Quando uma loja libera o acesso,
          ela passa a funcionar sem nenhuma mudança no seu uso.
        </p>
      </footer>
    </main>
  );
}
