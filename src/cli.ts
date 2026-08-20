import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadConfig } from "./config.js";
import { validate, type ScraperOutput } from "./contract.js";
import { aceita, coletar, melhorAnuncio } from "./collect.js";
import { reais } from "./money.js";
import { openSession } from "./session.js";
import { LOJAS, lojaPorId } from "./stores/index.js";
import { carregarItens } from "./watchlist.js";
import { serve } from "./serve.js";

const USAGE = `price-scraper

  precos             coleta os preços da watchlist  (JSON no stdout)
  serve              sobe a API em localhost para consulta sob demanda
  doctor             testa cada loja e mostra o melhor preço achado
  itens              valida e lista o items.json
  sonda <loja>       grava o HTML da busca em debug/ para escrever seletor
  lojas              lista as lojas e o estado de cada uma

Lojas de tier "navegador" abrem uma janela do Chrome: headless é recusado por
WAF (ver src/session.ts). JSON no stdout, logs no stderr.`;

/** Log vai para stderr SEMPRE: stdout é do contrato e mais nada. */
function log(msg: string): void {
  console.error(msg);
}

function emit(out: ScraperOutput): void {
  const errors = validate(out);
  if (errors.length > 0) {
    console.error(`contrato violado:\n  ${errors.join("\n  ")}`);
    process.exit(2);
  }
  for (const w of out.warnings ?? []) console.error(`aviso: ${w}`);
  process.stdout.write(JSON.stringify(out, null, 2) + "\n");
}

async function doctor(): Promise<number> {
  const cfg = loadConfig();
  const item = carregarItens(cfg.itensPath)[0];
  if (!item) {
    console.error("watchlist vazia: nada para testar");
    return 1;
  }
  console.error(`testando com "${item.busca}" (${item.nome})\n`);

  const ctx = { cfg, log };
  let vivas = 0;
  let session: Awaited<ReturnType<typeof openSession>> | undefined;

  try {
    for (const loja of LOJAS) {
      if (!loja.habilitada) {
        console.error(`  — ${loja.nome}: desligada (${loja.motivo ?? "sem motivo"})`);
        continue;
      }
      try {
        let ofertas;
        if (loja.tier === "http") {
          ofertas = await loja.buscar(item.busca, ctx);
        } else {
          session ??= await openSession(cfg);
          ofertas = await loja.buscar(session.page, item.busca, ctx);
        }
        const casaram = ofertas.filter((o) => aceita(item, o));
        // `melhorAnuncio` e não um `reduce` local: um diagnóstico que escolhe a
        // oferta por critério próprio mente justamente quando você o consulta
        // para conferir a coleta. Ele prefere estoque, como a coleta.
        const melhor = casaram.length ? melhorAnuncio(casaram).melhor : null;
        vivas++;
        console.error(
          `  ok ${loja.nome}: ${ofertas.length} resultados, ${casaram.length} são o item` +
            (melhor
              ? ` — melhor ${reais(melhor.preco)}${melhor.disponivel ? "" : " (sem estoque)"}`
              : ""),
        );
      } catch (err) {
        console.error(`  XX ${loja.nome}: ${String(err)}`);
      }
    }
  } finally {
    await session?.close();
  }

  console.error(`\n${vivas} loja(s) respondendo`);
  return vivas > 0 ? 0 : 1;
}

