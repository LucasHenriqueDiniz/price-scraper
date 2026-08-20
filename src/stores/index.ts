import type { Loja } from "./tipos.js";
import { kabum } from "./kabum.js";
import { fastshop, waz } from "./vtex.js";
import { guerradigital } from "./guerradigital.js";
import { chipart } from "./chipart.js";
import { gkinfostore } from "./gkinfostore.js";
import { amazon } from "./amazon.js";
import { terabyte } from "./terabyte.js";
import { mercadolivre } from "./mercadolivre.js";
import { magalu } from "./magalu.js";
import { pichau } from "./pichau.js";
import { aliexpress, shopee } from "./bloqueadas.js";

/**
 * O único arquivo que muda para acrescentar uma loja.
 *
 * A ordem importa por um motivo prático: as de tier `http` vêm primeiro, e o
 * `collect` só abre o Chrome se sobrar alguma de tier `navegador` para rodar.
 * Numa watchlist que só usa KaBuM e Amazon, nenhuma janela abre.
 *
 * Dentro de cada tier, a ordem é a de prioridade do dono do projeto — as três
 * grandes especializadas (KaBuM, Pichau, Terabyte) primeiro, depois os
 * generalistas de volume, depois as pequenas. A ordem não muda o resultado (o
 * `collect` compara todas e pega a mais barata), mas muda o log, e log em
 * ordem de importância é log que se lê.
 *
 * Seis lojas de `http` contra quatro de `navegador` não é acaso: cada `http` é
 * um `fetch` de meio segundo, cada `navegador` é uma navegação de dezenas de
 * segundos na MESMA janela. Foi por isso que valeu medir antes de escrever —
 * triplicar a cobertura custou uma navegação a mais.
 */
export const LOJAS: Loja[] = [
  // tier http — sem janela, sem custo
  kabum,
  fastshop,
  waz,
  guerradigital,
  chipart,
  gkinfostore,
  // tier navegador — uma sessão do Chrome para todas
  amazon,
  terabyte,
  mercadolivre,
  magalu,
  // desligadas, e declaradas para que o `doctor` saiba dizer por quê
  pichau,
  aliexpress,
  shopee,
];

export function lojaPorId(id: string): Loja | undefined {
  return LOJAS.find((l) => l.id === id);
}

export * from "./tipos.js";
