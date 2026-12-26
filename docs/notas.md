# Notas do price-scraper

Como cada loja responde, o que cada medição ensinou e todos os comandos. A apresentação do projeto está no [README](../README.md).

Vigia o preço do que eu quero comprar e cospe métrica no contrato do
daily-ingest. Repo separado pelo mesmo motivo do
`olx-scraper` e do `dfg-scraper`: ele abre um Chrome, e o Worker não abre.

Ele **não decide** se um preço é bom. Mede e entrega números; quem julga é o
processor do outro lado, com o alvo que está na watchlist. É a mesma divisão de
sempre — coletor coleta, processor julga.

```bash
npm install
```

```bash
npm start -- doctor
```

## Comandos

| Comando | O quê |
|---|---|
| `precos` | coleta a watchlist inteira · JSON no stdout, log no stderr |
| `serve` | sobe a API em localhost para consulta sob demanda |
| `doctor` | testa cada loja e mostra o melhor preço achado |
| `itens` | valida e lista o `items.json` sem coletar nada |
| `sonda <loja>` | grava o HTML da busca em `debug/` para escrever seletor |
| `lojas` | lista as lojas e o estado de cada uma |
| `seguir <url>` | cola o link de um produto e ele vira item vigiado |

## `seguir`: o link é semente, não alvo

```bash
npm start -- seguir "https://www.amazon.com.br/dp/B0C3T4MFMM"
```

Escrever `exige`/`recusa` na mão é a parte chata de cadastrar um item. Isto
troca por colar um link:

1. abre a página e extrai o **título**
2. deriva `busca`, `exige` e `id` dos tokens de modelo
3. **roda a busca nas nove lojas**
4. propõe o `alvo` a partir do preço real que voltou

Mostra e **não grava** — só com `--salvar`. Sobrescreva o que quiser com
`--busca "<termo>"`, `--alvo <n>`, `--id <id>`.

**A URL não fica guardada, e isso é o ponto.** Ela serve para descobrir de que
produto se trata; depois o monitoramento continua sendo por busca, como o resto
do repo. Consequência boa: um link da **amazon.com** (EUA) funciona como semente
de um item vigiado no Brasil — vira "rtx 5080" e o preço medido é em real, na
KaBuM.

Três coisas que a medição de 20/08/2026 ensinou:

- **O preço NÃO sai da página, sai da busca.** Na página do ASUS ROG Astral RTX
  5080, os primeiros preços do HTML são `212.99 · 212.99 · 16.99` — acessórios e
  "comprados juntos", nenhum a placa, que custa mais de mil dólares. Um extrator
  genérico envenenaria o alvo na criação. Tirar o alvo da busca dá nove lojas em
  vez de uma e, de quebra, prova que o critério derivado casa com algo real.
- **Uma vizinha do modelo, não duas.** Com duas, o título da ASUS virava
  `"astral rtx 5080"` — e o `astral`, que é linha de um fabricante só, fez a
  KaBuM devolver 1 resultado e a Fast Shop nenhum. Termo mais estreito não
  melhora a busca: ele deixa de achar em metade das lojas. A exceção é número
  solto (`ryzen 7 5700x`), onde a vizinha imediata sozinha não diz nada.
- **Título de loja é recusado.** A página de produto da KaBuM devolve
  "KaBuM! | Maior E-commerce…" no `<title>`, e o Mercado Livre bloqueado devolve
  "Mercado Libre". Aceitar isso cadastraria uma busca por "maior ecommerce de
  tecnologia": item criado, zero resultado, para sempre.

E **peça única não serve**. Uma bolsa Chanel pre-loved é um anúncio só no mundo;
buscar em nove lojas não acha "aquela" bolsa. O comando detecta que o título não
tem código de modelo, avisa, e se nada casar **recusa cadastrar** em vez de
deixar uma linha morta no `items.json`.

## Duas portas, um núcleo

`coletar()` é o núcleo. Em cima dele há duas entradas, e a diferença entre
elas é de propósito, não de gosto:

- **`precos` (CLI)** é o caminho da **ingestão**. O agent do daily-ingest dá
  spawn nela e olha o código de saída — é assim que `capability.failed` aparece
  no painel quando o coletor quebra.
- **`serve` (HTTP)** é o caminho da **consulta**: botão, wallpaper, `curl`,
  celular pelo túnel.

Não mova a ingestão para o HTTP. Um serviço que responde `200` com lista vazia
porque o Chrome morreu é exatamente a falha silenciosa que este projeto evita
em todo lugar.

