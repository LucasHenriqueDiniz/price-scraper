import type { LojaNavegador, Oferta } from "./tipos.js";

/**
 * AliExpress e Shopee — DECLARADAS E DESLIGADAS, por decisão de escopo.
 *
 * As duas estavam na lista de prioridade alta: cupom agressivo, e o AliExpress
 * é de fato bom para SSD, RAM e periférico. Elas não entram por medição, não
 * por falta de vontade.
 *
 * Medido em 18/08/2026, no Chrome de verdade, com perfil real e uma única
 * visita cada:
 *
 * - AliExpress redirecionou `/w/wholesale-<termo>.html` para
 *   `/_____tmd_____/punish?x=...`, título "Verificação CAPTCHA".
 * - Shopee redirecionou `/search?keyword=<termo>` para
 *   `/verify/traffic/error?home_url=...`.
 *
 * Não é seletor quebrado nem instabilidade: é o anti-bot das duas dizendo não
 * para um acesso automatizado. E o BRAINSTORM deste projeto já respondeu o que
 * fazer nesse caso, antes de o caso existir: "Contornar CAPTCHA, bloqueio ou
 * anti-bot" está em "Fora de escopo — decisão explícita". Site bloqueou, a
 * capability desliga e diz por quê. Não escalo agressividade.
 *
 * Ficam declaradas porque desligado-com-motivo e nunca-considerado são coisas
 * diferentes: a primeira aparece no `doctor` e nos `warnings` da coleta, a
 * segunda vira um buraco que ninguém lembra de ter cavado. E porque, no dia em
 * que uma delas publicar API pública de catálogo — como a KaBuM tem —, o slot
 * já está aqui.
 */
function recusar(id: string): never {
  throw new Error(
    `${id} está desligada por bloqueio anti-bot medido em 18/08/2026 — ` +
      "contornar isso está fora de escopo neste projeto",
  );
}

export const aliexpress: LojaNavegador = {
  id: "aliexpress",
  nome: "AliExpress",
  tier: "navegador",
  habilitada: false,
  motivo: "anti-bot: redireciona a busca para CAPTCHA (/_____tmd_____/punish) — medido em 18/08/2026",
  urlBusca: (termo) =>
    `https://pt.aliexpress.com/w/wholesale-${encodeURIComponent(termo.trim().replace(/\s+/g, "-"))}.html`,

  async buscar(): Promise<Oferta[]> {
    return recusar("aliexpress");
  },
};

export const shopee: LojaNavegador = {
  id: "shopee",
  nome: "Shopee",
  tier: "navegador",
  habilitada: false,
  motivo: "anti-bot: redireciona a busca para /verify/traffic/error — medido em 18/08/2026",
  urlBusca: (termo) => `https://shopee.com.br/search?keyword=${encodeURIComponent(termo)}`,

  async buscar(): Promise<Oferta[]> {
    return recusar("shopee");
  },
};
