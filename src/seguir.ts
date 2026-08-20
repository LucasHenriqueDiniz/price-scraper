import type { Page } from "playwright";
import { normalizar } from "./match.js";

/**
 * De um link colado para uma entrada da watchlist.
 *
 * O QUE ISTO É E O QUE NÃO É
 *
 * Não é "monitorar aquela URL". O link é SEMENTE: ele serve para descobrir de
 * que produto estamos falando, e depois é descartado — o monitoramento continua
 * sendo por busca, nas nove lojas, como o README defende. Um link fixo só
 * saberia o preço do anúncio que eu salvei, e o preço bom quase sempre está em
 * outro anúncio.
 *
 * Isso tem uma consequência boa e uma ruim, e as duas importam:
 *
 * - **Boa:** um link da amazon.com (EUA) funciona como semente de um item
 *   vigiado no Brasil. A RTX 5080 dos EUA vira a busca "rtx 5080" e o preço
 *   medido é em real, na KaBuM. O link nem precisa ser de loja que eu vigio.
 * - **Ruim:** peça ÚNICA não tem o que buscar. Uma bolsa Chanel pre-loved é um
 *   anúncio só no mundo; a busca por "chanel turnlock pin" não acha "aquela"
 *   bolsa. O comando não finge que achou — se nada casar, ele diz isso e
 *   recusa cadastrar, em vez de criar um item que nunca vai medir nada.
 *
 * ---
 *
 * POR QUE O PREÇO NÃO SAI DA PÁGINA
 *
 * Tentador e errado. Medido em 20/08/2026 na página do ASUS ROG Astral RTX
 * 5080: os primeiros preços do HTML são `212.99 · 212.99 · 16.99` — acessórios
 * e "comprados juntos", nenhum deles a placa, que custa mais de mil dólares.
 * Um extrator genérico de "primeiro preço da página" envenenaria o alvo logo
 * na criação do item, e o erro só apareceria como alerta que nunca dispara.
 *
 * O preço de referência vem da BUSCA, depois — nove lojas em vez de uma, e de
 * quebra provando que o critério derivado aqui realmente casa com alguma coisa.
 */

/** Ruído tipográfico de marca. `™` colado no modelo quebraria o token. */
const SIMBOLOS = /[™®©]/g;

/**
 * O que a loja põe no título e não descreve o produto.
 *
 * Categoria ("placa de video"), embalagem ("oem", "box") e adjetivo de vitrine
 * ("gamer", "gaming") aparecem em quase todo anúncio da categoria — como termo
 * de busca eles ampliam o resultado em vez de estreitar, que é o oposto do que
 * se quer.
 */
const GENERICOS = new Set([
  "processador", "placa", "video", "de", "com", "para", "e", "a", "o", "the", "with",
  "gamer", "gaming", "graphics", "card", "gpu", "cpu", "memoria", "memory",
  "edition", "edicao", "oem", "box", "novo", "new", "original", "kit",
  "nvidia", "geforce", "amd", "intel", "radeon",
  "amazoncom", "amazon", "combr",
]);

/**
 * Unidades e marcadores de especificação.
 *
 * Contêm dígito, então passariam por "parece modelo" — e `16gb` num `exige`
 * recusaria a mesma placa vendida como "16 GB" com espaço. Especificação é o
 * que a banda de plausibilidade e o `recusa` tratam; o `exige` é para o que
 * IDENTIFICA a peça.
 */
const UNIDADE = /^(\d+(gb|tb|mb|kb|mm|cm|hz|w|v|ghz|mhz|bits?|p|k|x\d+)|gddr\d|ddr\d|pcie|usb\d?|v\d+\.\d+)$/;

/** Token que parece código de modelo: tem letra e número, ou é número de 3+ dígitos. */
function pareceModelo(t: string): boolean {
  if (UNIDADE.test(t)) return false;
  if (/^\d{3,6}[a-z]{0,3}$/.test(t)) return true; // 5080, 5700x, 5700x3d
  return /^[a-z]{1,4}\d{2,6}[a-z0-9]{0,4}$/.test(t); // mpg101, b0dqsd
}

/**
 * O nome do produto dentro do `<title>` da página.
 *
 * Cada loja embrulha o título do seu jeito, e o embrulho é lixo para busca:
 * "Amazon.com: <produto> : Amazon Luxury", "<produto> | Amazon.com.br".
 * Medido nos três links de referência em 20/08/2026.
 */