## Lojas

Medido em 17–18/08/2026, deste IP residencial, com o Ryzen 7 5700X de cobaia.
A lista é de **peças de PC com volume, estoque e concorrência de preço** — não
de lojas que por acaso vendem informática.

Nove ligadas, e só **quatro** delas custam navegador:

| Loja | Tier | Fonte | Nota da medição |
|---|---|---|---|
| KaBuM! | `http` | `servicespub.prod.api.aws.grupokabum.com.br/catalog/v2/products?query=` | JSON público. A mais limpa de todas |
| Fast Shop | `http` | VTEX `/api/catalog_system/pub/products/search?ft=` | tem o item em estoque, a R$ 1.375 — não ganha dos marketplaces, mas é a mais barata do tier `http` que não é KaBuM |
| WAZ | `http` | VTEX, mesma API | responde bem, mas quase nunca tem o item — loja de cobertura |
| Guerra Digital | `http` | JSON-LD da página de busca (Nuvemshop) | publica `inventoryLevel`, então o estoque vem do próprio site |
| GK Infostore | `http` | `data-sell-price` no card (LojaIntegrada) | volume pequeno, preço às vezes agressivo |
| Amazon.com.br | `navegador` | `amazon.com.br/s?k=` | ver abaixo |
| Terabyte | `navegador` | `terabyteshop.com.br/busca?str=` | 403 no `fetch`; com Chrome, `data-tss-price` no card |
| Mercado Livre | `navegador` | `lista.mercadolivre.com.br/<termo-com-hifens>` | API pública fechada (403); a lista responde ao Chrome |
| Magazine Luiza | `navegador` | `__NEXT_DATA__` da página de busca | 403 no `fetch`, 200 no Chrome. `bestPrice` já é o Pix. Racionou depois — ver abaixo |

E quatro desligadas — **declaradas**, não omitidas, para que `npm start -- lojas`
saiba dizer por quê:

| Loja | Por que está desligada |
|---|---|
| Pichau | site em manutenção nos dias da medição. O adaptador (JSON-LD) está pronto; falta a loja voltar |
| Chipart | a busca **ignora o termo**: três buscas diferentes devolveram os mesmos 24 produtos e o mesmo `total_encontrado: 3342`. O parser funciona; a rota de busca real deve ser outra |
| AliExpress | CAPTCHA (`/_____tmd_____/punish`) |
| Shopee | muro de verificação (`/verify/traffic/error`) |

As duas últimas são a política deste repo funcionando: bloqueou, a loja desliga
com motivo — não vira escalada. Chipart é a mesma ideia por outro ângulo: uma
loja cuja busca devolve sempre a mesma vitrine só contribuiria ruído, todo dia,
em silêncio.

Seis dessas lojas dividem três parsers, e isso não é economia de digitação — é
ter **um** lugar para consertar quando a plataforma mudar de formato, em vez de
descobrir a mudança loja por loja:

| Parser | Quem usa |
|---|---|
| `vtex.ts` | Fast Shop, WAZ |
| `jsonld.ts` | Guerra Digital, Pichau |
| `next-data.ts` | Magazine Luiza, Chipart |

**Nenhuma URL de produto é cadastrada.** Cada item da watchlist tem um *termo
de busca*, e o adaptador percorre a página de resultados. É o que faz uma
promoção nova aparecer: um link fixo só saberia o preço do anúncio que eu
salvei, e o preço bom quase sempre está em outro anúncio.

O preço que sai daí anda sempre acompanhado de **para onde ir ver**:

| Campo | O quê | Quando serve |
|---|---|---|
| `url` | o anúncio | o clique normal — abre a oferta |
| `urlBusca` | a busca naquela loja | quando o anúncio sai do ar |

Os dois existem porque link de anúncio é perecível e o alerta vive 24h: a
promoção acaba, o vendedor tira do ar, o marketplace recicla a URL. Um alerta
cujo único link dá 404 é pior que um alerta sem link — gasta o clique. No
daily-ingest, o toast de `price.target_hit` abre esse endereço direto.

Correções que essa parte exigiu:

- O `href` do card patrocinado do Mercado Livre é um **contador de cliques** de
  1,4 KB. Tirar a query dele — o que faz sentido num link normal — produz link
  morto. O destino vem cifrado, mas o id do anúncio viaja em claro ao lado, e
  `produto.mercadolivre.com.br/MLB-<id>` chega na mesma página com 50
  caracteres. Verificado: rastreador e reconstruída caem no mesmo produto.
