import type { Contexto, LojaHttp, Oferta } from "./tipos.js";

/**
 * VTEX — uma plataforma, várias lojas, um adaptador só.
 *
 * `/api/catalog_system/pub/products/search` é catálogo PÚBLICO: é o mesmo
 * endereço que a vitrine da própria loja chama para se montar, sem chave, sem
 * sessão, sem contornar nada. Medido em 18/08/2026 respondendo 206 com JSON
 * limpo na Fast Shop e na WAZ.
 *
 * Duas cópias deste arquivo — uma por loja — seriam duas cópias do mesmo
 * `commertialOffer` para consertar no dia em que a VTEX mexer no formato. Por
 * isso a fábrica: o que muda entre as duas lojas é o host e o nome, e é só isso
 * que cada uma declara.
 */
const UA = "price-scraper/0.1 (+monitoramento pessoal de preco)";

interface OfertaComercial {
  Price?: number;
  ListPrice?: number;
  /** À vista/Pix, quando a loja o expõe. Nem toda VTEX expõe. */
  spotPrice?: number;
  AvailableQuantity?: number;
  IsAvailable?: boolean;
}

interface ProdutoVtex {
  productName?: string;
  /** URL absoluta do produto, pronta. Não preciso montar nada. */
  link?: string;
  items?: Array<{ sellers?: Array<{ commertialOffer?: OfertaComercial }> }>;
}

export interface ConfigVtex {
  id: string;
  nome: string;
  /** Origem da loja, sem barra no fim. */
  host: string;
  /**
   * A página de busca que uma pessoa abre — obrigatória de declarar, mesmo que
   * seja `null`. Ver `paginaBusca` em `tipos.ts`: aqui o `urlBusca` é API, e
   * deixar o campo implícito faria o alerta oferecer um link de JSON.
   */
  paginaBusca: ((termo: string) => string) | null;
}

/**
 * O vendedor mais barato do produto, entre todos os `items` e `sellers`.
 *
 * Um produto VTEX é um guarda-chuva: variações (`items`) e vendedores
 * (`sellers`) dentro dele. Ler só `items[0].sellers[0]` funciona no caso comum
 * e erra silenciosamente quando a loja tem marketplace — que é exatamente
 * quando o preço interessa.
 */
function melhorOferta(p: ProdutoVtex): { preco: number; de?: number; disponivel: boolean } | null {
  let melhor: { preco: number; de?: number; disponivel: boolean } | null = null;

  for (const item of p.items ?? []) {
    for (const s of item.sellers ?? []) {
      const o = s.commertialOffer;
      if (!o) continue;
      // `spotPrice` é o à vista; `Price` é o de tabela. O menor dos dois é o
      // que eu pagaria hoje — que é o contrato do campo `preco` da `Oferta`.
      const candidatos = [o.spotPrice, o.Price].filter(
        (v): v is number => typeof v === "number" && Number.isFinite(v) && v > 0,
      );
      if (candidatos.length === 0) continue;

      const preco = Math.min(...candidatos);
      const disponivel = o.IsAvailable !== false && (o.AvailableQuantity ?? 0) > 0;

      // Vendedor com estoque ganha de vendedor sem, mesmo se for mais caro:
      // preço de quem não tem o produto não é preço.
      const melhorQue =
        melhor === null ||
        (disponivel && !melhor.disponivel) ||
        (disponivel === melhor.disponivel && preco < melhor.preco);
      if (!melhorQue) continue;

      melhor = { preco, disponivel };
      if (typeof o.ListPrice === "number" && o.ListPrice > preco) melhor.de = o.ListPrice;
    }
  }

  return melhor;
}