export function tituloDoHtml(html: string): string | null {
  const bruto = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  if (!bruto) return null;

  let t = bruto
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#\d+;/g, " ")
    .replace(SIMBOLOS, "")
    .replace(/\s+/g, " ")
    .trim();

  t = t.replace(/^Amazon\.com(\.br)?\s*:\s*/i, "");
  // Sufixo de loja, sempre depois do último separador forte.
  t = t.replace(/\s*[|·]\s*(Amazon[^|]*|KaBuM![^|]*|Mercado\s*Liv?re[^|]*)\s*$/i, "");
  /*
   * Categoria no fim, depois de " : ".
   *
   * A Amazon dos EUA fecha o título com a loja de departamento — ": Electronics",
   * ": Amazon Luxury". Sem tirar, o `nome` do item vigiado termina em
   * "3 Year Warranty : Electronics", que aparece assim no alerta. Só recorta
   * cauda CURTA (até 4 palavras): " : " também aparece dentro de nome de
   * produto, e cortar demais é pior que deixar sobra.
   */
  t = t.replace(/\s+:\s+(\S+(?:\s+\S+){0,3})\s*$/, "");

  return t.trim() || null;
}

/**
 * Título que é da LOJA e não do produto.
 *
 * A KaBuM devolve "KaBuM! | Maior E-commerce de Tecnologia..." na página de
 * produto (medido), e o Mercado Livre bloqueado devolve só "Mercado Libre".
 * Aceitar isso viraria uma busca por "maior ecommerce de tecnologia" — item
 * cadastrado, zero resultado, para sempre. Melhor recusar e dizer por quê.
 */
export function tituloGenerico(titulo: string): boolean {
  const t = normalizar(titulo);
  if (t.length < 12) return true;
  return /^(kabum|mercado li[bv]re|amazon|magazine luiza|terabyte|pichau)\b/.test(t) ||
    /maior e-?commerce|e-?commerce de tecnologia|frete gr[áa]tis em/.test(t);
}

export interface Proposta {
  id: string;
  nome: string;
  busca: string;
  exige: string[];
  recusa: string[];
  /** Tokens de modelo achados. Vazio = título sem código identificável. */
  modelos: string[];
}

/*
 * Recusas que valem para QUALQUER item, e por quê.
 *
 * Estas três categorias apareceram em toda busca real feita neste repo, em
 * todas as lojas: computador montado que cita a peça, kit/combo, e o anúncio
 * de acessório ou caixa vazia que carrega o nome do produto. Não são chute —
 * a primeira coleta trouxe "Caixa Vazia Amd Cpu Ryzen 7 5700x" por R$ 19 e um
 * "PC Para IA RTX Level 1" por R$ 6.529.
 */
const RECUSA_PADRAO = [
  "pc gamer|computador|pc para|desktop montado|notebook",
  "kit\\b|combo\\b",
  "caixa vazia|somente a caixa|apenas a caixa|adesivo|chaveiro|caneca",
];

/**
 * Do título para a proposta de item.
 *
 * É HEURÍSTICA, e o desenho assume isso: o comando MOSTRA o que derivou e só
 * grava com `--salvar`, e a busca roda antes de gravar para provar que o
 * critério casa com algo real. Heurística que se apresenta para conferência é
 * ferramenta; heurística que grava sozinha é armadilha.
 */
