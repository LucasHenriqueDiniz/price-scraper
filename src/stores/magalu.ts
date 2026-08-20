import type { Page } from "playwright";
import { caminho, dadosNext } from "./next-data.js";
import type { Contexto, LojaNavegador, Oferta } from "./tipos.js";

/**
 * Magazine Luiza — a única loja nova que precisa de navegador.
 *
 * `fetch` puro leva 403 (medido em 18/08/2026, com cabeçalhos completos de
 * navegador); o Chrome de verdade recebe 200 e 3,5 MB de HTML. Mesmo critério
 * da Terabyte e da Amazon: o tier é resultado de medição, não de preferência.
 *
 * O que compensa a janela é o que vem dentro dela: a página é Next.js e traz
 * `props.pageProps.data.search.products` com SESSENTA produtos, preço em campo
 * numérico e `bestPrice` já sendo o do Pix. Uma navegação, sessenta ofertas
 * estruturadas — não é raspagem de card, é leitura do estado da página.
 *
 * A prioridade que ela tem na lista é a que o dono do projeto lhe deu: média.
 * Não é loja de peça, mas aparece com marketplace de peça, e às vezes ganha.
 *
 * ---
 *
 * Ela racionou o acesso no mesmo dia, e isto fica registrado porque vai voltar.
 *
 * Depois de meia dúzia de visitas em uma tarde de desenvolvimento, o Chrome
 * também passou a receber 403 — página de 1,2 KB do bot manager da Akamai,
 * título "Não é possível acessar a página", com o texto "tente novamente em 1
 * minuto". Não é muro de verificação como o da Shopee: é limitador de ritmo, e
 * o próprio corpo da resposta diz isso.
 *
 * Por isso ela continua LIGADA. Três visitas por dia não é o ritmo que a
 * irritou — meia dúzia em uma tarde é, e a culpa foi do desenvolvimento (é
 * literalmente o aviso que o README dá na seção "Desenvolvimento"). O `goto`
 * abaixo estoura no 403, o que vira `warning` visível na coleta e não coleta
 * vazia fingindo saúde. Se o 403 persistir no horário agendado por vários dias,
 * aí sim ela vira desligada com motivo — como a Shopee.
 */
interface PrecoMagalu {
  /** Já é o do Pix — a página anuncia "no Pix" ao lado. */
  bestPrice?: string | number;
  fullPrice?: string | number;
  price?: string | number;
}

interface ProdutoMagalu {
  title?: string;
  /** Relativo, começando com barra. */
  path?: string;
  available?: boolean;
  price?: PrecoMagalu;
}

const HOST = "https://www.magazineluiza.com.br";

/** Os preços vêm como string ("1448.64"), formato do JS. `Number` é seguro. */
function numero(v: string | number | undefined): number | null {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null;
}

export const magalu: LojaNavegador = {
  id: "magalu",
  nome: "Magazine Luiza",
  tier: "navegador",
  habilitada: true,
  urlBusca: (termo) => `${HOST}/busca/${encodeURIComponent(termo.trim().replace(/\s+/g, "+"))}/`,

  async buscar(page: Page, termo: string, ctx: Contexto): Promise<Oferta[]> {
    const res = await page.goto(magalu.urlBusca(termo), {
      waitUntil: "domcontentloaded",
      timeout: 45_000,
    });
    if (res && res.status() >= 400) throw new Error(`magalu respondeu ${res.status()}`);

    await page.waitForTimeout(ctx.cfg.esperaMs);

    // `__NEXT_DATA__` vem no HTML do servidor: não depende de o React ter
    // hidratado, nem de eu ter esperado o suficiente.
    const html = await page.content();
    const produtos = caminho(dadosNext(html), "props", "pageProps", "data", "search", "products");
    if (!Array.isArray(produtos)) {
      throw new Error("magalu: `pageProps.data.search.products` sumiu do __NEXT_DATA__");
    }

    const ofertas: Oferta[] = [];
    for (const p of produtos as ProdutoMagalu[]) {
      const preco = numero(p.price?.bestPrice) ?? numero(p.price?.price);
      if (!p.title || !p.path || preco === null) continue;

      const oferta: Oferta = {
        loja: "magalu",
        titulo: p.title,
        url: new URL(p.path, HOST).toString(),
        preco,
        disponivel: p.available !== false,
      };
      const cheio = numero(p.price?.fullPrice);
      if (cheio !== null && cheio > preco) oferta.precoDe = cheio;
      ofertas.push(oferta);
    }

    // Mesmo raciocínio da Amazon: busca por peça popular que volta vazia é
    // bloqueio ou caminho quebrado, não catálogo sem o produto.
    if (ofertas.length === 0) {
      throw new Error(`magalu: ${produtos.length} produtos e nenhum preço — formato mudou`);
    }

    return ofertas;
  },
};
