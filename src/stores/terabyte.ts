import type { Page } from "playwright";
import type { Contexto, LojaNavegador, Oferta } from "./tipos.js";

/**
 * Terabyte — precisa de navegador (403 no `fetch`, mesmo com cabeçalhos
 * completos), mas o HTML que ele entrega é o mais limpo dos cinco: cada card
 * carrega `data-tss-price` e `data-tss-estoque` como atributo.
 *
 * Ler o atributo em vez do texto "R$ 939,99" elimina de uma vez o parser de
 * moeda e o risco de pegar o valor da parcela, que na Terabyte aparece no
 * mesmo card, em fonte parecida, e é 12× menor.
 */
export const terabyte: LojaNavegador = {
  id: "terabyte",
  nome: "Terabyte",
  tier: "navegador",
  habilitada: true,
  urlBusca: (termo) => `https://www.terabyteshop.com.br/busca?str=${encodeURIComponent(termo)}`,

  async buscar(page: Page, termo: string, ctx: Contexto): Promise<Oferta[]> {
    const res = await page.goto(terabyte.urlBusca(termo), {
      waitUntil: "domcontentloaded",
      timeout: 45_000,
    });
    if (res && res.status() >= 400) throw new Error(`terabyte respondeu ${res.status()}`);

    await page.waitForTimeout(ctx.cfg.esperaMs);

    const brutas = await page.$$eval(".product-item", (cards) =>
      cards.map((card) => {
        const link = card.querySelector<HTMLAnchorElement>("a.product-item__name");
        return {
          titulo: link?.getAttribute("title") ?? link?.textContent?.trim() ?? "",
          href: link?.getAttribute("href") ?? "",
          preco: card.getAttribute("data-tss-price") ?? "",
          estoque: card.getAttribute("data-tss-estoque") ?? "",
          de: card.querySelector(".product-item__old-price span")?.textContent ?? "",
        };
      }),
    );

    const ofertas: Oferta[] = [];
    for (const b of brutas) {
      // `data-tss-price` já vem no formato do JS ("939.99"): ponto decimal,
      // sem separador de milhar. Aqui `Number` é seguro — no texto da página
      // não seria.
      const preco = Number(b.preco);
      if (!b.titulo || !Number.isFinite(preco) || preco <= 0) continue;

      const oferta: Oferta = {
        loja: "terabyte",
        titulo: b.titulo,
        url: new URL(b.href, "https://www.terabyteshop.com.br").toString(),
        preco,
        disponivel: b.estoque !== "0",
      };
      const de = Number(String(b.de).replace(/[^\d,]/g, "").replace(",", "."));
      if (Number.isFinite(de) && de > preco) oferta.precoDe = de;
      ofertas.push(oferta);
    }

    if (brutas.length > 0 && ofertas.length === 0) {
      throw new Error(`terabyte: ${brutas.length} cards e nenhum preço — seletor mudou`);
    }
    return ofertas;
  },
};
