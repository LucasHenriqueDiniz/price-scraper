import type { Page } from "playwright";
import type { Contexto, LojaNavegador, Oferta } from "./tipos.js";
import { precoBR } from "../money.js";

/**
 * Mercado Livre — pela LISTA pública, com navegador.
 *
 * A API oficial não é opção: `/sites/MLB/search` devolve 403 desde que o ML
 * fechou a busca pública, e o caminho que restou (app registrado + OAuth +
 * refresh token) é trabalho de outra ordem para um dado que a página entrega.
 * Por `fetch` puro a lista devolve a página "suspicious-traffic". Com Chrome
 * de verdade, devolve a lista.
 *
 * O preço vem do `aria-label` ("1241 reais") e não do texto do nó: o ML quebra
 * o número em três elementos (símbolo, inteiro, centavos sobrescritos), e
 * concatenar textContent de card inteiro traz junto o preço "de" riscado e o
 * valor da parcela.
 */
/**
 * O link do card nem sempre é o link do produto.
 *
 * Em anúncio PATROCINADO o `href` é um contador de cliques
 * (`click1.mercadolivre.com.br/mclics/clicks/...`) que só sabe para onde ir por
 * causa da query. Tirar a query dele — como faz sentido fazer com um link
 * normal, cheio de rastreamento — transforma o endereço num link MORTO. E é
 * esse endereço que vai parar no alerta, que é onde ele precisa funcionar.
 *
 * Então: link normal perde a query; contador de cliques vira o anúncio de
 * verdade quando dá para reconstruí-lo, e só sobrevive inteiro quando não dá.
 *
 * O destino do patrocinado vem cifrado no `a=`, mas o id do anúncio viaja em
 * claro ao lado dele (`wid=MLB5527892260`, `pdp_filters=item_id:MLB...`) — e
 * `produto.mercadolivre.com.br/MLB-<id>` resolve sem o slug. Vale a tentativa
 * porque a alternativa é honesta mas péssima: 2 KB de rastreamento como o
 * endereço que aparece no alerta.
 */
const ID_ANUNCIO = /\bMLB-?(\d{6,})\b/;

export function urlDoProduto(href: string): string {
  let u: URL;
  try {
    u = new URL(href, "https://www.mercadolivre.com.br");
  } catch {
    return href;
  }

  if (/click\d*\.mercadolivre\.|\/mclics\//.test(u.hostname + u.pathname)) {
    for (const chave of ["url", "go", "destination", "target"]) {
      const real = u.searchParams.get(chave);
      if (real?.startsWith("http")) return real.split("?")[0] ?? real;
    }
    const id =
      ID_ANUNCIO.exec(u.searchParams.get("wid") ?? "")?.[1] ??
      ID_ANUNCIO.exec(decodeURIComponent(u.searchParams.get("pdp_filters") ?? ""))?.[1];
    if (id) return `https://produto.mercadolivre.com.br/MLB-${id}`;
    return href;
  }

  return u.origin + u.pathname;
}

export const mercadolivre: LojaNavegador = {
  id: "mercadolivre",
  nome: "Mercado Livre",
  tier: "navegador",
  habilitada: true,
  urlBusca: (termo) =>
    `https://lista.mercadolivre.com.br/${encodeURIComponent(
      termo.trim().toLowerCase().replace(/\s+/g, "-"),
    )}`,

  async buscar(page: Page, termo: string, ctx: Contexto): Promise<Oferta[]> {
    const res = await page.goto(mercadolivre.urlBusca(termo), {
      waitUntil: "domcontentloaded",
      timeout: 45_000,
    });
    if (res && res.status() >= 400) throw new Error(`mercadolivre respondeu ${res.status()}`);

    await page.waitForTimeout(ctx.cfg.esperaMs);

    if (/suspicious-traffic/.test(await page.content())) {
      throw new Error("mercadolivre classificou o acesso como tráfego suspeito");
    }

    const brutas = await page.$$eval(".poly-card", (cards) =>
      cards.map((card) => {
        const link = card.querySelector<HTMLAnchorElement>("a.poly-component__title");
        const atual = card.querySelector(".poly-price__current .andes-money-amount");
        const antes = card.querySelector(".poly-price__labels .andes-money-amount");
        return {
          titulo: link?.textContent?.trim() ?? "",
          href: link?.getAttribute("href") ?? "",
          // "1241 reais" — sem separador de milhar, o que o parser trata.
          atual: atual?.getAttribute("aria-label") ?? "",
          antes: antes?.getAttribute("aria-label") ?? "",
        };
      }),
    );

    const ofertas: Oferta[] = [];
    for (const b of brutas) {
      const preco = precoBR(b.atual);
      if (!b.titulo || !b.href || preco === null) continue;

      const oferta: Oferta = {
        loja: "mercadolivre",
        titulo: b.titulo,
        url: urlDoProduto(b.href),
        preco,
        // A lista já é filtrada por disponível; anúncio esgotado sai dela.
        disponivel: true,
      };
      const de = precoBR(b.antes);
      if (de !== null && de > preco) oferta.precoDe = de;
      ofertas.push(oferta);
    }

    if (brutas.length > 0 && ofertas.length === 0) {
      throw new Error(`mercadolivre: ${brutas.length} cards e nenhum preço — seletor mudou`);
    }
    if (brutas.length === 0) ctx.log("mercadolivre: lista sem cards");

    return ofertas;
  },
};
