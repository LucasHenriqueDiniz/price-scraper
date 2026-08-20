import type { Page } from "playwright";
import type { Contexto, LojaNavegador, Oferta } from "./tipos.js";
import { disponivelLd, produtosLd } from "./jsonld.js";
import { precoBR } from "../money.js";

/**
 * Pichau — DECLARADA E DESLIGADA, de propósito.
 *
 * Em 17/08/2026, tanto `www.pichau.com.br` quanto `api.pichau.com.br`
 * devolviam a mesma página: "Site em Manutenção — Pru Pru". Não é bloqueio a
 * mim (o Chrome de verdade, com IP residencial, recebe a mesma coisa): a loja
 * está fora. Sem uma página real na frente, escrever seletor seria adivinhar —
 * e seletor adivinhado é o pior dos dois mundos, porque ele *parece* pronto e
 * devolve lista vazia para sempre.
 *
 * Então fica assim: o slot existe, o `doctor` explica por que está desligado, e
 * `npm start -- sonda pichau` grava o HTML para escrever o seletor de verdade
 * no dia em que a loja voltar. Enquanto isso, a tentativa abaixo usa o
 * `application/ld+json` — que é padrão de catálogo e tem chance real de já
 * funcionar sem eu tocar em nada.
 */
export const pichau: LojaNavegador = {
  id: "pichau",
  nome: "Pichau",
  tier: "navegador",
  habilitada: false,
  motivo: "site em manutenção em 17/08/2026 — rodar `sonda pichau` quando voltar",
  urlBusca: (termo) => `https://www.pichau.com.br/busca?q=${encodeURIComponent(termo)}`,

  async buscar(page: Page, termo: string, ctx: Contexto): Promise<Oferta[]> {
    const url = pichau.urlBusca(termo);
    const res = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45_000 });
    if (res && res.status() >= 400) throw new Error(`pichau respondeu ${res.status()}`);

    await page.waitForTimeout(ctx.cfg.esperaMs);

    const titulo = await page.title();
    if (/manuten/i.test(titulo)) throw new Error(`pichau em manutenção ("${titulo}")`);

    const blocos = await page.$$eval('script[type="application/ld+json"]', (nodes) =>
      nodes.map((n) => n.textContent ?? ""),
    );

    const ofertas: Oferta[] = [];
    for (const p of produtosLd(blocos)) {
      const preco = precoBR(String(p.offers?.price ?? ""));
      if (!p.name || preco === null) continue;
      ofertas.push({
        loja: "pichau",
        titulo: p.name,
        url: p.offers?.url ?? p.url ?? url,
        preco,
        disponivel: disponivelLd(p),
      });
    }

    if (ofertas.length === 0) {
      throw new Error("pichau: nenhum Product no JSON-LD — precisa de sonda para achar o seletor");
    }
    return ofertas;
  },
};
