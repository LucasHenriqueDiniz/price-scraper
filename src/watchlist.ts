import { readFileSync } from "node:fs";
import type { Criterio } from "./match.js";

/**
 * O que eu quero comprar, e a que preço deixa de ser "caro".
 *
 * Os itens moram em `items.json` e não neste arquivo. A troca de TypeScript por
 * dado tem um custo real — regex vira string, e o compilador para de conferir
 * qualquer coisa — pago aqui, de uma vez: este carregador valida o arquivo
 * inteiro e RECUSA tudo se qualquer item estiver errado, com a mensagem dizendo
 * qual item e qual campo.
 *
 * Recusar o arquivo inteiro é deliberado. A alternativa — ignorar o item
 * inválido e seguir com os outros — significaria parar de vigiar uma coisa sem
 * nunca dizer que parou, que é o modo de falha que este projeto não aceita em
 * lugar nenhum.
 */
export interface ItemVigiado {
  /**
   * Vira o `entity` da métrica no daily-ingest — ou seja, é a CHAVE do
   * histórico. Renomear depois quebra a série em duas e a comparação com a
   * média dos últimos 7 dias passa a comparar com o vazio. Escolha e não mexa.
   */
  id: string;
  nome: string;
  /**
   * O preço a partir do qual eu quero ser interrompido. Não é "preço justo" nem
   * média de mercado: é a linha em que eu compraria hoje. Um alvo folgado
   * demais transforma o canal de alerta em ruído, e ruído se muta.
   */
  alvo: number;
  /** Termo de busca. O mesmo serve para todas as lojas até prova em contrário. */
  busca: string;
  criterio: Criterio;
  /**
   * Multiplicadores do alvo que delimitam o que é preço PLAUSÍVEL para este
   * item. Ausente = `BANDA_PADRAO` (0,5× a 2,5×). Ver `match.ts` para o porquê.
   */
  banda?: { min: number; max: number };
  /** Lojas onde procurar. Ausente = todas as habilitadas. */
  lojas?: string[];
}

export class ItensInvalidosError extends Error {
  constructor(caminho: string, problemas: string[]) {
    super(`${caminho} inválido:\n  ${problemas.join("\n  ")}`);
    this.name = "ItensInvalidosError";
  }
}

interface ItemBruto {
  id?: unknown;
  nome?: unknown;
  alvo?: unknown;
  busca?: unknown;
  exige?: unknown;
  recusa?: unknown;
  banda?: unknown;
  lojas?: unknown;
}

/** `id` vai para caminho de URL no `serve` e para `entity` no banco. */
const ID_VALIDO = /^[a-z0-9][a-z0-9-]*$/;

function compilar(padroes: unknown, campo: string, onde: string, problemas: string[]): RegExp[] {
  if (padroes === undefined) return [];
  if (!Array.isArray(padroes)) {
    problemas.push(`${onde}: ${campo} deve ser lista de strings`);
    return [];
  }
  const out: RegExp[] = [];
  for (const [i, p] of padroes.entries()) {
    if (typeof p !== "string" || !p) {
      problemas.push(`${onde}: ${campo}[${i}] não é string`);
      continue;
    }
    try {
      // Sem flags: o título chega normalizado (minúsculo, sem acento) do
      // `match.ts`, então `i` seria enfeite — e enfeite que esconde a
      // dependência entre os dois arquivos.
      out.push(new RegExp(p));
    } catch (err) {
      problemas.push(`${onde}: ${campo}[${i}] não é regex válida (${String(err)})`);
    }
  }
  return out;
}