- A KaBuM tem `paginaBusca` própria porque o `urlBusca` dela é **endpoint de
  API**. Sem isso, o link de reserva entregaria um blob de JSON a quem clicou
  querendo ver a promoção.
- A Fast Shop tem `paginaBusca: null`, que é uma **terceira** resposta e não um
  esquecimento: a API responde, mas seis caminhos plausíveis de busca
  (`/busca?q=`, `/pesquisa?q=`, `/search?q=`, `/<termo>?map=ft`…) deram 404
  enquanto home e produto davam 200. Não é bloqueio, é rota que não descobri.
  Sem o `null`, o campo ausente cairia no `urlBusca` — ou seja, na API — e o
  alerta ofereceria de novo um link que devolve JSON. Alerta sem reserva é
  melhor que reserva quebrada.

**Amazon**: as primeiras chamadas por `fetch` funcionaram (200, 48 resultados).
Depois de meia dúzia de requisições no mesmo intervalo, ela passou a devolver
**200 com uma página de 2 KB** contendo só um `triggerInterstitialChallenge()`.
O modo de falha dela não é 403 nem captcha visível — é sucesso vazio. Por isso
ela foi para o tier de navegador e por isso o adaptador **estoura** quando
extrai zero: sucesso vazio que vira lista vazia é o coletor mentindo que está
saudável.

**Magalu**: no mesmo dia em que entrou, começou a devolver 403 **também no
Chrome** — página de 1,2 KB do bot manager da Akamai, com o texto "tente
novamente em 1 minuto". É limitador de ritmo, não muro de verificação, e o
ritmo que a irritou foi o do desenvolvimento (meia dúzia de visitas numa tarde),
não o do agendamento. Fica ligada: o adaptador estoura no 403, o que vira aviso
visível na coleta. Se o 403 persistir nos horários agendados por vários dias,
vira desligada com motivo — como a Shopee.

Nenhum contorno de anti-bot aqui: é o mesmo Chrome, com janela, que uma pessoa
usaria, três vezes por dia. Loja que bloquear de verdade vira loja desligada com
motivo declarado, não vira escalada de agressividade.

## A API (`serve`)

```bash
npm start -- serve
```

| Rota | O quê |
|---|---|
| `GET /health` | Chrome vivo? última coleta quando? erro qual? |
| `GET /precos` | tudo, do cache |
| `GET /precos/:id` | um item |
| `POST /precos/refresh` | coleta agora (`?wait=0` devolve 202 na hora) |

**Leitura é instantânea, sempre.** O `GET` responde com o cache e, se ele
estiver velho, dispara a atualização por trás (*stale-while-revalidate*). É o
que substitui a ideia de deixar o Chrome aberto o tempo todo: o navegador
quente economizaria ~3s de partida numa coleta de ~1 min, enquanto isto
economiza o minuto inteiro — sem processo pendurado comendo memória.

Três coisas que não são detalhe:

- **Cache de 10 min.** Sem ele, um botão na tela vira martelo na loja. A Amazon
  já provou que reage a rajada servindo página vazia com status 200.
- **Uma coleta por vez.** Dois cliques no botão não podem virar dois Chromes
  disputando o mesmo perfil.
- **Perfil separado** (`profile-serve/`). `launchPersistentContext` **trava** o
  diretório do perfil; se o `serve` segurasse `./profile`, a coleta agendada das
  9h15 não conseguiria abrir o navegador e a **ingestão quebraria**.

Ele escuta em `127.0.0.1` e só. Este endpoint abre um navegador quando chamado —
expor isso na rede local seria dar a qualquer aparelho do wi-fi um jeito de
fazer esta máquina visitar sites. Para publicar por túnel, defina
`PRECOS_TOKEN` e ele passa a exigir `Authorization: Bearer`.

## Watchlist (`items.json`)

Dado, não código — dá para editar sem recompilar, e o `serve` relê a cada
coleta (não precisa reiniciar).

```json
{
  "id": "ryzen-5700x",
  "nome": "AMD Ryzen 7 5700X",
  "alvo": 1150,
  "busca": "ryzen 7 5700x",
  "exige":  ["\\b5700\\s?x\\b"],
  "recusa": ["kit\\b|combo\\b"],
  "banda":  { "min": 0.5, "max": 2.5 }
}
```

`id` vira a chave do histórico no daily-ingest — **renomear quebra a série em
duas**, e a comparação com a média dos 7 dias passa a comparar com o vazio.

