import type { Contexto, LojaHttp, Oferta } from "./tipos.js";

/**
 * KaBuM! — a única das grandes que entrega JSON limpo por HTTP puro.
 *
 * É o mesmo endpoint que o site usa para montar a busca. Sem navegador, sem
 * parser de HTML, sem seletor para quebrar no próximo deploy deles.
 */
const BUSCA = "https://servicespub.prod.api.aws.grupokabum.com.br/catalog/v2/products";
const UA = "price-scraper/0.1 (+monitoramento pessoal de preco)";

interface Produto {
  id: number;
  attributes: {
    title: string;
    price: number;
    old_price: number;
    price_with_discount: number;
    available: boolean;
    stock: number;
    product_link?: string;
    offer: null | {
      price_with_discount: number;
      price: number;
      /** Unix em SEGUNDOS. */
      ends_at: number;
    };
  };
}

/**
 * Três preços no mesmo produto, e o que importa é o menor que eu consigo pagar.
 *
 * Medido em 17/08/2026 no próprio 5700X: `price` 2686,16 (parcelado),
 * `price_with_discount` 2283,24 (à vista) e `offer.price_with_discount`
 * 1299,99 (promoção ativa). Ler o campo errado aqui não erra por centavos —
 * erra por mil reais.
 */
function precoEfetivo(p: Produto["attributes"]): number | null {
  const candidatos = [p.offer?.price_with_discount, p.price_with_discount, p.price].filter(
    (v): v is number => typeof v === "number" && Number.isFinite(v) && v > 0,
  );
  return candidatos.length > 0 ? Math.min(...candidatos) : null;
}

function urlDaBusca(termo: string): string {
  const url = new URL(BUSCA);
  url.searchParams.set("query", termo);
  url.searchParams.set("page_number", "1");
  url.searchParams.set("page_size", "24");
  url.searchParams.set("sort", "most_searched");
  return url.toString();
}

export const kabum: LojaHttp = {
  id: "kabum",
  nome: "KaBuM!",
  tier: "http",
  habilitada: true,
  urlBusca: urlDaBusca,
  // O endereço acima é de API. Este é o que se abre no navegador.
  paginaBusca: (termo) =>
    `https://www.kabum.com.br/busca/${encodeURIComponent(termo.trim().replace(/\s+/g, "-"))}`,

  async buscar(termo: string, ctx: Contexto): Promise<Oferta[]> {
    const url = urlDaBusca(termo);

    const res = await fetch(url, {
      headers: { "user-agent": UA, accept: "application/json" },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`kabum respondeu ${res.status}`);

    const body = (await res.json()) as { data?: Produto[] };
    const ofertas: Oferta[] = [];

    for (const p of body.data ?? []) {
      const a = p.attributes;
      const preco = precoEfetivo(a);
      if (preco === null) {
        ctx.log(`kabum: produto ${p.id} sem preço utilizável`);
        continue;
      }
      const oferta: Oferta = {
        loja: "kabum",
        titulo: a.title,
        url: a.product_link
          ? new URL(a.product_link, "https://www.kabum.com.br").toString()
          : `https://www.kabum.com.br/produto/${p.id}`,
        preco,
        disponivel: a.available === true && (a.stock ?? 0) > 0,
      };
      if (a.old_price > 0) oferta.precoDe = a.old_price;
      if (a.offer?.ends_at) oferta.ofertaAte = new Date(a.offer.ends_at * 1000).toISOString();
      ofertas.push(oferta);
    }

    return ofertas;
  },
};
