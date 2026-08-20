import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import type { Config } from "./config.js";
import type { ScraperOutput } from "./contract.js";
import { coletar, resumir, type ItemResumo } from "./collect.js";

/**
 * A segunda porta do mesmo núcleo: HTTP em localhost para consulta SOB DEMANDA.
 *
 * A primeira porta (a CLI) continua sendo o caminho da ingestão, e isso não é
 * detalhe de organização. O agent do daily-ingest dá spawn na CLI e olha o
 * código de saída — é assim que `capability.failed` aparece no painel quando o
 * coletor quebra. Um serviço que responde 200 com lista vazia porque o Chrome
 * morreu seria exatamente a falha silenciosa que o projeto inteiro evita.
 *
 * Aqui a pergunta é outra: "quanto custa agora?", vinda de um botão, do
 * wallpaper ou de um `curl`. Para essa pergunta, um minuto de espera é
 * inaceitável — daí o cache.
 */

interface Estado {
  at: string | null;
  out: ScraperOutput | null;
  resumo: ItemResumo[];
  /** Coleta em andamento. Existe para não abrir três Chromes ao mesmo tempo. */
  emCurso: Promise<void> | null;
  ultimoErro: string | null;
}

interface CachePersistido {
  at: string;
  out: ScraperOutput;
}

function log(msg: string): void {
  console.error(`[serve] ${msg}`);
}

function carregarCache(cfg: Config, estado: Estado): void {
  if (!existsSync(cfg.cachePath)) return;
  try {
    const c = JSON.parse(readFileSync(cfg.cachePath, "utf8")) as CachePersistido;
    estado.at = c.at;
    estado.out = c.out;
    estado.resumo = resumir(c.out);
    log(`cache em disco de ${c.at} (${estado.resumo.length} itens)`);
  } catch {
    // Cache corrompido não pode impedir o servidor de subir: ele é conveniência,
    // não fonte de verdade. A primeira coleta reescreve.
    log("cache em disco ilegível, ignorando");
  }
}

function idadeMs(estado: Estado): number {
  return estado.at ? Date.now() - new Date(estado.at).getTime() : Infinity;
}

/**
 * Uma coleta por vez, sempre.
 *
 * Sem isto, dois cliques no botão viram dois Chromes disputando o mesmo perfil
 * e duas rodadas de visitas às mesmas lojas no mesmo minuto — que é justamente
 * o padrão de acesso que faz a Amazon começar a servir página vazia.
 */
function coletarUmaVez(cfg: Config, estado: Estado): Promise<void> {
  if (estado.emCurso) return estado.emCurso;

  const tarefa = (async () => {
    const inicio = Date.now();
    try {
      const out = await coletar(cfg, (m) => log(m));
      estado.at = new Date().toISOString();
      estado.out = out;
      estado.resumo = resumir(out);
      estado.ultimoErro = null;
      try {
        writeFileSync(cfg.cachePath, JSON.stringify({ at: estado.at, out }, null, 2));
      } catch (err) {
        log(`não consegui gravar o cache: ${String(err)}`);
      }
      log(`coleta ok em ${((Date.now() - inicio) / 1000).toFixed(1)}s`);
    } catch (err) {
      // O erro fica GUARDADO e visível no /health em vez de derrubar o
      // servidor. Preço velho com erro declarado é melhor que servidor morto.
      estado.ultimoErro = String(err);
      log(`coleta FALHOU: ${String(err)}`);
    } finally {
      estado.emCurso = null;
    }
  })();

  estado.emCurso = tarefa;
  return tarefa;
}

function json(res: ServerResponse, status: number, corpo: unknown): void {
  const texto = JSON.stringify(corpo, null, 2);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(texto);
}

function autorizado(cfg: Config, req: IncomingMessage): boolean {
  if (!cfg.token) return true;
  const h = req.headers.authorization ?? "";
  return h.startsWith("Bearer ") && h.slice(7).trim() === cfg.token;
}

