/**
 * `application/ld+json` — o parser que não quebra no próximo deploy de CSS.
 *
 * Vale a pena porque não é convenção interna de ninguém: é o mesmo bloco que a
 * loja publica para o Google indexar o preço. Enquanto ela quiser aparecer na
 * busca com "R$ 1.499,00" embaixo do título, o bloco continua lá e continua
 * correto — o que é uma garantia bem mais forte que a de um seletor.
 *
 * Nasceu dentro do adaptador da Pichau. Virou arquivo quando a Guerra Digital
 * apareceu publicando exatamente a mesma estrutura: duas cópias do mesmo
 * caminhador de grafo é uma cópia que um dia conserta só de um lado.
 */
export interface LdProduto {
  "@type"?: string | string[];
  name?: string;
  url?: string;
  offers?: {
    price?: string | number;
    priceCurrency?: string;
    availability?: string;
    url?: string;
    /** Nuvemshop publica estoque aqui. Nem toda loja publica. */
    inventoryLevel?: { value?: string | number };
  };
}

/**
 * Todos os `Product` de uma lista de blocos brutos.
 *
 * O bloco pode ser um produto solto, um array deles, um `@graph` ou um
 * `ItemList` — as quatro formas aparecem na prática, e às vezes na mesma
 * página. JSON quebrado é ignorado em silêncio de propósito: `ld+json` mal
 * formado é comum em loja brasileira e não é problema que o coletor resolva.
 */
export function produtosLd(blocos: string[]): LdProduto[] {
  const achados: LdProduto[] = [];

  for (const bruto of blocos) {
    let dados: unknown;
    try {
      dados = JSON.parse(bruto.trim());
    } catch {
      continue;
    }

    const empilhar = (v: unknown): void => {
      if (Array.isArray(v)) return v.forEach(empilhar);
      if (!v || typeof v !== "object") return;
      const o = v as Record<string, unknown>;
      if (o["@graph"]) empilhar(o["@graph"]);
      if (o["itemListElement"]) empilhar(o["itemListElement"]);
      if (o["item"]) empilhar(o["item"]);
      const tipo = o["@type"];
      const eProduto = Array.isArray(tipo) ? tipo.includes("Product") : tipo === "Product";
      if (eProduto) achados.push(o as LdProduto);
    };
    empilhar(dados);
  }

  return achados;
}

/** Os `<script type="application/ld+json">` de um HTML cru, sem DOM. */
export function blocosLd(html: string): string[] {
  const blocos: string[] = [];
  const re = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  for (const m of html.matchAll(re)) if (m[1]) blocos.push(m[1]);
  return blocos;
}

/** `InStock`/`OutOfStock` do schema.org, mais o estoque quando a loja o publica. */
export function disponivelLd(p: LdProduto): boolean {
  const nivel = Number(p.offers?.inventoryLevel?.value);
  if (Number.isFinite(nivel)) return nivel > 0;
  return !/OutOfStock|SoldOut|Discontinued/i.test(p.offers?.availability ?? "");
}
