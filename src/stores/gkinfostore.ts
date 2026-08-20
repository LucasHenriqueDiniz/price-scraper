import { precoBR } from "../money.js";
import type { Contexto, LojaHttp, Oferta } from "./tipos.js";

/**
 * GK Infostore — LojaIntegrada, `fetch` puro (200 em 18/08/2026).
 *
 * Sem JSON embutido: aqui é HTML mesmo. Mas o tema da LojaIntegrada carrega o
 * preço num ATRIBUTO — `data-sell-price="1505.87"`, formato do JS, ponto
 * decimal — e isso é metade do risco a menos: o número não depende do parser de
 * moeda nem da formatação que o lojista escolheu.
 *
 * O caminho da busca saiu do formulário da própria home
 * (`<form id="form-buscar" action="/buscar" method="get">`, `name="q"`), e não
 * de palpite: as três tentativas anteriores deram 404.
 */
const UA = "price-scraper/0.1 (+monitoramento pessoal de preco)";
const HOST = "https://www.gkinfostore.com.br";

/** Título de loja vem com entidade HTML e, às vezes, com tag no meio. */
function texto(bruto: string): string {
  return bruto
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Onde o card acaba — e por que isso não é detalhe.
 *
 * Cortar por `class="listagem-item` dá o começo de cada card, mas o ÚLTIMO
 * ficaria com todo o resto da página grudado nele. Custou um falso negativo já
 * na primeira execução: o único resultado da busca aparecia como "sem estoque"
 * porque o rodapé da loja traz o modal "Avise-me quando disponível", com a
 * frase "Esse produto encontra-se indisponível" — 21 mil caracteres depois do
 * card, e mesmo assim dentro do bloco.
 *
 * `acoes-produto` é o botão de comprar, que fecha a parte informativa de todo
 * card. Tudo que este adaptador lê — nome, link, preço, indisponibilidade —
 * está antes dele.
 */
function fimDoCard(bloco: string): string {
  const i = bloco.indexOf('class="acoes-produto');
  // Sem o marcador, um teto grosseiro ainda é melhor que a página inteira: o
  // card medido tem 2,2 KB.
  return i > 0 ? bloco.slice(0, i) : bloco.slice(0, 6000);
}

export const gkinfostore: LojaHttp = {
  id: "gkinfostore",
  nome: "GK Infostore",
  tier: "http",
  habilitada: true,
  urlBusca: (termo) => `${HOST}/buscar?q=${encodeURIComponent(termo)}`,

  async buscar(termo: string, ctx: Contexto): Promise<Oferta[]> {
    const url = gkinfostore.urlBusca(termo);
    const res = await fetch(url, {
      headers: { "user-agent": UA, "accept-language": "pt-BR,pt;q=0.9" },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`gkinfostore respondeu ${res.status}`);

    const html = await res.text();

    /*
     * Recortar por `class="listagem-item` e não varrer o HTML inteiro.
     *
     * A home da GK vem junto na página de busca, e ela traz vitrines montadas
     * por JavaScript com preço em string literal ("R$ 5.787,65" de um kit de
     * volante). Sem o recorte, a busca por processador devolveria o volante. Os
     * cards de verdade são os únicos dentro de `listagem-item`.
     */
    const blocos = html.split('class="listagem-item').slice(1).map(fimDoCard);

    const ofertas: Oferta[] = [];
    for (const bloco of blocos) {
      const preco = Number(/data-sell-price="([\d.]+)"/.exec(bloco)?.[1] ?? "");
      const link = /<a\s+href="([^"]+)"[^>]*class="nome-produto[^"]*"[^>]*>([\s\S]*?)<\/a>/.exec(bloco);
      if (!link?.[1] || !link[2] || !Number.isFinite(preco) || preco <= 0) continue;

      // O preço grande é o de tabela; o do Pix vem no `desconto-a-vista` e é o
      // que eu de fato pagaria. Ver o contrato do campo `preco` em tipos.ts.
      const pix = precoBR(
        /class="desconto-a-vista"[\s\S]*?<strong[^>]*>([\s\S]*?)<\/strong>/.exec(bloco)?.[1] ?? "",
      );

      const oferta: Oferta = {
        loja: "gkinfostore",
        titulo: texto(link[2]),
        url: new URL(link[1], HOST).toString(),
        preco: pix !== null && pix < preco ? pix : preco,
        disponivel: !/indispon[íi]vel|esgotad|avise-?me/i.test(bloco),
      };

      const de = precoBR(/<s class="preco-venda"[^>]*>([\s\S]*?)<\/s>/.exec(bloco)?.[1] ?? "");
      if (de !== null && de > oferta.preco) oferta.precoDe = de;
      ofertas.push(oferta);
    }

    if (blocos.length > 0 && ofertas.length === 0) {
      throw new Error(`gkinfostore: ${blocos.length} cards e nenhum preço — tema mudou`);
    }
    if (blocos.length === 0) ctx.log(`gkinfostore: nada para "${termo}"`);

    return ofertas;
  },
};
