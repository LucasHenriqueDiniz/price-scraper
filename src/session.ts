import { chromium, type BrowserContext, type Page } from "playwright";
import type { Config } from "./config.js";

/**
 * Mesma escolha de transporte do olx-scraper e do dfg-scraper, e pelo mesmo
 * motivo medido lá: Chrome do sistema COM JANELA, não headless. Terabyte,
 * Magalu e Casas Bahia devolvem 403 para `fetch` mesmo com o conjunto completo
 * de cabeçalhos de navegador; o Mercado Livre devolve a página de tráfego
 * suspeito. Com Chrome de verdade, os três respondem normalmente.
 *
 * Perfil dedicado, nunca o Chrome do dia a dia: o Chrome trava o profile
 * enquanto está aberto, e eu não quero que a coleta das 14h dependa de eu ter
 * fechado o navegador.
 *
 * Diferença em relação aos irmãos: aqui não há login nenhum. Preço de vitrine é
 * público, então não existe sessão para renovar, cookie para semear, nem
 * `exit 3`. Se um dia precisar de login, é sinal de que passei do que este
 * scraper deve fazer.
 */
export interface Session {
  page: Page;
  close(): Promise<void>;
}

export async function openSession(cfg: Config): Promise<Session> {
  const args: string[] = [];
  // Janela fora da tela: isto roda de hora em hora, e um Chrome pulando na
  // frente do que eu estou fazendo 24×/dia é o caminho mais curto para eu
  // desligar o coletor.
  if (cfg.offscreen) args.push("--window-position=-2400,0");

  const context: BrowserContext = await chromium.launchPersistentContext(cfg.profileDir, {
    channel: cfg.browserChannel,
    headless: false,
    /*
     * Sandbox LIGADO. O Playwright o desliga por padrao, e o resultado e
     * `--no-sandbox` na linha de comando -- que o proprio Chrome denuncia num
     * banner amarelo ("Stability and security will suffer").
     *
     * Duas razoes, e a primeira basta: este navegador abre paginas de
     * terceiros com a minha sessao logada dentro. Sandbox e justamente a
     * barreira entre uma pagina hostil e o resto da maquina, e desliga-la para
     * economizar configuracao e trocar seguranca por conveniencia no lugar
     * errado.
     *
     * A segunda: `--no-sandbox` e sinal conhecido de automacao. Nao e disfarce
     * remover -- e parar de anunciar algo que so estava ali por padrao
     * preguicoso de biblioteca. (Medido em 27/08: sozinho nao explica o
     * bloqueio da OLX, ja que o PC roda com a flag e passa.)
     */
    chromiumSandbox: true,
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    viewport: { width: 1440, height: 900 },
    args,
  });

  /*
   * Descarta os cookies do Cloudflare a cada abertura.
   *
   * O perfil ganha os dele na primeira execução e eles envelhecem (`__cf_bm`
   * dura ~30 min). Na execução seguinte o perfil manda cookie vencido e leva
   * 403 — pior do que não mandar nada, porque sem eles o Cloudflare
   * simplesmente emite novos. Descoberto no olx-scraper, custou uma tarde lá.
   */
  await context.clearCookies({ name: /^(cf_clearance|__cf_bm|__cf_ob|_cfuvid|__cflb)$/ });

  const page = context.pages()[0] ?? (await context.newPage());
  return { page, close: () => context.close() };
}