export function lojaVtex(cfg: ConfigVtex): LojaHttp {
  /*
   * `encodeURIComponent` na mão, e NÃO `URLSearchParams` — a diferença é uma
   * loja inteira funcionando ou não.
   *
   * `URLSearchParams` codifica espaço como `+`, que é correto em formulário e
   * aceito em toda parte. O WAF da Fast Shop discorda: `ft=ryzen+7+5700x`
   * devolve `400 Bad Request! Scripts are not allowed!` — um filtro de injeção
   * ingênuo lendo o `+` como suspeito. `ft=ryzen%207%205700x`, mesma busca,
   * responde 206 com 20 produtos.
   *
   * A janela `_from`/`_to` da VTEX aceita até 50, mas as duas lojas medidas
   * servem 20 por busca; pedir além disso troca o 206 canônico por um 200.
   */
  const urlBusca = (termo: string): string =>
    `${cfg.host}/api/catalog_system/pub/products/search` +
    `?ft=${encodeURIComponent(termo)}&_from=0&_to=19`;

  return {
    id: cfg.id,
    nome: cfg.nome,
    tier: "http",
    habilitada: true,
    urlBusca,
    paginaBusca: cfg.paginaBusca,

    async buscar(termo: string, ctx: Contexto): Promise<Oferta[]> {
      const url = urlBusca(termo);
      const res = await fetch(url, {
        headers: { "user-agent": UA, accept: "application/json" },
        signal: AbortSignal.timeout(20_000),
      });
      // 206 é a resposta NORMAL desta API — ela devolve uma faixa. Tratar
      // qualquer coisa fora de 200 como erro derrubaria a loja todo dia.
      if (!res.ok) throw new Error(`${cfg.id} respondeu ${res.status}`);

      const corpo: unknown = await res.json();
      if (!Array.isArray(corpo)) {
        throw new Error(`${cfg.id}: catálogo devolveu ${typeof corpo} em vez de lista`);
      }

      const ofertas: Oferta[] = [];
      for (const p of corpo as ProdutoVtex[]) {
        const melhor = melhorOferta(p);
        if (!p.productName || !p.link || melhor === null) {
          if (p.productName) ctx.log(`${cfg.id}: "${p.productName.slice(0, 50)}" sem preço utilizável`);
          continue;
        }
        const oferta: Oferta = {
          loja: cfg.id,
          titulo: p.productName,
          url: p.link,
          preco: melhor.preco,
          disponivel: melhor.disponivel,
        };
        if (melhor.de !== undefined) oferta.precoDe = melhor.de;
        ofertas.push(oferta);
      }

      return ofertas;
    },
  };
}

/**
 * Fast Shop — VTEX, e a única loja da lista sem página de busca conhecida.
 *
 * Em 18/08/2026 a API de catálogo respondeu 206 com o 5700X a R$ 1.375 e
 * estoque, mas seis caminhos de busca plausíveis (`/busca?q=`, `/busca/<t>`,
 * `/pesquisa?q=`, `/search?q=`, `/<t>?map=ft`, `/web/busca/<t>`) devolveram
 * 404 — enquanto a home e a página do produto respondiam 200. Ou seja: não é
 * bloqueio, é rota que eu não descobri. Daí o `null` em vez de um palpite: o
 * link do anúncio funciona, e é ele que o alerta usa.
 */
export const fastshop = lojaVtex({
  id: "fastshop",
  nome: "Fast Shop",
  host: "https://site.fastshop.com.br",
  paginaBusca: null,
});

/**
 * WAZ — VTEX também, e esta publica a busca em `/busca?q=` (200, medido).
 *
 * Entra sabendo que raramente vai ganhar no preço: na medição, a busca por
 * 5700X trouxe 5800XT e 7700X, sem o 5700X em estoque. É uma loja de cobertura,
 * não de aposta — e o filtro de título já descarta o que não é o item.
 */
export const waz = lojaVtex({
  id: "waz",
  nome: "WAZ",
  host: "https://www.waz.com.br",
  paginaBusca: (termo) => `https://www.waz.com.br/busca?q=${encodeURIComponent(termo)}`,
});
