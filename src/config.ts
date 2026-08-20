import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

/** Mesmo carregador de .env dos repos irmãos: sem dependência para ler 4 linhas. */
function loadEnvFile(path = resolve(process.cwd(), ".env")): void {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}

export interface Config {
  account: string;
  profileDir: string;
  browserChannel: "chrome" | "msedge";
  offscreen: boolean;
  /** Segundos de espera depois do DOM pronto, para o preço entrar via JS. */
  esperaMs: number;
  debugDir: string;
  /** De onde vêm os itens vigiados. */
  itensPath: string;
  /** Só para o `serve`. */
  porta: number;
  cacheMs: number;
  cachePath: string;
  /** Se definido, o `serve` exige `Authorization: Bearer`. */
  token: string | null;
}

export interface LoadOptions {
  /**
   * Perfil separado para o servidor.
   *
   * `launchPersistentContext` TRAVA o diretório do perfil enquanto o navegador
   * está aberto. Se o `serve` usasse `./profile`, a coleta agendada das 9h15 —
   * que o agent do daily-ingest dispara como processo à parte — não conseguiria
   * abrir o mesmo perfil e a INGESTÃO quebraria. Dois perfis custam alguns MB e
   * eliminam a classe inteira de problema.
   */
  servidor?: boolean;
}

export function loadConfig(opts: LoadOptions = {}): Config {
  loadEnvFile();
  const base = resolve(process.cwd(), process.env["PRECOS_PROFILE_DIR"] ?? "./profile");
  return {
    account: process.env["PRECOS_ACCOUNT"] ?? "precos:default",
    profileDir: opts.servidor ? `${base}-serve` : base,
    browserChannel: process.env["PRECOS_BROWSER"] === "msedge" ? "msedge" : "chrome",
    // Ligado por padrão, ao contrário dos repos irmãos: este roda de hora em
    // hora, e uma janela do Chrome pulando na frente do que eu estou fazendo
    // 24 vezes por dia é o tipo de coisa que faz a pessoa desligar o coletor.
    offscreen: process.env["PRECOS_OFFSCREEN"] !== "0",
    esperaMs: Number(process.env["PRECOS_ESPERA_MS"] ?? 6000),
    debugDir: resolve(process.cwd(), "debug"),
    itensPath: resolve(process.cwd(), process.env["PRECOS_ITENS"] ?? "./items.json"),
    // Vizinha da 37821, que o agent do daily-ingest já usa para o `/open`.
    porta: Number(process.env["PRECOS_PORTA"] ?? 37822),
    /*
     * 10 minutos. Não é para economizar CPU: é para um botão na tela não virar
     * martelo na loja. A Amazon já mostrou que responde a rajada servindo
     * página vazia com status 200 — o pior modo de falha possível, porque
     * parece sucesso.
     */
    cacheMs: Number(process.env["PRECOS_CACHE_MS"] ?? 10 * 60_000),
    cachePath: resolve(process.cwd(), ".precos-cache.json"),
    token: process.env["PRECOS_TOKEN"] || null,
  };
}
