/**
 * `__NEXT_DATA__` — o estado que o Next.js embute na página para hidratar o
 * React no navegador.
 *
 * É a mesma ideia do JSON-LD: ler o dado que a loja já serializou em vez de
 * raspar o texto que ela pintou. A diferença é que este não é padrão de
 * ninguém — o formato é interno da loja e pode mudar sem aviso. Por isso os
 * adaptadores que o usam validam o caminho e falham alto quando ele some, em
 * vez de devolver lista vazia.
 *
 * Chipart e Magalu, plataformas diferentes, ambas Next.js.
 */
export function dadosNext(html: string): unknown {
  const m = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(html);
  if (!m?.[1]) return undefined;
  try {
    return JSON.parse(m[1]);
  } catch {
    return undefined;
  }
}

/**
 * Caminha um objeto por uma lista de chaves, sem `any` e sem estourar no meio.
 *
 * `props.pageProps.data.search.produtos` escrito à mão dá cinco `?.` e um cast;
 * escrito assim dá uma linha que devolve `undefined` no primeiro degrau que
 * faltar — que é exatamente o sinal que o adaptador quer para reclamar.
 */
export function caminho(raiz: unknown, ...chaves: string[]): unknown {
  let atual = raiz;
  for (const k of chaves) {
    if (atual === null || typeof atual !== "object") return undefined;
    atual = (atual as Record<string, unknown>)[k];
  }
  return atual;
}
