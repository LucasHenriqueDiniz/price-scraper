import { caminho, dadosNext } from "./next-data.js";
import type { Contexto, LojaHttp, Oferta } from "./tipos.js";

/**
 * Chipart — DECLARADA E DESLIGADA, porque a busca dela não busca.
 *
 * O adaptador funciona: `fetch` puro dá 200, a página é Next.js e traz
 * `props.pageProps.data.search.produtos` com 24 produtos, preço em campo
 * numérico. O parser abaixo lê tudo isso sem um seletor sequer.
 *
 * O problema está antes do parser. Em 18/08/2026 pedi três buscas diferentes —
 * "ryzen 7 5700x", "5700x" e "5700g" — e as três voltaram com
 * `total_encontrado: 3342` e exatamente os MESMOS 24 produtos, na mesma ordem,
 * começando por uma câmera GoPro. O `termo` chega no roteador (aparece em
 * `query` e nos links de refinamento), mas a listagem que vem no HTML ignora
 * ele: a busca de verdade deve acontecer no cliente, por uma chamada que o
 * `fetch` não dispara.
 *
 * Isso não é "loja sem o produto", é pior: seria uma loja que responde 200 com
 * 24 produtos aleatórios todo dia. O filtro de título descartaria os 24, a
 * Chipart contaria como loja OK em `stores_ok`, e o painel mostraria cobertura
 * que não existe. É o mesmo mal que o comentário da Amazon descreve — parecer
 * pronto e devolver nada para sempre.
 *
 * Fica declarada e desligada. Para religar: achar a chamada de busca do cliente
 * (DevTools → Network na página `/pesquisa`), trocar o `urlBusca` por ela e
 * ajustar o caminho no JSON. O resto deste arquivo continua valendo.
 */
const UA = "price-scraper/0.1 (+monitoramento pessoal de preco)";
const HOST = "https://www.chipart.com.br";

interface ProdutoChipart {
  nomeProduto?: string;
  linkProduto?: string;
  /** O "de" riscado. */
  precoDe?: number;
  precoVenda?: number;
  /** Boleto/Pix — o à vista. */
  precoVendaBoleto?: number;
  comEstoque?: boolean;
}

export const chipart: LojaHttp = {
  id: "chipart",
  nome: "Chipart",
  tier: "http",
  habilitada: false,
  motivo:
    "a busca ignora o termo: 3 termos diferentes devolveram os mesmos 24 produtos — medido em 18/08/2026",
  urlBusca: (termo) => `${HOST}/pesquisa?termo=${encodeURIComponent(termo)}`,

  async buscar(termo: string, ctx: Contexto): Promise<Oferta[]> {
    const url = chipart.urlBusca(termo);
    const res = await fetch(url, {
      headers: { "user-agent": UA, "accept-language": "pt-BR,pt;q=0.9" },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`chipart respondeu ${res.status}`);

    const html = await res.text();
    const busca = caminho(dadosNext(html), "props", "pageProps", "data", "search");
    const produtos = caminho(busca, "produtos");
    if (!Array.isArray(produtos)) {
      throw new Error("chipart: `pageProps.data.search.produtos` sumiu do __NEXT_DATA__");
    }

    /*
     * O teste que decide se a busca voltou a funcionar, no dia em que alguém
     * religar esta loja: `total_encontrado` foi 3342 para TODOS os termos que
     * eu tentei. Enquanto ele não variar com o termo, a listagem é catálogo
     * genérico com cara de resultado de busca.
     */
    const total = caminho(busca, "total_encontrado");
    if (total === 3342) {
      ctx.log(`chipart: total_encontrado ainda é 3342 para "${termo}" — a busca segue ignorando o termo`);
    }

    const ofertas: Oferta[] = [];
    for (const p of produtos as ProdutoChipart[]) {
      const candidatos = [p.precoVendaBoleto, p.precoVenda].filter(
        (v): v is number => typeof v === "number" && Number.isFinite(v) && v > 0,
      );
      if (!p.nomeProduto || !p.linkProduto || candidatos.length === 0) continue;

      const preco = Math.min(...candidatos);
      const oferta: Oferta = {
        loja: "chipart",
        titulo: p.nomeProduto,
        url: new URL(p.linkProduto, HOST).toString(),
        preco,
        // `comEstoque` é o campo da própria loja. Ausente conta como
        // disponível: o que ela lista na busca, ela vende.
        disponivel: p.comEstoque !== false,
      };
      if (typeof p.precoDe === "number" && p.precoDe > preco) oferta.precoDe = p.precoDe;
      ofertas.push(oferta);
    }

    return ofertas;
  },
};