export function derivar(titulo: string): Proposta {
  const limpo = normalizar(titulo.replace(SIMBOLOS, ""));

  /*
   * Corta a lista de especificações, mas só se sobrar produto.
   *
   * Título de loja põe o nome primeiro e as specs depois da primeira vírgula
   * ou parêntese — "Ryzen 7 5700X, 3,4 GHz, 8 núcleos, cache de 32 MB". Cortar
   * ali resolve a maioria. A guarda dos 3 tokens é pela Chanel: o título dela
   * é "Chanel, Pre-Loved 'CC' Chain Border Turnlock Pin Medium, Gold", e o
   * corte na primeira vírgula deixaria a busca com a palavra "chanel".
   */
  const corte = limpo.search(/[(,]|\s-\s/);
  const cabeca = corte > 0 ? limpo.slice(0, corte) : limpo;
  const base = cabeca.split(/\s+/).filter(Boolean).length >= 3 ? cabeca : limpo;

  const tokens = base
    .replace(/['"´`]/g, "")
    .split(/[^a-z0-9.]+/)
    .filter(Boolean);

  const modelos = tokens.filter(pareceModelo);
  const uteis = tokens.filter((t) => !GENERICOS.has(t) && !UNIDADE.test(t) && t.length > 1);

  /*
   * O termo de busca sai das VIZINHAS DO MODELO, não do começo do título.
   *
   * A primeira versão pegava as duas primeiras palavras úteis, e errava nos
   * dois casos que mais importam: "ASUS ROG Astral NVIDIA GeForce RTX 5080…"
   * virava "asus rog 5080" (perdendo o `rtx`) e o Ryzen virava "ryzen 5700x"
   * (perdendo o `7`). O que identifica um modelo é o que vem colado nele —
   * "rtx 5080", "ryzen 7 5700x", "fortrek mpg101" — e não a marca lá no início,
   * que costuma vir depois de duas ou três palavras de categoria.
   *
   * UMA vizinha basta, e a segunda só entra quando a primeira é puro número.
   *
   * Medido: com duas vizinhas fixas, a ASUS virava "astral rtx 5080" — e o
   * "astral", que é linha de um fabricante só, fez a KaBuM devolver 1 resultado
   * e a Fast Shop nenhum, enquanto Terabyte e WAZ ignoravam a palavra extra.
   * Termo mais estreito não melhora a busca; ele deixa de achar em metade das
   * lojas. "rtx 5080" acha em todas.
   *
   * A exceção é o número solto: em "ryzen 7 5700x", a vizinha imediata é "7",
   * que sozinha não diz nada — aí vale puxar mais uma.
   */
  const comModelo = modelos.length > 0;
  const iModelo = tokens.findIndex(pareceModelo);

  const vizinhas: string[] = [];
  for (let i = iModelo - 1; i >= 0; i--) {
    const t = tokens[i];
    // Aqui token de um caractere ENTRA — é o "7" de "ryzen 7 5700x", que a
    // regra geral descarta como ruído e que aqui é metade do nome da peça.
    if (!t || GENERICOS.has(t) || UNIDADE.test(t) || pareceModelo(t)) continue;
    vizinhas.unshift(t);
    if (!/^\d+$/.test(t)) break;
    if (vizinhas.length >= 2) break;
  }

  const busca = comModelo
    ? [...vizinhas, tokens[iModelo]].filter(Boolean).join(" ")
    : uteis.slice(0, 6).join(" ");

  /*
   * `exige` a partir do modelo, com `\s?` no meio.
   *
   * "5700x" e "5700 x" são o mesmo processador escrito de dois jeitos, e as
   * lojas usam os dois. Sem o `\s?` metade dos anúncios legítimos seria
   * descartada silenciosamente — que é o pior tipo de filtro.
   *
   * Sem modelo nenhum, o `exige` cai nas duas palavras mais distintivas. É
   * fraco, e o comando avisa: é o caso da peça única, onde a busca não é a
   * ferramenta certa.
   */
  const exige = comModelo
    ? modelos.slice(0, 2).map((m) => {
        const corpo = /^(\d{3,6})([a-z].*)$/.exec(m);
        return corpo ? `\\b${corpo[1]}\\s?${corpo[2]}\\b` : `\\b${m}\\b`;
      })
    : uteis.slice(0, 2).map((t) => `\\b${t}\\b`);

  /*
   * O `id` é a chave do histórico no daily-ingest — renomear parte a série em
   * duas. Vale escolher bem: a ÚLTIMA vizinha que não seja só dígito, porque é
   * ela que fica colada no modelo e o descreve ("rtx" 5080, "ryzen" 7 5700x,
   * "fortrek" mpg101). A primeira costuma ser categoria ou marca genérica.
   */
  const paraId = [...vizinhas].reverse().find((t) => !/^\d+$/.test(t));

  const id =
    (comModelo ? [paraId ?? "item", ...modelos.slice(0, 1)] : uteis.slice(0, 3))
      .join("-")
      .replace(/[^a-z0-9-]/g, "")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "") || "item";

  /*
   * O `nome` é o que aparece no alerta e no wallpaper, então é curto.
   *
   * O título cru da Amazon tem 200 caracteres de especificação — "(PCIe 5.0,
   * HDMI/DP 2.1, 3.8-Slot, 4-Fan Design, Axial-tech Fans, Patented Vapor
   * Chamber), 3 Year Warranty". Num toast isso empurra o preço e o link para
   * fora da tela. Corta na primeira vírgula ou parêntese, com teto de 60.
   */
  const nomeCurto = titulo.replace(SIMBOLOS, "").split(/\s*[(,]/)[0]?.trim() ?? titulo;
  const nome = (nomeCurto.length > 60 ? nomeCurto.slice(0, 60).replace(/\s+\S*$/, "") : nomeCurto) || titulo;

  return { id, nome, busca, exige, recusa: [...RECUSA_PADRAO], modelos };
}

/** Baixa a página do link. Navegador sempre: `seguir` é comando de uma vez só. */
export async function titulodaUrl(page: Page, url: string): Promise<string> {
  const res = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45_000 });
  if (res && res.status() >= 400) throw new Error(`a página respondeu ${res.status()}`);
  await page.waitForTimeout(2500);

  const titulo = tituloDoHtml(await page.content());
  if (!titulo) throw new Error("a página não tem <title>");
  if (tituloGenerico(titulo)) {
    throw new Error(
      `a página devolveu o título da LOJA e não do produto ("${titulo.slice(0, 60)}") — ` +
        `costuma ser bloqueio ou página que monta por JS. Use --busca "<termo>" para dizer o termo na mão.`,
    );
  }
  return titulo;
}
