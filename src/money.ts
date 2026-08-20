/**
 * Preço em texto brasileiro → número.
 *
 * Separador não é detalhe cosmético aqui: ler "1.299,99" com as regras do
 * `Number()` do JS dá `1.299` — um erro de mil por cento que passaria pela
 * validação (é número finito, é positivo) e dispararia "preço bom!" todo dia.
 */
export function precoBR(texto: string | null | undefined): number | null {
  if (!texto) return null;

  const limpo = texto.replace(/\s| /g, "");
  /*
   * A ordem das alternativas é o coração disto, e custou um bug real.
   *
   * Com `\d{1,3}(?:\.\d{3})*` no primeiro ramo, o `aria-label="1241 reais"` do
   * Mercado Livre casava só "124" — alternância aceita o PRIMEIRO ramo que
   * serve, e "124" serve. O `doctor` reportou o 5700X a R$ 124,00: um preço
   * que dispararia alerta de promoção todo santo dia, para sempre.
   *
   * Exigindo `+` no grupo de milhar, quem tem ponto separador cai no primeiro
   * ramo ("1.299") e quem não tem cai no segundo, inteiro ("1241").
   */
  const match = limpo.match(/(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?/);
  if (!match) return null;

  const inteiro = (match[1] ?? "").replace(/\./g, "");
  const centavos = match[2] ?? "0";
  if (!inteiro) return null;

  const valor = Number(`${inteiro}.${centavos.padEnd(2, "0")}`);
  return Number.isFinite(valor) && valor > 0 ? valor : null;
}

/** Para log e título de alerta: 1299.9 → "R$ 1.299,90". */
export function reais(valor: number): string {
  return valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