function corpoDeLeitura(estado: Estado, cfg: Config): Record<string, unknown> {
  const idade = idadeMs(estado);
  return {
    at: estado.at,
    idadeMs: Number.isFinite(idade) ? idade : null,
    fresco: idade < cfg.cacheMs,
    coletando: estado.emCurso !== null,
    ultimoErro: estado.ultimoErro,
    itens: estado.resumo,
    warnings: estado.out?.warnings ?? [],
  };
}

export async function serve(cfg: Config): Promise<void> {
  const estado: Estado = { at: null, out: null, resumo: [], emCurso: null, ultimoErro: null };
  carregarCache(cfg, estado);

  const servidor = createServer((req, res) => {
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${cfg.porta}`);
    const rota = url.pathname.replace(/\/+$/, "") || "/";

    if (!autorizado(cfg, req)) return json(res, 401, { erro: "token inválido" });

    if (rota === "/health") {
      return json(res, 200, {
        ok: true,
        at: estado.at,
        idadeMs: Number.isFinite(idadeMs(estado)) ? idadeMs(estado) : null,
        coletando: estado.emCurso !== null,
        ultimoErro: estado.ultimoErro,
        itens: estado.resumo.length,
        itensPath: cfg.itensPath,
      });
    }

    if (rota === "/precos" && req.method === "GET") {
      /*
       * Stale-while-revalidate: responde JÁ com o que tem e, se estiver velho,
       * dispara a atualização por trás.
       *
       * É o que substitui a ideia de manter o Chrome aberto o tempo todo. O
       * navegador quente economizaria ~3s de partida numa coleta de ~1 min;
       * isto economiza o minuto inteiro, sem processo pendurado consumindo
       * memória e sem travar o perfil.
       */
      if (idadeMs(estado) >= cfg.cacheMs) void coletarUmaVez(cfg, estado);
      return json(res, 200, corpoDeLeitura(estado, cfg));
    }

    if (rota.startsWith("/precos/") && req.method === "GET") {
      const id = decodeURIComponent(rota.slice("/precos/".length));
      const item = estado.resumo.find((r) => r.id === id);
      if (idadeMs(estado) >= cfg.cacheMs) void coletarUmaVez(cfg, estado);
      if (!item) return json(res, 404, { erro: `item "${id}" não está no cache`, at: estado.at });
      return json(res, 200, { at: estado.at, fresco: idadeMs(estado) < cfg.cacheMs, item });
    }

    if (rota === "/precos/refresh" && req.method === "POST") {
      const esperar = url.searchParams.get("wait") !== "0";
      const tarefa = coletarUmaVez(cfg, estado);
      if (!esperar) return json(res, 202, { coletando: true, at: estado.at });
      return void tarefa.then(() => {
        json(res, estado.ultimoErro ? 502 : 200, corpoDeLeitura(estado, cfg));
      });
    }

    return json(res, 404, {
      erro: "rota desconhecida",
      rotas: ["GET /health", "GET /precos", "GET /precos/:id", "POST /precos/refresh"],
    });
  });

  await new Promise<void>((pronto) => {
    /*
     * 127.0.0.1 explícito, e não `0.0.0.0`.
     *
     * Este endpoint ABRE UM NAVEGADOR quando chamado. Expor isso na rede local
     * seria entregar a qualquer aparelho do wi-fi um jeito de fazer esta
     * máquina visitar sites. O `bind` é a fronteira de segurança aqui; o
     * `PRECOS_TOKEN` é para quando ele for publicado por um túnel.
     */
    servidor.listen(cfg.porta, "127.0.0.1", () => {
      log(`ouvindo em http://127.0.0.1:${cfg.porta} · cache ${cfg.cacheMs / 60_000} min`);
      if (!cfg.token) log("sem PRECOS_TOKEN: protegido só pelo bind em localhost");
      pronto();
    });
  });

  const encerrar = (): void => {
    log("encerrando");
    servidor.close(() => process.exit(0));
  };
  process.on("SIGINT", encerrar);
  process.on("SIGTERM", encerrar);
}