export function validarItens(dados: unknown, caminho: string): ItemVigiado[] {
  const problemas: string[] = [];
  const raiz = dados as { itens?: unknown };

  if (!raiz || typeof raiz !== "object" || !Array.isArray(raiz.itens)) {
    throw new ItensInvalidosError(caminho, ['raiz precisa ter a lista "itens"']);
  }

  const itens: ItemVigiado[] = [];
  const vistos = new Set<string>();

  for (const [i, bruto] of (raiz.itens as ItemBruto[]).entries()) {
    const id = typeof bruto?.id === "string" ? bruto.id : "";
    const onde = `item ${i}${id ? ` ("${id}")` : ""}`;

    if (!id) problemas.push(`${onde}: id ausente`);
    else if (!ID_VALIDO.test(id)) problemas.push(`${onde}: id deve ser minúsculo-com-hifens`);
    else if (vistos.has(id)) problemas.push(`${onde}: id repetido`);
    vistos.add(id);

    const nome = typeof bruto?.nome === "string" && bruto.nome ? bruto.nome : "";
    if (!nome) problemas.push(`${onde}: nome ausente`);

    const alvo = typeof bruto?.alvo === "number" ? bruto.alvo : NaN;
    if (!Number.isFinite(alvo) || alvo <= 0) problemas.push(`${onde}: alvo deve ser número > 0`);

    const busca = typeof bruto?.busca === "string" && bruto.busca ? bruto.busca : "";
    if (!busca) problemas.push(`${onde}: busca ausente`);

    const exige = compilar(bruto?.exige, "exige", onde, problemas);
    const recusa = compilar(bruto?.recusa, "recusa", onde, problemas);
    /*
     * `exige` vazio aceitaria qualquer coisa que a loja devolvesse pela busca —
     * e a busca por "ryzen 7 5700x" devolve, comprovadamente, o 5700G, o
     * 5800XT e PCs montados. Um item sem `exige` não vigia um produto, vigia
     * uma página de resultados.
     */
    if (exige.length === 0) problemas.push(`${onde}: exige precisa de ao menos um padrão`);

    let banda: { min: number; max: number } | undefined;
    if (bruto?.banda !== undefined) {
      const b = bruto.banda as { min?: unknown; max?: unknown };
      const min = typeof b?.min === "number" ? b.min : NaN;
      const max = typeof b?.max === "number" ? b.max : NaN;
      if (!Number.isFinite(min) || !Number.isFinite(max) || min <= 0 || max <= min) {
        problemas.push(`${onde}: banda precisa de min e max numéricos com 0 < min < max`);
      } else {
        banda = { min, max };
      }
    }

    let lojas: string[] | undefined;
    if (bruto?.lojas !== undefined && bruto.lojas !== null) {
      if (!Array.isArray(bruto.lojas) || bruto.lojas.some((l) => typeof l !== "string")) {
        problemas.push(`${onde}: lojas deve ser lista de ids de loja`);
      } else {
        lojas = bruto.lojas as string[];
      }
    }

    if (problemas.length > 0) continue;

    const item: ItemVigiado = { id, nome, alvo, busca, criterio: { exige, recusa } };
    if (banda) item.banda = banda;
    if (lojas) item.lojas = lojas;
    itens.push(item);
  }

  if (problemas.length > 0) throw new ItensInvalidosError(caminho, problemas);
  if (itens.length === 0) throw new ItensInvalidosError(caminho, ["nenhum item declarado"]);

  return itens;
}

/**
 * Lido a cada coleta, e não uma vez na partida.
 *
 * Custa um `readFileSync` de alguns KB contra uma coleta que leva um minuto —
 * ou seja, nada — e compra uma propriedade que vale muito no `serve`: editar
 * `items.json` passa a valer na próxima coleta, sem reiniciar o servidor.
 */
export function carregarItens(caminho: string): ItemVigiado[] {
  let cru: string;
  try {
    cru = readFileSync(caminho, "utf8");
  } catch (err) {
    throw new ItensInvalidosError(caminho, [`não consegui ler o arquivo (${String(err)})`]);
  }

  let dados: unknown;
  try {
    dados = JSON.parse(cru);
  } catch (err) {
    throw new ItensInvalidosError(caminho, [`JSON inválido (${String(err)})`]);
  }

  return validarItens(dados, caminho);
}
