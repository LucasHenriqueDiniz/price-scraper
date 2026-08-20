/**
 * CONTRATO COMPARTILHADO — mantido idêntico em olx-scraper e dfg-scraper.
 *
 * Este arquivo é copiado, não importado de um pacote. Publicar/linkar um pacote
 * npm entre repos de projeto solo é atrito que só compensa quando o contrato
 * estabiliza. O lado que consome (daily-ingest) valida na entrada, então
 * divergência aparece como erro no `/api/ingest`, não como dado errado no banco.
 *
 * ÚNICA diferença em relação à cópia do olx-scraper: `metrics`. O campo já
 * existe no `scraper-contract.ts` do daily-ingest (foi criado para o coletor de
 * SSL) e é aditivo — os outros dois repos continuam válidos sem tocar em nada.
 * Este scraper produz SÓ métricas: preço é número medido no tempo, não entidade.
 */

export type Direction = "inbound" | "outbound";

export interface ThreadRow {
  externalId: string;
  subject?: string;
  participant?: string;
  entityRef?: string;
  status?: "open" | "answered" | "closed";
  unreadCount?: number;
  lastMessageAt?: string;
  lastDirection?: Direction;
  data?: Record<string, unknown>;
}

export interface MessageRow {
  threadExternalId: string;
  externalId: string;
  direction: Direction;
  senderName?: string;
  body?: string;
  snippet?: string;
  sentAt: string;
  data?: Record<string, unknown>;
}

export interface EntityRow {
  externalId: string;
  kind: string;
  title: string;
  url?: string;
  data?: Record<string, unknown>;
}

export interface TransactionRow {
  externalId: string;
  type: "purchase" | "sale" | "payout" | "refund";
  title?: string;
  amount?: number;
  currency?: string;
  status?: string;
  counterparty?: string;
  entityRef?: string;
  occurredAt?: string;
  data?: Record<string, unknown>;
}

/**
 * `agg` diz ao daily-ingest como consolidar quando a mesma
 * (source, conta, entity, metric, dia) é escrita mais de uma vez.
 *
 * `min` existe por causa DESTE scraper: com `replace`, o registro do dia seria
 * o preço da ÚLTIMA checagem, e uma promoção-relâmpago de três horas sumiria do
 * histórico como se nunca tivesse existido. O menor preço visto no dia é o
 * registro honesto de "quanto isso chegou a custar".
 */
export type Agg = "replace" | "sum" | "max" | "min";

export interface ScrapedMetric {
  entity: string;
  metric: string;
  value: number;
  date?: string;
  agg?: Agg;
  meta?: Record<string, unknown>;
}

export interface ScraperOutput {
  /** Chave granular da capability: "precos.watch". */
  source: string;
  account: string;
  collectedAt: string;
  threads?: ThreadRow[];
  messages?: MessageRow[];
  entities?: EntityRow[];
  transactions?: TransactionRow[];
  metrics?: ScrapedMetric[];
  /** Avisos que não são falha: loja fora do ar, item sem resultado. */
  warnings?: string[];
}

export const CONTRACT_VERSION = 1;

/** Validação mínima: pega erro de mapeamento antes de virar linha ruim no D1. */
export function validate(out: ScraperOutput): string[] {
  const errors: string[] = [];
  if (!out.source.includes(".")) errors.push(`source deve ser "provider.capability": ${out.source}`);
  if (!out.account) errors.push("account vazio");
  if (!out.collectedAt) errors.push("collectedAt vazio");

  for (const m of out.metrics ?? []) {
    if (!m.entity) errors.push("metric sem entity");
    if (!m.metric) errors.push(`metric sem nome (entity ${m.entity})`);
    /*
     * NaN e Infinity passariam por `typeof number` e virariam `null` no
     * JSON.stringify — ou seja, sumiriam em silêncio no meio do caminho.
     * Um preço que não é número é bug de parser, e bug de parser tem que
     * estourar aqui, não virar linha vazia no banco.
     */
    if (!Number.isFinite(m.value)) {
      errors.push(`metric ${m.entity}.${m.metric} com valor não-finito: ${m.value}`);
    }
  }

  const threadIds = new Set((out.threads ?? []).map((t) => t.externalId));
  for (const t of out.threads ?? []) {
    if (!t.externalId) errors.push("thread sem externalId");
  }
  for (const m of out.messages ?? []) {
    if (!m.externalId) errors.push("message sem externalId");
    if (!m.sentAt) errors.push(`message ${m.externalId} sem sentAt`);
    if (out.threads && !threadIds.has(m.threadExternalId)) {
      errors.push(`message ${m.externalId} aponta para thread inexistente ${m.threadExternalId}`);
    }
  }
  for (const t of out.transactions ?? []) {
    if (!t.externalId) errors.push("transaction sem externalId");
  }
  return errors;
}
