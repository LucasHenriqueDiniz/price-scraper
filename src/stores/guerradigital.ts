import { precoBR } from "../money.js";
import { blocosLd, disponivelLd, produtosLd } from "./jsonld.js";
import type { Contexto, LojaHttp, Oferta } from "./tipos.js";

/**
 * Guerra Digital — loja pequena, mas a de leitura mais fácil de todas.
 *
 * Nuvemshop, `fetch` puro (200 em 18/08/2026), e cada card da busca publica um
 * `application/ld+json` do tipo `Product` com nome, preço, URL canônica e
 * `inventoryLevel` — o estoque em número. Doze produtos, doze blocos. Não há
 * seletor nenhum neste arquivo, e é de propósito: o dia em que eles trocarem o
 * tema da loja, isto continua funcionando.
 */
const UA = "price-scraper/0.1 (+monitoramento pessoal de preco)";
const HOST = "https://www.guerradigital.com.br";

export const guerradigital: LojaHttp = {
  id: "guerradigital",
  nome: "Guerra Digital",
  tier: "http",
  habilitada: true,
  urlBusca: (termo) => `${HOST}/search?q=${encodeURIComponent(termo)}`,

  async buscar(termo: string, ctx: Contexto): Promise<Oferta[]> {
    const url = guerradigital.urlBusca(termo);
    const res = await fetch(url, {
      headers: { "user-agent": UA, "accept-language": "pt-BR,pt;q=0.9" },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`guerradigital respondeu ${res.status}`);

    const html = await res.text();
    const produtos = produtosLd(blocosLd(html));

    const ofertas: Oferta[] = [];
    for (const p of produtos) {
      const preco = precoBR(String(p.offers?.price ?? ""));
      if (!p.name || preco === null) continue;
      ofertas.push({
        loja: "guerradigital",
        titulo: p.name,
        // O `url` do Product é da loja; o `offers.url` é o do card. São iguais
        // aqui, mas o do card é o que a página está anunciando de fato.
        url: p.offers?.url ?? p.url ?? url,
        preco,
        disponivel: disponivelLd(p),
      });
    }

    /*
     * Página com preço e sem Product é seletor quebrado disfarçado de loja
     * vazia — mesmo raciocínio da Amazon. Se a busca renderizou cards (há
     * "R$" no HTML) e o JSON-LD sumiu, eles trocaram o tema e eu preciso
     * saber; devolver lista vazia esconderia isso para sempre.
     */
    if (ofertas.length === 0 && /R\$\s?\d/.test(html)) {
      throw new Error("guerradigital: página tem preços e nenhum Product no JSON-LD — tema mudou");
    }
    if (ofertas.length === 0) ctx.log(`guerradigital: nada para "${termo}"`);

    return ofertas;
  },
};
