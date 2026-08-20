import type { Page } from "playwright";
import { precoBR } from "../money.js";
import type { Contexto, LojaNavegador, Oferta } from "./tipos.js";

/**
 * Amazon.com.br — navegador, e não `fetch`, por medição e não por preferência.
 *
 * As primeiras chamadas por HTTP puro funcionaram: 200, sem captcha, 48
 * resultados. Depois de meia dúzia de requisições no mesmo intervalo, a Amazon
 * passou a responder 200 com uma página de 2 KB sem produto nenhum — só um
 * `triggerInterstitialChallenge()` e um parâmetro `bm-verify`. Ou seja: o modo
 * de falha dela NÃO é 403 nem captcha visível, é uma página vazia com status de
 * sucesso.
 *
 * Isso decide duas coisas. A primeira é o tier: Chrome de verdade atravessa o
 * interstitial sozinho, como atravessa para qualquer pessoa. A segunda é o
 * tratamento do vazio — ver o `throw` no fim.
 */
export const amazon: LojaNavegador = {
  id: "amazon",
  nome: "Amazon.com.br",
  tier: "navegador",
  habilitada: true,
  urlBusca: (termo) => `https://www.amazon.com.br/s?k=${encodeURIComponent(termo)}`,

  async buscar(page: Page, termo: string, ctx: Contexto): Promise<Oferta[]> {
    const res = await page.goto(amazon.urlBusca(termo), {
      waitUntil: "domcontentloaded",
      timeout: 45_000,
    });
    if (res && res.status() >= 400) throw new Error(`amazon respondeu ${res.status()}`);

    await page.waitForTimeout(ctx.cfg.esperaMs);

    const conteudo = await page.content();
    if (/triggerInterstitialChallenge|bm-verify/.test(conteudo)) {
      throw new Error("amazon serviu desafio de bot (interstitial)");
    }
    if (/Digite os caracteres|Enter the characters/i.test(conteudo)) {
      throw new Error("amazon serviu captcha");
    }

    const brutas = await page.$$eval('[data-component-type="s-search-result"]', (cards) =>
      cards.map((card) => {
        const h2 = card.querySelector("h2");
        return {
          asin: card.getAttribute("data-asin") ?? "",
          titulo: h2?.getAttribute("aria-label") ?? h2?.textContent?.trim() ?? "",
          // `a-offscreen` é o preço formatado que a Amazon põe para leitor de
          // tela — o único lugar onde reais e centavos estão no mesmo nó. O
          // texto visível vem picado em três elementos.
          preco: card.querySelector(".a-price .a-offscreen")?.textContent ?? "",
          patrocinado: /Patrocinado|Sponsored/i.test(card.textContent ?? ""),
        };
      }),
    );

    const ofertas: Oferta[] = [];
    for (const b of brutas) {
      const preco = precoBR(b.preco);
      if (!b.asin || !b.titulo || preco === null) continue;
      ofertas.push({
        loja: "amazon",
        titulo: b.titulo,
        // Canônica pelo ASIN: o href da busca carrega rastreamento que muda a
        // cada carregamento e sujaria o meta da métrica.
        url: `https://www.amazon.com.br/dp/${b.asin}`,
        preco,
        // A busca da Amazon esconde o que está sem estoque em vez de marcar.
        // Assumir disponível é o que o dado permite afirmar; fingir precisão
        // maior seria inventar.
        disponivel: true,
      });
    }

    /*
     * Zero resultados é ERRO, não coleta vazia.
     *
     * A busca por um processador popular não devolve nada em exatamente dois
     * casos: o seletor mudou, ou eu levei o interstitial silencioso descrito
     * acima. Os dois exigem ação minha. Devolver `[]` faria a Amazon
     * desaparecer do comparativo sem nunca aparecer como quebrada — o coletor
     * seguiria "ok" para sempre, mostrando o melhor preço das outras lojas
     * como se fosse o melhor preço do mercado.
     */
    if (ofertas.length === 0) {
      throw new Error(`amazon: ${brutas.length} cards e nenhum preço — bloqueio ou seletor mudou`);
    }

    return ofertas;
  },
};