Os padrões são regex em string, aplicados ao título **já normalizado**
(minúsculo, sem acento) — não use flag `i`, e dobre a barra invertida.

O compilador não olha mais para esse arquivo, então o carregador olha:
`npm start -- itens` valida e lista. Erro em qualquer item **recusa o arquivo
inteiro**, com item e campo na mensagem. Recusar tudo é deliberado — ignorar o
item inválido significaria parar de vigiar uma coisa sem nunca dizer que parou.

### Os dois filtros, e por que os dois são necessários

Buscar "ryzen 7 5700x" devolve, em **todas** as lojas, coisas que não são o
processador: o 5700 sem X, o 5700G, "PC Gamer com Ryzen 7 5700X" por R$ 8.000,
um "PC Para IA" por R$ 6.529 e uma "Caixa Vazia Amd Cpu Ryzen 7 5700x Adesivo
Blister Manual" por R$ 19.

- `criterio` pega o que se repete (kit, combo, PC montado, caixa vazia).
- A **banda de plausibilidade** (0,5× a 2,5× do alvo) pega o resto. Enumerar o
  que recusar é corrida que não se ganha; o preço em si é o sinal que sobra.

Sem os dois, o "melhor preço do dia" seria o da caixa vazia — e o alerta de
promoção dispararia todo dia, para sempre.

## Métricas que ele produz

Fonte `precos.watch`, uma entidade por item vigiado:

| Métrica | Agg | O quê |
|---|---|---|
| `price` | `min` | melhor preço entre as lojas |
| `price_<loja>` | `min` | melhor preço naquela loja |
| `target_gap_pct` | `min` | % em relação ao alvo · **≤ 0 = bateu** |
| `available` | replace | 1 se a melhor oferta tem estoque |
| `stores_ok` | replace | lojas que responderam sem erro |
| `stores_with_item` | replace | lojas que tinham o item |

`min` e não `replace` porque o registro do dia tem que ser o **menor** preço
visto: com `replace`, uma promoção-relâmpago de três horas sumiria do histórico
como se nunca tivesse existido.

Item sem nenhuma oferta **não gera** métrica de preço — nem zero, nem nulo.
Preço zero seria lido do outro lado como o melhor preço da história.

## Falha

- Nenhuma loja respondeu → saída **1**, e o daily-ingest emite
  `capability.failed`. Coleta vazia nunca passa por sucesso.
- Uma loja falhou, outras responderam → `warnings` no JSON, coleta segue.
- Não existe login, então não existe o `exit 3` dos repos irmãos: preço de
  vitrine é público. Se um dia precisar de sessão, é sinal de que passei do que
  este scraper deve fazer.

## Variáveis

| Var | Default | Para quê |
|---|---|---|
| `PRECOS_ACCOUNT` | `precos:default` | conta no contrato |
| `PRECOS_PROFILE_DIR` | `./profile` | perfil dedicado do Chrome |
| `PRECOS_BROWSER` | `chrome` | ou `msedge` |
| `PRECOS_OFFSCREEN` | `1` | janela fora da tela — `0` para ver o que ele vê |
| `PRECOS_ESPERA_MS` | `6000` | espera para o preço entrar via JS |
| `PRECOS_ITENS` | `./items.json` | de onde vêm os itens vigiados |
| `PRECOS_PORTA` | `37822` | porta do `serve` (vizinha da 37821 do agent) |
| `PRECOS_CACHE_MS` | `600000` | idade a partir da qual o `serve` recoleta |
| `PRECOS_TOKEN` | — | se definido, o `serve` exige `Bearer` |

## Desenvolvimento

Vale aqui a mesma disciplina do olx-scraper: **não rode a coleta de dois em
dois minutos para testar**. Foi exatamente isso que fez a Amazon passar a
responder 503 e página vazia durante a construção deste repo — no agendamento
normal (3×/dia) ela responde. Para mexer em parser, use `sonda <loja>` uma vez
e trabalhe em cima do HTML gravado em `debug/`.

Uma armadilha que custou meio diagnóstico e vai voltar: **`URLSearchParams`
codifica espaço como `+`**, e o WAF da Fast Shop responde a isso com
`400 Bad Request! Scripts are not allowed!`. A mesma busca com `%20`
(`encodeURIComponent`) volta 206 com 20 produtos. A KaBuM aceita o `+` numa
boa — ou seja, o erro só aparece em uma loja, e parece intermitente até você
comparar as duas URLs lado a lado.