async function sonda(id: string, termo: string): Promise<number> {
  const cfg = loadConfig();
  const loja = lojaPorId(id);
  if (!loja) {
    console.error(`loja desconhecida: ${id}. Conhecidas: ${LOJAS.map((l) => l.id).join(", ")}`);
    return 1;
  }

  mkdirSync(cfg.debugDir, { recursive: true });
  const url = loja.urlBusca(termo);

  if (loja.tier === "http") {
    const res = await fetch(url, { headers: { "user-agent": "price-scraper/0.1 (sonda)" } });
    const corpo = await res.text();
    const destino = resolve(cfg.debugDir, `${loja.id}.txt`);
    writeFileSync(destino, corpo);
    console.error(`HTTP ${res.status} · ${corpo.length} bytes · ${destino}`);
    return res.ok ? 0 : 1;
  }

  const session = await openSession(cfg);
  try {
    const res = await session.page.goto(url, { waitUntil: "domcontentloaded", timeout: 45_000 });
    await session.page.waitForTimeout(cfg.esperaMs);
    const html = await session.page.content();
    const destino = resolve(cfg.debugDir, `${loja.id}.html`);
    writeFileSync(destino, html);
    console.error(
      `HTTP ${res?.status()} · "${await session.page.title()}" · ${html.length} bytes · ${destino}`,
    );
    return 0;
  } finally {
    await session.close();
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const command = args[0] ?? "precos";

  if (command === "help" || command === "--help") {
    console.log(USAGE);
    return;
  }

  if (command === "lojas") {
    for (const l of LOJAS) {
      console.log(
        `${l.habilitada ? "on " : "off"} ${l.id.padEnd(14)} ${l.tier.padEnd(10)} ${l.nome}` +
          (l.habilitada ? "" : ` — ${l.motivo ?? ""}`),
      );
    }
    return;
  }

  if (command === "itens") {
    // Validar sem coletar. Existe porque `items.json` é dado e não código: o
    // compilador não olha mais para ele, então precisa haver um jeito de saber
    // que está certo que não seja esperar a coleta das 9h15 falhar.
    const cfg = loadConfig();
    const itens = carregarItens(cfg.itensPath);
    console.log(`${cfg.itensPath}: ${itens.length} item(ns) válido(s)\n`);
    for (const i of itens) {
      console.log(`${i.id}  ${i.nome}`);
      console.log(`   alvo ${reais(i.alvo)} · busca "${i.busca}"`);
      console.log(`   exige  ${i.criterio.exige.map(String).join("  ")}`);
      console.log(`   recusa ${i.criterio.recusa.map(String).join("  ")}`);
      const b = i.banda ?? { min: 0.5, max: 2.5 };
      console.log(
        `   banda ${reais(i.alvo * b.min)} a ${reais(i.alvo * b.max)}` +
          (i.lojas ? ` · só em: ${i.lojas.join(", ")}` : ""),
      );
    }
    return;
  }

  if (command === "doctor") {
    process.exit(await doctor());
  }

  if (command === "serve") {
    await serve(loadConfig({ servidor: true }));
    return; // O servidor segura o processo; só sai por SIGINT.
  }

  if (command === "sonda") {
    const id = args[1];
    if (!id) {
      console.error("sonda precisa do id da loja. Ex.: sonda terabyte");
      process.exit(1);
    }
    const cfg = loadConfig();
    const termo = args[2] ?? carregarItens(cfg.itensPath)[0]?.busca ?? "ryzen 7 5700x";
    process.exit(await sonda(id, termo));
  }

  if (command !== "precos") {
    console.error(`comando desconhecido: ${command}\n`);
    console.log(USAGE);
    process.exit(1);
  }

  const cfg = loadConfig();
  emit(await coletar(cfg, log));
}

main().catch((err) => {
  /*
   * Saída 1 e mensagem no stderr: é assim que o agent do daily-ingest
   * distingue falha de coleta vazia e emite `capability.failed`. Sem isso, o
   * coletor quebrado viraria silêncio — e silêncio é indistinguível de "os
   * preços não mudaram".
   *
   * Erro de `items.json` sai SEM stack: a pilha é sobre o meu carregador, e
   * quem está lendo errou uma vírgula num arquivo de dados. Mostrar 8 linhas
   * de `node:internal` para dizer "faltou o nome no item 0" é esconder a
   * resposta atrás do ruído.
   */
  const arquivoDeItens = err instanceof Error && err.name === "ItensInvalidosError";
  console.error(
    arquivoDeItens ? err.message : String(err instanceof Error ? err.stack ?? err.message : err),
  );
  process.exit(1);
});
