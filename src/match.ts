/**
 * Decide se um anúncio É o item que eu vigio.
 *
 * Esta é a peça que faz o resto valer alguma coisa, e a sonda das lojas provou
 * por que: buscar "ryzen 7 5700x" devolve, em TODAS elas, o 5700 sem X, o
 * 5700G, o 5800XT e meia dúzia de "PC Gamer com Ryzen 7 5700X". Sem filtro
 * estrito, o "melhor preço" do dia seria o de outro processador — ou o de um
 * computador inteiro — e o alerta de preço bom viraria mentira na primeira
 * execução.
 *
 * O critério fica na watchlist, junto do item, e não dentro do adaptador da
 * loja: o que define o produto é o produto, não o site onde ele está.
 */

/**
 * Minúsculo, sem acento, espaços colapsados. Título de loja é caos tipográfico.
 *
 * `\p{Diacritic}` em vez do intervalo `U+0300–U+036F` escrito à mão: os
 * diacríticos que o NFD separa da letra são caracteres INVISÍVEIS num editor,
 * e um deles perdido num diff seria impossível de enxergar. A classe nomeada
 * diz a mesma coisa em ASCII.
 */
export function normalizar(titulo: string): string {
  return titulo
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export interface Criterio {
  /** TODOS precisam casar. */
  exige: RegExp[];
  /** QUALQUER um que case elimina o anúncio. */
  recusa: RegExp[];
}

export function combina(titulo: string, criterio: Criterio): boolean {
  const t = normalizar(titulo);
  if (criterio.recusa.some((r) => r.test(t))) return false;
  return criterio.exige.every((r) => r.test(t));
}

/**
 * Banda de plausibilidade — o filtro que a lista de palavras não consegue ser.
 *
 * Enumerar o que recusar é uma corrida que não se ganha: a primeira execução
 * real trouxe "Caixa Vazia Amd Cpu Ryzen 7 5700x Adesivo Blister Manual" por
 * R$ 19 e um "PC Para IA RTX Level 1 AMD Ryzen 7 5700X" por R$ 6.529 — os dois
 * com o nome do processador no título, os dois passando por qualquer `exige`
 * razoável. Amanhã será uma caneca, um cooler "para 5700X", um anúncio-isca.
 *
 * O preço em si é o sinal que sobra: uma peça que eu decidi que vale ~R$ 1.150
 * não custa R$ 19 nem R$ 6.529. A banda é folgada de propósito — ela existe
 * para barrar o absurdo, não para adivinhar o preço justo, que é justamente o
 * que eu quero descobrir.
 */
export const BANDA_PADRAO = { min: 0.5, max: 2.5 };

export function plausivel(
  preco: number,
  alvo: number,
  banda: { min: number; max: number } = BANDA_PADRAO,
): boolean {
  return preco >= alvo * banda.min && preco <= alvo * banda.max;
}
