import type { Page } from "playwright";
import type { Config } from "../config.js";

/**
 * Uma oferta encontrada numa loja. Nada de julgamento aqui — se é barato,
 * quem decide é o daily-ingest, do mesmo jeito que um collector nunca decide
 * se um site está "fora do ar".
 */
export interface Oferta {
  loja: string;
  titulo: string;
  url: string;
  /**
   * O que eu pagaria HOJE, à vista. Quando a loja distingue Pix de parcelado,
   * este é o do Pix — é o número que a página anuncia em corpo 24 e é o que a
   * pessoa compara. Guardar o parcelado como "preço" faria a série do 5700X
   * saltar 40% sem nada ter acontecido.
   */
  preco: number;
  /** O "de" riscado, quando existe. Só serve de contexto no alerta. */
  precoDe?: number;
  disponivel: boolean;
  /** ISO, quando a loja DIZ quando a promoção acaba. Vira urgência no alerta. */
  ofertaAte?: string;
}

export interface Contexto {
  cfg: Config;
  log(msg: string): void;
}

interface LojaBase {
  id: string;
  nome: string;
  /**
   * Onde o adaptador vai bater. Exposto em vez de escondido dentro do `buscar`
   * porque é o que o comando `sonda` precisa para gravar o HTML quando um
   * seletor quebra — e um endereço duplicado entre o coletor e a ferramenta de
   * diagnóstico é um endereço que um dia diverge.
   */
  urlBusca(termo: string): string;
  /**
   * A mesma busca, mas a página que uma PESSOA abre — quando ela difere de
   * `urlBusca`.
   *
   * Existe por causa da KaBuM: lá o coletor fala com um endpoint de catálogo
   * que devolve JSON, e mandar esse endereço num alerta entregaria um blob de
   * JSON a quem clicou querendo ver a promoção. Onde o adaptador já usa a
   * página pública — que é a maioria — este campo não existe e o `urlBusca`
   * serve para as duas coisas.
   *
   * `null` é a terceira resposta, e ela é deliberada: "esta loja fala por API e
   * eu NÃO sei qual é a página de busca dela". É o caso da Fast Shop, onde seis
   * caminhos plausíveis deram 404. Sem isso, a ausência do campo cairia no
   * `urlBusca` — ou seja, no endereço de API — e o alerta ofereceria um link
   * que entrega JSON. Alerta sem reserva é melhor que reserva quebrada.
   */
  paginaBusca?: ((termo: string) => string) | null;
  /**
   * Loja desabilitada continua declarada de propósito: é a diferença entre
   * "não vigio a Pichau" e "a Pichau está fora e eu sei disso". A segunda é
   * informação; a primeira é esquecimento.
   */
  habilitada: boolean;
  /** Por que está desabilitada, quando está. Aparece no `doctor`. */
  motivo?: string;
}

/** Loja que responde a `fetch` puro: sem navegador, sem custo, sem janela. */
export interface LojaHttp extends LojaBase {
  tier: "http";
  buscar(termo: string, ctx: Contexto): Promise<Oferta[]>;
}

/**
 * Loja que só responde a um navegador de verdade. Não é escalada de
 * agressividade: é o mesmo Chrome, com janela, que uma pessoa usaria — a
 * medição de 17/08/2026 mostrou 403 para `fetch` mesmo com cabeçalhos
 * completos de navegador em Terabyte, Magalu e Casas Bahia, e a página
 * "suspicious-traffic" do Mercado Livre.
 */
export interface LojaNavegador extends LojaBase {
  tier: "navegador";
  buscar(page: Page, termo: string, ctx: Contexto): Promise<Oferta[]>;
}

export type Loja = LojaHttp | LojaNavegador;
