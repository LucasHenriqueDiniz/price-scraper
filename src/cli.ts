import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadConfig } from "./config.js";
import { validate, type ScraperOutput } from "./contract.js";
import { aceita, coletar, melhorAnuncio } from "./collect.js";
import { combina, type Criterio } from "./match.js";
import { reais } from "./money.js";
import { openSession } from "./session.js";
import { derivar, titulodaUrl, type Proposta } from "./seguir.js";
import { LOJAS, lojaPorId, type Oferta } from "./stores/index.js";
import { carregarItens, validarItens } from "./watchlist.js";
import { serve } from "./serve.js";

const USAGE = `price-scraper

  precos             coleta os preços da watchlist  (JSON no stdout)
  serve              sobe a API em localhost para consulta sob demanda
  doctor             testa cada loja e mostra o melhor preço achado
  itens              valida e lista o items.json
  sonda <loja>       grava o HTML da busca em debug/ para escrever seletor
  lojas              lista as lojas e o estado de cada uma
  seguir <url>       cola o link de um produto e ele vira item vigiado

"seguir" usa o link como SEMENTE: extrai o título, deriva o termo de busca e o
critério, roda a busca nas lojas e propõe o alvo pelo preço real. Mostra e não
grava — use --salvar. Sobrescreva com --busca "<termo>", --alvo <n>, --id <id>.
Link de fora do BR serve (a busca roda nas lojas daqui, em real).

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

/** As strings da proposta viram RegExp, do mesmo jeito que o `watchlist.ts` faz. */
function compilarCriterio(p: Proposta, flags: Map<string, string>): Criterio {
  const bruta = flags.get("busca");
  // Termo dado na mão manda: se a pessoa digitou o termo, o `exige` derivado do
  // título pode não ter nada a ver com ele.
  const exige = bruta && p.modelos.length === 0 ? [`\\b${bruta.split(" ")[0]}\\b`] : p.exige;
  return { exige: exige.map((r) => new RegExp(r)), recusa: p.recusa.map((r) => new RegExp(r)) };
}

/**
 * A busca de UM item, sob demanda, fora da watchlist.
 *
 * Reusa os mesmos adaptadores e o mesmo `combina` da coleta — um `seguir` que
 * julgasse por critério próprio mostraria um preço no cadastro e outro na
 * primeira coleta, que é a divergência que este repo já corrigiu uma vez.
 */
async function buscarItem(
  cfg: ReturnType<typeof loadConfig>,
  item: { busca: string; criterio: Criterio },
  session: Awaited<ReturnType<typeof openSession>> | undefined,
  logar: (m: string) => void,
): Promise<Oferta[]> {
  const ctx = { cfg, log: logar };
  const achados: Oferta[] = [];
  let sess = session;

  for (const loja of LOJAS.filter((l) => l.habilitada)) {
    try {
      let ofertas: Oferta[];
      if (loja.tier === "http") {
        ofertas = await loja.buscar(item.busca, ctx);
      } else {
        sess ??= await openSession(cfg);
        ofertas = await loja.buscar(sess.page, item.busca, ctx);
      }
      const casam = ofertas.filter((o) => combina(o.titulo, item.criterio));
      logar(`  ${loja.id}: ${ofertas.length} resultados, ${casam.length} casam`);
      achados.push(...casam);
    } catch (err) {
      logar(`  ${loja.id}: falhou — ${String(err).slice(0, 70)}`);
    }
  }
  return achados;
}

/**
 * Link colado → item vigiado, com o preço real medido antes de gravar.
 *
 * A ordem dos passos é o desenho: extrair, derivar, BUSCAR, e só então propor
 * o alvo. Propor alvo antes de buscar seria adivinhar; propor depois é ler.
 */
async function seguir(url: string, flags: Map<string, string>): Promise<number> {
  const cfg = loadConfig();
  let titulo = flags.get("titulo") ?? "";
  let session: Awaited<ReturnType<typeof openSession>> | undefined;

  try {
    new URL(url);
  } catch {
    console.error(`não parece uma URL: ${url}`);
    return 1;
  }

  try {
    if (!titulo) {
      log(`abrindo ${new URL(url).host}…`);
      session = await openSession(cfg);
      titulo = await titulodaUrl(session.page, url);
    }
    const p = derivar(titulo);
    const busca = flags.get("busca") ?? p.busca;
    const id = flags.get("id") ?? p.id;

    console.error(`\ntítulo: ${titulo.slice(0, 100)}`);
    console.error(`busca:  "${busca}"${flags.has("busca") ? "  (você mandou)" : ""}`);
    console.error(`exige:  ${p.exige.join("  ")}`);
    if (p.modelos.length === 0) {
      console.error(
        `\n! sem código de modelo no título. O critério caiu em palavras comuns, e isso\n` +
          `  costuma significar PEÇA ÚNICA (um usado, um item de brechó), onde buscar em\n` +
          `  nove lojas não é a ferramenta certa. Veja abaixo se casou com algo real.`,
      );
    }

    // A mesma máquina da coleta, com banda folgada: aqui eu ainda não sei o
    // preço, e uma banda estreita esconderia justamente o que quero descobrir.
    const item = {
      id, nome: flags.get("nome") ?? p.nome, alvo: 1,
      busca, criterio: compilarCriterio(p, flags), banda: { min: 0, max: Infinity },
    };

    log(`\nbuscando "${busca}" nas lojas…`);
    const achados = await buscarItem(cfg, item, session, log);

    if (achados.length === 0) {
      console.error(
        `\nnenhuma loja tem isso. NÃO cadastrei — um item que não casa com nada\n` +
          `nunca vai medir preço, e viraria uma linha morta no items.json.\n` +
          `Se o produto existe aqui com outro nome, tente: seguir "${url}" --busca "<termo>"`,
      );
      return 1;
    }

    const precos = achados.map((a) => a.preco).sort((x, y) => x - y);
    const menor = precos[0] ?? 0;
    const mediana = precos[Math.floor(precos.length / 2)] ?? menor;
    /*
     * Alvo = 5% abaixo do menor preço de hoje.
     *
     * O `alvo` é, por definição, "a linha em que eu compraria" — decisão de
     * pessoa, não de código. O que dá para calcular é um PONTO DE PARTIDA
     * honesto: 5% abaixo do melhor de hoje significa "me avise quando ficar
     * de verdade mais barato", e não dispara no instante do cadastro (que é o
     * que aconteceria com alvo igual ao preço atual).
     */
    const alvo = Number(flags.get("alvo") ?? Math.floor((menor * 0.95) / 10) * 10);

    console.error(`\n${achados.length} anúncios casaram, em ${new Set(achados.map((a) => a.loja)).size} loja(s):`);
    for (const a of achados.slice(0, 6)) {
      console.error(`  ${reais(a.preco).padStart(12)}  ${a.loja.padEnd(14)} ${a.titulo.slice(0, 58)}`);
    }
    console.error(
      `\nmenor ${reais(menor)} · mediana ${reais(mediana)} · maior ${reais(precos[precos.length - 1] ?? 0)}`,
    );
    console.error(`alvo proposto: ${reais(alvo)}${flags.has("alvo") ? "  (você mandou)" : "  (5% abaixo do menor)"}`);

    const entrada = {
      id, nome: item.nome, alvo, busca,
      exige: flags.get("busca") && p.modelos.length === 0 ? [`\\b${busca.split(" ")[0]}\\b`] : p.exige,
      recusa: p.recusa,
    };

    if (!flags.has("salvar")) {
      console.error(`\n--- para gravar, repita com --salvar. Ficaria assim: ---`);
      console.log(JSON.stringify(entrada, null, 2));
      return 0;
    }

    const caminho = cfg.itensPath;
    const atual = JSON.parse(readFileSync(caminho, "utf8")) as { itens: unknown[] };
    if ((atual.itens as Array<{ id?: string }>).some((i) => i.id === id)) {
      console.error(`\njá existe um item com id "${id}". Use --id <outro> para não sobrescrever histórico.`);
      return 1;
    }
    atual.itens.push(entrada);
    // Valida o arquivo INTEIRO antes de gravar: melhor recusar agora do que
    // deixar a próxima coleta descobrir que o items.json quebrou.
    validarItens(atual, caminho);
    writeFileSync(caminho, JSON.stringify(atual, null, 2) + "\n");
    console.error(`\ngravado em ${caminho} como "${id}".`);
    return 0;
  } finally {
    await session?.close();
  }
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

  if (command === "seguir") {
    const url = args[1];
    if (!url) {
      console.error('seguir precisa da URL. Ex.: seguir "https://www.amazon.com.br/dp/B0C3T4MFMM"');
      process.exit(1);
    }
    /*
     * `--flag valor`, e `--salvar` sem valor.
     *
     * Parser à mão porque são cinco flags e o repo não tem dependência de
     * runtime — não é aqui que isso vai mudar por causa de um `yargs`.
     */
    const flags = new Map<string, string>();
    for (let i = 2; i < args.length; i++) {
      const a = args[i];
      if (!a?.startsWith("--")) continue;
      const nome = a.slice(2);
      const prox = args[i + 1];
      if (prox && !prox.startsWith("--")) {
        flags.set(nome, prox);
        i++;
      } else {
        flags.set(nome, "");
      }
    }
    process.exit(await seguir(url, flags));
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
