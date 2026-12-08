# ADR-0210 — Acesso de agentes: servidor MCP, conexão por organização, leitura de margens, em três fatias

**Status:** Aceito — fatia 1 em produção, em piloto na Zaven (main `12d00860`, deploy e aceite em 2026-11-22; emendas 1 a 8 no ar; Emenda 8 (Ads) com `agentes` v15 em 2026-12-01); fatias 2 e 3 a implementar (aprovado pelo Diego em 2026-11-22, após entrevista grill-with-docs e revisão de Codex gpt-6.2-sol high e Grok 4.7 xhigh). Plano da fatia 1: `docs/superpowers/plans/2026-11-22-acesso-de-agentes-fatia-1.md`
**Data:** 2026-11-22
**Decisores:** Diego
**Relaciona:** [0027](0027-multi-tenancy-organizations.md) (organização), [0092](0092-identidade-da-plataforma-e-acesso-super-admin.md) (acesso da plataforma a dados de cliente), [0179](0179-painel-de-ads.md) (ACOS de equilíbrio pelo preço, emenda de 2026-10-20), [0170](0170-central-de-promocoes-ml.md) (projeção do líquido), [0055](0055-imposto-por-origem-nacional-importado.md) e [0208](0208-aliquota-com-vigencia.md) (imposto), [0189](0189-extensao-publiai-navegador.md) (precedente de cliente fora do app).
**Glossário:** `CONTEXT.md` § Acesso de agentes.

> O número 0209 não foi usado: já é citado no repositório como a decisão da capa de kit com modelos.

---

## Contexto

O PubliAI não tem API para terceiros: as edge functions atendem o front com o JWT do usuário. O Diego quer que agentes (claude.ai, ChatGPT, Grok, Hermes, OpenClaw, OpenBot, Muse) leiam e, mais tarde, escrevam. A necessidade imediata é o agente definir orçamento e ROAS no Mercado Ads sem passar da margem do produto.

Fatos levantados:

- **A RLS não protege este caminho.** Sem sessão de usuário, a edge roda com service role; o isolamento entre organizações depende do código.
- **O cálculo existe no backend:** `equilibrioDoMlb` (`supabase/functions/_shared/ads/campanhas.ts`). Recebe o preço por parâmetro, usa o custo resolvido do pacote (`resolverPack`, com escala de kit ou recusa `pacote_a_conferir`), a alíquota atual por origem e a tarifa do Mercado Livre. Devolve a margem **em pontos percentuais, sem arredondar**, da **pior cor de um anúncio**, ou um motivo quando falta dado.
- **O "ID do Product Ads" é o identificador de família do Mercado Livre**, já gravado em `ml_ads_grupo.external_id` (tipo FAMILY) e em `anuncios_externos_itens.family_id`. Conferido em produção com `8632963637759506` (Zaven): 16 anúncios, um por variação. Não é preciso rotina de sincronização.
- **Alíquota:** o cálculo usa a alíquota atual da organização, que é o que a ADR-0208 determina para precificação. Sem pendência.
- **Clientes:** chave fixa em cabeçalho é documentada em Hermes, OpenClaw, Grok (API e CLI), OpenBot e Muse Code; nos clientes de chat na web (claude.ai, ChatGPT, grok.com) as fontes se contradizem ou só listam OAuth.
- **O servidor OAuth 2.1 do Supabase Auth** (beta) não tem escopos próprios e emite um JWT de usuário com acesso de sessão completa.

## Decisões que valem para todas as fatias

1. **Identidade.** O agente age em nome de **uma única organização**, por uma **conexão de agente** criada e revogada por administrador ativo dela, sempre com validade. A organização vem **só do registro da conexão**. Nenhuma ferramenta recebe organização como parâmetro. A auditoria registra a conexão, não a pessoa.
2. **Interface.** Servidor **MCP remoto**, sem estado, numa edge function com `verify_jwt=false` e autenticação própria. A regra de negócio fica numa camada separada da casca MCP; REST entra depois se aparecer cliente que não fale MCP.
3. **Disponibilidade.** **Módulo "Acesso de agentes"** por organização, ligado na Central de controle, desligado por padrão. Não depende do módulo `ads`.
4. **Escrita (fora das três fatias).** O agente **prepara**; publicar ou alterar anúncio no canal (inclusive preço, pausa e promoção) é **Pedido de publicação**, que espera aprovação humana na fila do app. O escopo de escrita só passa a existir no banco quando a primeira fatia de escrita for construída.

## Fatia 1 — chave de agente e leitura de margens

**Conexão por chave de agente:** segredo de alta entropia, exibido uma vez, guardado só como hash; tela no app para o administrador criar, listar e revogar.

**Quatro ferramentas, somente leitura:**

1. **Loja da conexão:** nome da organização e apelido da conta no Mercado Livre.
2. **Margem de um anúncio:** aceita MLB, produto do ML (MLBU), família do ML (o número do painel de Ads) ou SKU. Trecho de título devolve candidatos, nunca escolhe sozinho.
3. **Margens do catálogo:** paginadas (cerca de 50 anúncios por página), com indicação explícita de resultado parcial.
4. **Simulação** com outro preço, sem gravar.

**Contrato do número:**

- Por anúncio, é exatamente o que `equilibrioDoMlb` devolve: margem s/ venda em pontos percentuais, sem arredondar. É o mesmo número do ACOS de equilíbrio pelo preço; um campo só.
- **ROAS mínimo = 100 ÷ margem**, quando a margem é positiva. Margem ≤ 0 → ROAS mínimo vazio, "sem espaço para Ads".
- **Consulta por família do ML tem regra própria da API:** devolve cada anúncio da família com seu número e, como referência, a pior margem **só se todos tiverem número**; faltando um, a referência fica vazia com o motivo. A resposta indica qual anúncio determinou o mínimo. **Não promete igualdade com a aba Campanhas nesse agregado**, que agrupa pela família do PubliAI dentro de cada campanha e só cobre anúncios em campanha ativa. A igualdade com a tela vale por anúncio.
- O detalhe em reais (custo, comissão, frete, imposto, líquido) usa os mesmos insumos do cálculo, inclusive o custo resolvido do pacote, para a soma fechar. Nunca `familias.custo_centavos`.
- Traz preço atual (`price`), preço de tabela (`original_price`, a acrescentar à leitura), se está em promoção, e **a idade do preço e da tarifa** (a tarifa fica em cache por até 8 horas; a tela, 10 minutos).
- Vínculo ambíguo, pacote a conferir, custo, origem, dimensão ou tarifa ausentes → sem número, com o motivo. As recusas atuais do cálculo são mantidas.
- Sem ACOS alvo: não existe "margem desejada" por organização.

**Salvaguardas obrigatórias:**

- Ordem fixa: hash da credencial → linha da conexão → organização dessa linha → toda consulta, cache e cursor com essa organização. Validação (revogação, validade, organização ativa, módulo, administrador criador ainda ativo na emissão) antes de qualquer leitura de negócio; 401 genérico; erro interno nunca devolve a mensagem crua.
- Testes de isolamento em **todas** as entradas: MLB, MLBU, família, SKU, título, página do catálogo, cursor, simulação, cache quente e conexão revogada. Alvo de outra organização responde igual a alvo inexistente.
- **Limite de chamadas próprio, que recusa quando o Redis falha** (o contador existente `redisIncrComTTL` libera nesse caso e não serve como está): incremento atômico, por conexão; por IP só em pedido sem credencial válida; 429 para cota e 503 para Redis fora, antes de ler cache de negócio ou chamar o Mercado Livre.
- **Teto diário de consultas de tarifa ao Mercado Livre por organização**, separado do limite HTTP, com recusa.
- Uma linha de auditoria por chamada (organização, conexão, ferramenta, alvo, resultado), visível ao administrador da loja.
- Efeito interno declarado: a leitura pode renovar e regravar a credencial do Mercado Livre da organização, como o app já faz.
- Títulos e textos de produto saem como dado estruturado; a descrição das ferramentas declara que são dado não confiável.
- Nunca devolver dados de comprador, credenciais do Mercado Livre nem dados de fornecedor.

**Aceite:** mesmo número da aba Campanhas para o mesmo anúncio com os mesmos insumos; consulta pela família `8632963637759506`; teste real de conexão em cada cliente que aceita cabeçalho, com o resultado registrado por cliente (inclusive claude.ai, para saber se a fatia 2 é necessária para ele).

## Fatia 2 — conexão por autorização (OAuth 2.1 próprio)

O login é o do app; **só administrador** aprova, numa tela de consentimento do PubliAI. **O PubliAI emite o próprio token, opaco, guardado como hash, que só vale na API de agentes.** O servidor OAuth do Supabase Auth foi descartado porque seu token abriria o app inteiro. Depois de criada, a conexão se comporta como a da fatia 1.

Exigências mínimas, a detalhar em plano próprio antes do código:

- `redirect_uri` com comparação exata, só HTTPS ou loopback; o consentimento mostra a origem real, não o nome que o cliente registrou.
- Consentimento por POST com proteção CSRF presa à sessão; reconfirmação de administrador ativo e organização.
- Código de autorização curto, de uso único, consumido atomicamente, amarrado a cliente, `redirect_uri`, PKCE S256, recurso e organização.
- Registro dinâmico com limite por origem e global, teto de clientes e expiração.
- Metadados do servidor de autorização (RFC 8414) e do recurso protegido (RFC 9728), com `resource_metadata` no `WWW-Authenticate`; validação de `resource` e audiência (RFC 8707). Não verificado: se o endereço das edge functions consegue servir os caminhos de descoberta que os clientes esperam.
- Token de acesso curto; token de renovação de uso único, com detecção de reuso derrubando a cadeia.
- Código, tokens e clientes no Postgres, como hash; nada em memória da função.
- Validado primeiro num cliente web antes de ligar para todas as organizações.

## Fatia 3 — chave de plataforma (ADR própria)

O Diego quer uma conexão da administração da plataforma, somente leitura, para as lojas que ele gere. Fica **fora desta ADR**. Pontos que a ADR futura precisa resolver:

- A ADR-0092 (decisões 8 e 11) exige autorização do cliente, com motivo, prazo e revogação, até para leitura. "Modalidade comercial vigente" é termo de cobrança e não basta como autorização: é preciso um consentimento explícito por loja, revogável pela loja sem encerrar o contrato.
- Com a organização como parâmetro do agente, um texto malicioso lido numa loja pode induzi-lo a consultar outra. Alternativa a avaliar: N conexões de uma loja cada, sem parâmetro de organização.
- O custo de tarifas do Mercado Livre se multiplica por todas as lojas.

Até lá, o Diego usa uma conexão por loja.

## Alternativas descartadas

- **Chave, OAuth e chave de plataforma juntos na primeira entrega:** três revisões independentes apontaram que concentra o risco e atrasa o primeiro uso.
- **OAuth pelo Supabase Auth:** token com alcance de sessão completa e sem escopo.
- **MCP e REST juntos:** nenhum cliente da lista precisa de REST hoje.
- **Reimplementar as fórmulas da spec recebida:** a conta já existe e é a que a tela mostra.

## Limitações conhecidas

- Cupom do vendedor não entra na margem.
- Não verificado: se a alíquota interna (`interna_pct`, ADR-0112) deveria entrar neste cálculo; hoje não entra, nem na aba Campanhas.

## Implementação da fatia 1 (2026-11-22)

Migration aplicada, merge na `main` e deploy feitos em 2026-11-22 (ver "Aceite da fatia 1"). Guia de uso: `docs/reference/acesso-de-agentes.md`; contrato técnico: `docs/reference/api-agentes.md`. O que mudou em relação ao texto aprovado:

- Ferramentas com prefixo: `publiai_loja`, `publiai_margem_anuncio`, `publiai_margens_catalogo`, `publiai_simular_margem`.
- Segundo teto diário por organização, além do de tarifas: **leituras** de item e preço no ML (3.000 por dia; 2 por bloco de 20 anúncios). Estado `limite_leituras`.
- A busca por SKU cobre os dois modelos de anúncio (legado e user products).
- A auditoria grava só identificador canônico (MLB, MLBU, família ou SKU resolvido); o resto vira `texto_livre`.
- `agente_conexoes.criada_por` pode ficar nulo se o usuário for excluído (a conexão é da organização).

### Pendências aceitas para o piloto

- Conferir se `/items/bulk` devolve item de outro vendedor. **Fechada em 2026-11-24:** amostra medida e validação de `seller_id` no ar (Emenda 2).
- Qual cabeçalho de IP chega à edge, e se ele pode ser forjado na URL direta do Supabase. **Verificação do piloto encerrada em 2026-11-24**, sem mudança de código: cabeçalhos lidos dentro de uma função temporária e limite testado na `agentes` (ver "Cabeçalho de IP").
- O cache de comissão `promo:lp:v1` é compartilhado entre organizações. É anterior a este trabalho; pendência separada. Medido em 2026-11-23: a chave é categoria + tipo de anúncio + preço, sem vendedor, e guarda só a comissão (tarifa do ML), nenhum dado da loja. Zaven e Avil receberam do `/sites/MLB/listing_prices` a mesma comissão nos 4 casos testados (categoria MLB430391, clássico e premium, R$ 42,75 a R$ 150). O risco é de exatidão, não de vazamento: só apareceria se um vendedor tivesse tarifa própria (acordo comercial, loja oficial), o que não foi observado. Mantido sem mudança.
- Não há bloqueio por IP antes da consulta da chave. A sugestão de assinatura embutida na chave foi **avaliada e adiada em 2026-11-24** (Emenda 3): deixa de ser condição para abrir a outras lojas.
- Sem revalidação da conexão depois da leitura do corpo (janela de até 10 s).
- O limite de 10 conexões ativas não é atômico (contar e inserir são passos separados).

## Aceite da fatia 1 (2026-11-22)

Chamadas reais ao servidor em produção, com uma conexão temporária da Zaven (revogada ao fim):

- Família do ML `8632963637759506`: 16 anúncios, todos com número; referência pela pior margem.
- O mesmo anúncio encontrado por MLB (inclusive em minúsculas), por MLBU e por SKU; trecho de título devolve candidatos.
- Margem conferida contra o cadastro: custo da variação, alíquota confirmada da organização, comissão e frete lidos do Mercado Livre; a soma dos componentes fecha no preço.
- Catálogo em páginas de 50 com cursor; cursor inválido recusado; simulação com outro preço; preço inválido recusado sem consulta.
- Anúncio publicado de outra organização: "não encontrado", igual a um anúncio inexistente.
- Conexão revogada: 401 na chamada seguinte. Sem chave: 401. GET: 405.
- Auditoria: uma linha por chamada de ferramenta, com alvo canônico (`texto_livre` para a busca por título).

Não coberto neste aceite: comparação lado a lado com a aba Campanhas na tela (a conta é a mesma função, coberta por teste de paridade); leitura de anúncio de outro vendedor por `/items/bulk`; qual cabeçalho de IP chega à edge; criação de chave pela tela; conexão em cada cliente. Retomados em 2026-11-23, parte deles só parcialmente: ver a seção seguinte.

## Aceite em uso real (2026-11-23)

Conduzido pelo Diego na Zaven, com uma chave criada pela tela (prefixo `ad62ca5f`, 30 dias) e revogada ao fim. Somente leitura; nada escrito no Mercado Livre nem em dado de cliente.

**Confirmado:**

- **Tela de conexões:** a chave aparece uma única vez (com o endereço do servidor e o aviso), a lista mostra prefixo, validade e último uso, "Ver chamadas" mostra a auditoria traduzida, com alvo canônico ou "—". A seção só aparece para administrador da própria loja: em sessão de suporte ela some, como decidido.
- **Paridade com a aba Campanhas, por anúncio:** na Campanha ZAven (ativa), seis linhas da família de `MLB5563623367` foram vistas na tela com "até 42,5%" (`MLB7999179888`, `MLB7999083724`, `MLB5563669687`, `MLB5563669643`, `MLB5563669625`, `MLB5563623397`) e a API devolve `42,5848…` para cada uma (a tela trunca em uma casa). A linha do próprio `MLB5563623367` não foi vista na tela. Família `8632963637759506`: tela "até 44,5%", API `44,5332…`. Componentes da API fecham no preço (R$ 42,75 = comissão 5,99 + frete 6,85 + imposto 1,71 + líquido 28,21; custo 10,00).
- **Clientes:** funcionam Claude Code, claude.ai, Grok Bot, OpenBot e Muse; o ChatGPT não oferece chave nem cabeçalho (só OAuth). Tabela e passo a passo em `docs/reference/acesso-de-agentes.md`.
- **Revogação pela tela:** chamada seguinte com a mesma chave → `401 {"erro":"nao_autorizado"}`; nenhuma chamada auditada depois de `revogada_em`.
- **`/items/bulk` de outro vendedor:** com o token da Zaven, um anúncio próprio voltou `200` com o vendedor da Zaven e um anúncio da Avil voltou `403` sem corpo. O código descarta envelope que não é `200` com corpo, então esse caso viraria `anuncio_indisponivel`. É um único anúncio de um único vendedor: indício de isolamento, não prova. Amostra ampliada em 2026-11-24 (Emenda 2).
- **Cabeçalho de IP:** nos logs do gateway (76 requisições, 10 user-agents, parte delas scripts da própria validação), `cf-connecting-ip` aparece em todas, sempre igual ao `x-real-ip`. O log guarda só uma lista fixa de cabeçalhos, então a ausência de `x-forwarded-for` nele não prova nada, e o que a função recebe não foi lido de dentro dela. Lido em 2026-11-24 (ver "Cabeçalho de IP").

**Continua pendente:**

- Clientes não testados: OpenClaw (a CLI aceita `--header`), Hermes (servidor remoto) e Muse Code (não instalado).
- ChatGPT só conecta com a fatia 2.
- As pendências aceitas para o piloto listadas acima, menos as duas já fechadas (`/items/bulk`, Emenda 2; cabeçalho de IP, seção própria).
- A busca por título só olha `familias.nome_pai`: termo que só existe no título da variação (medido em 2026-11-24 com "Neon") responde `nao_encontrado`. Tratado na Emenda 4.

## Emenda 1 — conexão mais fácil sem OAuth (2026-11-23)

Aprovada pelo Diego em 2026-11-23, depois do aceite em uso real. A fatia 2 (OAuth) fica adiada; estas mudanças reduzem o trabalho de conectar com a chave da fatia 1.

1. **Validade opcional.** A decisão 1 ("sempre com validade") passa a ser: a conexão tem validade de 30, 90 ou 365 dias **ou vale até ser revogada** (`expira_em` nulo), escolha do administrador na criação; "Até revogar" é o padrão da tela. Motivo: o Diego conecta agentes de uso contínuo e não quer recriar chave; a revogação continua imediata e o "último uso" continua visível. Risco aceito: chave vazada sem data de fim vale até alguém revogar. Data presente continua limitada a 366 dias pelo banco; data inválida continua recusada.
2. **Credencial tolerante ao formato do cliente.** O cabeçalho `Authorization` aceita `Bearer <chave>`, com `Bearer` em qualquer caixa, ou a chave sozinha. O formato da chave (`pai_<8 hex>_<43>`) continua exigido; JWT e qualquer outro valor continuam recusados com 401. Motivo: no teste, um cliente mandou a chave sem o esquema. `Bearer Bearer pai_…` (relatado pelo Muse) **continua** recusado.
3. **Endereço com a marca.** `https://mcp.publiai.daludi.com.br` é um Worker da Cloudflare que só repassa o pedido para a edge `agentes` (mesmo método, corpo e cabeçalhos; sem lógica, sem guardar nem registrar cabeçalho). Dá URL curta. **Não** põe o ícone do PubliAI no claude.ai: em 2026-11-24 o conector mostrou o ícone de `daludi.com.br` (o domínio raiz), embora o Worker sirva o do PubliAI no subdomínio. É o mesmo padrão do `supabase.co`; a regra exata do claude.ai não é documentada. O endereço do Supabase continua funcionando.
4. **Instruções prontas por cliente** na tela, depois de criar a chave: cada campo já no formato do cliente, com botão Copiar.

Não muda: uma organização por chave, isolamento, limites, auditoria, somente leitura.

Revisão independente (Codex gpt-6.2-sol, high, 2026-11-23): (a) o comando do Claude Code deixava a chave no histórico do terminal: passou a ler a chave com `read -rs` e usar a variável; (b) a migration recriava o check sem necessidade: só o `NOT NULL` sai. (c) Aceito sem mudança: pelo Worker, o `cf-connecting-ip` que chega à edge é o da Cloudflare, então todas as falhas de credencial por esse endereço dividem um contador de IP (medido em 2026-11-24: um único IP, faixa `2a06:98c0:3600::/48`). Chave válida não passa por esse limite (`auth-agente.ts`), então só quem erra a chave enquanto outro também erra pode receber 429 em vez de 401. Encaminhar o IP original assinado pelo Worker fica para se isso aparecer. Segunda revisão independente (Grok 4.7 xhigh, 2026-11-24): sem bloqueadores; o mesmo item do IP, classificado como menor.

## Emenda 2 — o agente só recebe anúncio da conta da conexão (2026-11-24)

Aprovada pelo Diego em 2026-11-24, depois da amostra abaixo.

**Decisão.** Nas leituras do `/items/bulk` feitas pela edge `agentes`, o pedido inclui `seller_id` e todo envelope com corpo cujo vendedor não seja a conta ML da conexão (`marketplace_connections.conta_externa_id`), ou sem vendedor, vira 403 sem corpo, na mesma posição. O resultado continua `anuncio_indisponivel`, sem dado vindo do anúncio recusado; o MLB continua na resposta, porque vem do cadastro da própria organização; a contagem vai ao log, sem identificar o anúncio. Um ponto só cobre item e preço, inclusive na simulação (`_shared/agentes/so-do-vendedor.ts`, aplicado no `get` de `agentes/index.ts`). Os leitores compartilhados (`_shared/promocoes`, `_shared/ads`) não mudam.

**Medido** (2026-11-24, 17:16 de Brasília, só GET, token da Zaven salvo indicação, duas seleções de campos do app com `seller_id`; em blocos de controle de 20 anúncios, a seleção exata do app deu os mesmos códigos):

| Grupo | Amostra | Resultado |
|---|---|---|
| Terceiros de três lojas conectadas ao mesmo aplicativo | 120 anúncios (40 por loja) | 120 envelopes 403 sem corpo |
| Terceiros não conectados | 120 anúncios de 120 vendedores, 20 categorias, 53 produtos de catálogo | 120 envelopes 403 sem corpo |
| Próprios da Zaven | 247 vigentes + 64 retirados | 311 envelopes 200, vendedor igual à conta |
| Vínculos publicados de outra loja, com o token dela (28 de 29 anteriores à conexão atual) | 29 anúncios | 29 envelopes 200, vendedor igual à conta |
| Lotes mistos | 3 de 20 e 1 de 3 anúncios | Lote 200; próprio 200, terceiro 403, inexistente 404, na posição pedida |

Status no ML dos 340 próprios: Zaven 174 ativos, 73 pausados (67 sem estoque, 6 pelo vendedor) e 64 encerrados; outra loja 24 pausados e 5 em revisão. Nenhum MLB está vinculado a mais de uma organização (consulta a todos os vínculos ML).

As linhas acima medem o ML, não o filtro: nenhum caso real devolveu 200 de outro vendedor, e esse cenário só está coberto por teste automático (margem, simulação, catálogo e família).

**Não medido:** anúncio de catálogo próprio (nenhum entre os 340); status dos terceiros (o ML não informa; 30 dos 120 não conectados estavam inativos no registro do Radar); leitura de terceiro com token de outra loja; amostra aleatória do ML (esta não é).

**Inferência:** a recusa do ML é forte indício de isolamento, mas é comportamento sem contrato conhecido e pode mudar; por isso a validação entra mesmo com zero vazamento na amostra. O caminho que ela fecha é o vínculo velho de uma conta trocada. Os outros leitores do `/items/bulk` que não conferem o vendedor (promoções, operações em massa, reajuste, Ads) teriam a mesma exposição: pendência separada, fora desta ADR.

**Ao ligar outra loja:** conferir no catálogo do agente que os anúncios próprios, inclusive um de catálogo se houver, não voltam `anuncio_indisponivel`. O filtro falha fechado: `seller_id` ausente esconde o anúncio e, se `conta_externa_id` divergir da conta do token, esconde a loja inteira.

Revisão independente (Codex gpt-6.2-sol, high, 2026-11-24): (a) resposta fora do formato de lista passou a virar lista vazia; (b) entrou teste do fluxo completo com vínculo velho; (c) o texto passou a separar o que mede o ML do que só o teste cobre. Segunda rodada: (d) `seller_id` numérico acima do inteiro seguro é recusado; (e) o teste confere a linha recusada inteira. O MLB do vínculo recusado no catálogo e no cursor, objeção da primeira rodada, foi retirado na segunda: é dado do cadastro da própria organização. Sem mudança: `seller_id` ausente continua escondendo o anúncio, e o cache de comissão compartilhado segue nas pendências aceitas.

**Deploy e aceite (2026-11-24):** main `ff4e7729`, `agentes` v5 (45 de 45 arquivos baixados iguais ao commit, `verify_jwt` falso). Pelo endereço público, na Zaven: `publiai_loja`; `publiai_margem_anuncio` de `MLB5563623367` com a mesma margem do aceite de 23/11 (42,5848%); primeira página do catálogo com 50 de 50 anúncios com número e `parcial` falso. O aceite mostra que o filtro não esconde anúncio próprio nessa página (50 anúncios); o descarte de outro vendedor continua coberto só por teste automático.

## Cabeçalho de IP (2026-11-24)

Autorizado pelo Diego. Sem decisão nova e sem mudança de código.

**Medido dentro da função.** Edge temporária `diag-ip`, separada, sem banco nem segredo, publicada e apagada no mesmo teste (a exclusão foi confirmada pela lista de funções e por 404). 18 pedidos de uma única máquina, um IP de origem IPv4, HTTP/2, 9 variações em cada um dos dois endereços diretos (`<ref>.supabase.co/functions/v1/…` e `<ref>.functions.supabase.co/…`), com o mesmo resultado nos dois:

| O cliente enviou | O que aconteceu |
|---|---|
| Nada | `cf-connecting-ip` = IP real; `x-forwarded-for` = real, real e um terceiro endereço, que mudou entre os pedidos (9 valores em 12 pedidos); `x-real-ip` não chega |
| `CF-Connecting-IP` com valor, sozinho, repetido ou com `X-Forwarded-For` (3 variações) | 403 `error code: 1000`, em vez da resposta da função |
| `CF-Connecting-IP` vazio | Chega o IP real |
| `X-Forwarded-For`, simples ou repetido | O valor enviado some; o que chega mantém o formato de quando nada é enviado, com o terceiro endereço variando |
| `X-Real-IP` | Não chega |
| `True-Client-IP`, `Forwarded`, `X-Client-IP`, `CF-Connecting-IPv6` e `CF-Pseudo-IPv4`, juntos | Os três primeiros **chegam como enviados** (forjáveis; `ipDoCliente` não usa nenhum); os dois `CF-*` não chegam |

**Medido na `agentes`** (status e corpo da resposta; 30 pedidos sem chave, no mesmo minuto, sem usar o Worker): 20 respostas 401, depois nove 429 e um 403. O 21º pedido, sem nada forjado, deu 429. Em seguida, em `<ref>.supabase.co`: `X-Forwarded-For` (uma e duas entradas), `X-Real-IP`, os três forjáveis juntos e `CF-Connecting-IP` vazio; em `<ref>.functions.supabase.co`, só dois pedidos (sem nada e com `X-Forwarded-For`); e um controle final. Todos deram 429; `CF-Connecting-IP` com valor deu 403 `error code: 1000`. Nenhuma variação testada voltou a receber 401. A chave do contador no Redis não foi observada.

**Inferência:** os dois resultados são compatíveis com o limite por IP que o código descreve e com ele não ser contornável pelos cabeçalhos testados. O 403 é compatível com rejeição na borda da Cloudflare, não confirmada diretamente. Nos 12 pedidos que chegaram à `diag-ip`, o último item de `x-forwarded-for` diferiu do IP de origem, então o ramo de reserva de `ipDoCliente` não identificaria o cliente; ele não seria usado, porque `cf-connecting-ip` veio em todos e tem precedência.

**Não medido:** origem IPv6 (em 2026-11-24, `txvncrgkoynoxwopfkbp.supabase.co` e `txvncrgkoynoxwopfkbp.functions.supabase.co` não tinham registro AAAA; `mcp.publiai.daludi.com.br` tinha dois); HTTP/1.1; mais de uma origem; tráfego pelo Worker neste ensaio (a medição anterior, de um único IP, está na Emenda 1); um Worker de terceiro chamando a URL direta. Consequência esperada da chave do contador: quem tem muitos IPs de verdade tem um limite para cada um; a assinatura na chave, mitigação proposta, foi adiada (Emenda 3).

Revisão independente do texto (Codex gpt-6.2-sol, high, 2026-11-24, três rodadas): considerou defensável manter o código e pediu só ajustes de redação, aplicados; as três rodadas terminaram em "revisar", e os ajustes da última não passaram por nova rodada.

## Emenda 3 — assinatura na chave adiada, com gatilho (2026-11-24)

Aprovada pelo Diego em 2026-11-24 entre três opções. Sem mudança de código; as chaves existentes seguem valendo.

**Decisão.** Não embutir assinatura na chave agora. Ela deixa de ser condição para ligar o módulo em outra loja.

**O que ela resolveria.** Chave inventada no formato certo custa uma consulta ao banco por tentativa, inclusive acima do limite de falhas por IP, que só é debitado depois da consulta (`auth-agente.ts`). Com assinatura, a edge recusaria antes do banco. Não é defesa contra adivinhação, já inviável com 32 bytes aleatórios, nem contra chave vazada.

**Medido em 2026-11-24:** 1 conexão ativa, de 3 criadas, em todas as organizações. Nas 24 horas até 18h05 de Brasília, o log do gateway contou 69 respostas 401 para endereços que contêm `/agentes`, 20 delas do ensaio da seção "Cabeçalho de IP"; as outras 49 não foram classificadas. `supabase/config.toml` tem 56 entradas `verify_jwt = false`. A chave é buscada por igualdade em coluna com índice único (migration `20261122203018`).

**Inferência e risco aceito:** o custo da consulta sob carga não foi medido, e uma conexão ativa com índice único não mostra a capacidade do banco. Chave inventada no formato certo continua chegando a ele depois do limite por IP (sem linha, a função ainda chama o Redis; se a busca falha, responde 503 e registra um aviso sem debitar o IP), e uma carga alta afetaria **todas as lojas, que dividem o mesmo banco**. O risco é de indisponibilidade, não de acesso a dados, e abrir a outras lojas o aceita também abaixo do gatilho. As 56 entradas acima só dizem que o gateway não exige JWT nessas funções, não quais chegam ao banco sem credencial própria, e por isso não sustentam a decisão.

**Gatilho para reabrir:** mais de 1.000 recusas por dia (00h às 24h de Brasília) na função `agentes`, e não em `agente-conexoes`, somando 401, 429 e 503, ou lentidão do banco atribuída à autenticação. É um indicador bruto: inclui chave malformada (que não chega ao banco) e chave válida acima da própria cota. Só o 401 contaria de menos, porque, esgotada a cota de falhas do IP, a recusa de credencial vira 429 e a consulta já foi feita. O valor é um ponto de revisão escolhido, sem relação demonstrada com a capacidade do banco, e o indicador não foi medido nesse recorte (a amostra acima usa outra janela e outro filtro e serve só de contexto). **Não havia alarme nesta data** (construído na Emenda 4). Conferência manual do log do gateway, pelo Diego: ao ligar cada loja, uma vez por semana enquanto houver mais de uma loja com o módulo, e em caso de lentidão (a parte semanal foi trocada pelo alarme, Emenda 4). Um pico entre conferências pode passar despercebido.

**Opções não escolhidas:**

- **HMAC no mesmo formato** (22 bytes aleatórios e 10 de assinatura nos 43 caracteres finais, com segredo novo): as chaves antigas cairiam e teriam de ser recriadas, porque aceitá-las em paralelo manteria aberto o caminho sem assinatura; com um segredo único e sem período de transição, perdê-lo ou trocá-lo derruba as chaves de todas as lojas. A chance de forjar passaria a depender da assinatura de 80 bits e do segredo. Em troca, quem gravasse no banco não fabricaria uma chave nova sem o segredo (ainda poderia associar uma chave já assinada a outra organização, se a assinatura cobrir só a chave). Quanto mais chaves existirem, maior o custo de adotar depois.
- **Conferir o limite de IP antes do banco:** se clientes diferentes compartilham o IP visto pela função, falhas de um bloqueariam chaves válidas de outros. Pelo Worker foi medido um único IP (Emenda 1); o compartilhamento entre clientes distintos não foi medido.
- **Descartadas sem detalhar:** verificador sem segredo (qualquer um calcula) e token autocontido (revogação imediata ainda exige consultar um estado atualizado).

Revisão independente do texto (Codex gpt-6.2-sol, high, 2026-11-24, três rodadas): considerou defensável adiar no piloto e pediu que o gatilho contasse também 429 e 503, que o risco de indisponibilidade ficasse escrito e que a conferência tivesse responsável e frequência. Aplicado; as três terminaram em "revisar", e os últimos ajustes não passaram por nova rodada.

## Emenda 4 — busca por palavras, com cor e tamanho; alarme antes da segunda loja (2026-11-24)

Aprovada pelo Diego em 2026-11-24.

**Decisão 1, busca.** O texto livre passa a casar por palavras, e não por frase: todas precisam casar, em qualquer ordem, sem acento, no nome ou título do código pai; as que faltarem, numa mesma variação do anúncio (nome, cor ou tamanho). Continua **sem escolher sozinho**: devolve candidatos, mesmo com um só. `candidatos` ganha `variacoes` (opcional) e a resposta ganha `lista_cortada`, porque antes o corte era silencioso. Regra e limites em `docs/reference/api-agentes.md`, seção 5.2. Sem migration e sem chamada ao Mercado Livre. Toda leitura leva a organização da conexão (na variação, também a da família) e só considera anúncio publicado e item não retirado.

**Decisão 2, alarme.** O Diego pretende ligar mais de uma loja. Um alarme automático de recusas na `agentes` (o gatilho da Emenda 3) é condição para ligar a segunda loja, no lugar da conferência semanal. Cada resposta 401, 429 ou 503 soma num contador diário no Redis (dia de Brasília); a 1.001ª reserva, no mesmo comando atômico, o direito de avisar por 60 s e manda **um** aviso por dia ao dono do SaaS, pelo bot da Daludi e o chat que a varredura de órfãos já usa. Falhou o envio, a primeira recusa depois dos 60 s tenta de novo; confirmado, a reserva vale 48 h. A contagem sai por `waitUntil`, depois da resposta, que não muda. Mensagem fixa, sem chave, IP ou organização. Sem migration e sem segredo novo (`_shared/agentes/recusas.ts`).

Melhor esforço: Redis fora não conta, o aviso pode repetir se a confirmação se perder, e a lentidão do banco sem recusas não dispara nada. Custa um comando a mais no Redis por recusa, inclusive sob ataque. Desenho com consultoria do Codex gpt-6.2-sol (high), que trocou a reserva de 48 h antes do envio pela reserva curta confirmada depois.

**Medido** (2026-11-24, cadastro real lido por SQL só leitura e passado pelo código num cliente de banco simulado; 24 buscas: 16 na Zaven, 5 e 3 em outras duas lojas):

- `neon` acha as 3 variações; `neon 4` e `conjunto neon tamanho 4`, 1; `blusa preta M`, 4 produtos na cor Preto; `calça 4` e `tamanho 4`, nenhum; `caqui` acha `Caqui` e `Cáqui`.
- Custo por busca: 4 a 7 leituras e até 460 linhas na Zaven; até 9 leituras e 2.222 linhas na loja maior (170 códigos publicados), com até 6 ms de CPU fora da simulação, numa máquina de desenvolvimento. O código para em 40 leituras por busca e avisa em `lista_cortada`.
- A sintaxe do filtro foi aceita pelo PostgREST de produção (um pedido com a chave anônima, que não lê linhas: 200 e lista vazia).
- Cadastro: tamanho preenchido em 323 de 323 variações da Zaven e em nenhuma das 14.954 linhas da loja maior.

**Não medido:** outras lojas pela edge. **Limites conhecidos:** sem sinônimo nem correção de digitação; tamanho depende do cadastro; cor com `ñ` ou acento decomposto só na variação não é achada (nenhuma das 15.551 variações do banco tem um ou outro); com mais de cerca de 1.500 códigos publicados o teto esgota antes das variações, e a resposta avisa; linha apagada no meio de uma leitura paginada pode fazer a busca pular outra; palavra que está no título não filtra cor (por exemplo, "short preto" num produto cujo nome já traz "Preto" devolve todas as cores).

Revisão independente do código (Codex gpt-6.2-sol, high, 2026-11-24, cinco rodadas, nenhuma com vazamento entre organizações ou injeção). Corrigido com teste: a variação vale pelo lote mais recente do SKU, e não por um lote velho que o filtro trouxesse; tamanho por letras ou com número é exato, inclusive no nome, e sozinho não busca; teto global de leituras; cada produto só é filtrado pela palavra que falta nele; plural de cor. As cinco terminaram em "revisar"; o ajuste da última não passou por nova rodada. Não aceito:

- filtro de organização também no pai embutido da resolução por SKU: anterior a esta emenda, com chave composta com a organização e conferência contra os publicados da loja;
- preferir no legado um rascunho mais novo sem MLB: o que está no ar é o lote publicado;
- paginar por chave em vez de posição, e desempatar pela data da família em vez da data da variação (lote antigo reprocessado depois do novo): improváveis, e o resultado é só uma lista para o usuário escolher;
- escapar aspas em SKU no filtro: nenhum SKU ou código pai do banco tem aspas, barra invertida, vírgula ou parêntese (0 de 15.551 variações). Se vier a ter, a busca responde `indisponivel`.

Revisor definido pelo Diego (Grok 4.7 xhigh, 2026-11-25, uma rodada dividida em três; as duas primeiras tentativas, com tudo junto, não responderam em 25 e 30 min). Corrigido com teste: a palavra casa pelo começo e não pelo meio (`tênis` achava `sustentável`); tamanho por extenso aceita gênero e plural; acima de 20 palavras valem as mais longas; pai com MLB e filho ativo do mesmo SKU trazem os dois; no alarme, envio com prazo de 10 s (menor que a reserva) e sem mensagem crua no log. Não aceito: SKU que mudou de cor entre lotes (vale o mais recente) e títulos de lotes diferentes do mesmo código somados. Com o travamento, o Fable 5.2 foi consultado: sem bloqueador; sugeriu o plural em `-ões`, aplicado. Rodada final do Grok 4.7 xhigh sobre o código no ar (2026-11-25, três partes): alarme **aprovado**; busca com um defeito, o singular não achava o plural (`botão` × `Botões`, `floral` × `Florais`), corrigido com teste; as demais correções confirmadas, sem vazamento nem injeção. O ajuste foi revisado pelo Grok 4.7 xhigh antes de publicar: **aprovado**, sem bloqueador.

Pendência separada (anterior, fora desta ADR): `enviarTelegram` (`_shared/notificacoes/telegram.ts`), usado por várias edges, registra a mensagem crua do erro de rede, que no Deno pode trazer a URL com o token do bot. Observado na leitura do código; não verificado em log real.

**Deploy e aceite (2026-11-25):** main `f72ea1cb`, `agentes` v6 (47 de 47 arquivos baixados iguais ao commit, `verify_jwt` falso). Na Zaven, pelo conector do claude.ai:

- Busca: `neon` → 3 variações; `neon 4` → `MLB5563623367`; `blusa preta M` → 4 produtos; `tamanho 4` → `nao_encontrado`; `MLB5563623367` → 42,5848%, como em 23/11. Com a chave da Zaven, `croche rosa` e `fita cetim azul` (que acham produto na simulação com o cadastro de outra loja), um MLB e um SKU publicados dela → `nao_encontrado`. `linha preta` devolveu só produtos da própria Zaven, porque a raiz de `linha` casa com "linho": ruído esperado do gênero. A consulta inversa (chave da outra loja) fica para o roteiro.
- Tempo na edge (log do gateway): as 8 primeiras chamadas do aceite, incluindo a margem e a loja, entre 353 e 1.801 ms, a mais lenta sendo a primeira.
- Alarme: 1.010 pedidos sem chave em 47 s, de um único IP: 20 respostas 401 e 990 respostas 429, mediana de 0,22 s. Contador em 1.010 e envio aceito pelo Telegram (a validade de 48 h só é gravada nesse caso). Uma chamada com chave válida logo depois respondeu normalmente. O Diego recebeu a mensagem às 06:24 de 2026-11-25 e confirmou (captura de tela). Cobriu uma rajada de um IP. Com o envio confirmado, o desenho não repete o aviso de 25/11.
- Não verificado ao vivo: o texto novo de `instructions` (coberto por teste e pela igualdade do código) e o script do alarme fora do caminho acima.

**Segundo deploy (2026-11-25):** main `380e23df`, `agentes` v7 (47 de 47 arquivos iguais), só com o ajuste de singular e plural. Na Zaven: `blusas pretas M`, `jaquetas azuis G` e `regata marrons M` acham as cores no singular; `neon 4`, o isolamento (`croche rosa`) e a margem de `MLB5563623367` iguais ao aceite acima.

**Falha pontual de tarifa (2026-11-25).** Medido na família `8632963637759506` (16 anúncios de mesmo preço e categoria), em quatro séries com preço provavelmente ainda sem cache (o acerto de cache não foi registrado): preço real 56,45 → 1 anúncio em `erro_tarifa` (o 4º) e 16 de 16 na reconsulta segundos depois; simulação 57,13 → 2 (o 1º e o 4º); 58,27 e 59,41 → 16 de 16. As três falhas caíram nos quatro primeiros, consultados ao mesmo tempo. A resposta falhou fechada: sem número e com a referência vazia. Os arquivos de tarifa não mudaram desde antes deste trabalho (`b43664bc`), mas a versão anterior do código não foi testada sob essa carga.

**Inferência:** o padrão é compatível com a rajada de consultas idênticas antes de o cache ser gravado, sem retentativa de comissão (desligada para o teto de cota ser real). O `erro_tarifa` não diz se a falha foi comissão, frete ou validação, e o log não registrou o motivo. Consultoria do Codex gpt-6.2-sol (high): não impede encerrar nem ligar outra loja em somente leitura; investigar registrando componente, classe do erro, status e acerto de cache, sem mexer no teto de duas consultas por cor.

**Diagnóstico (2026-11-25).** Com OK do Diego, a edge passou a registrar o componente (comissão, frete ou outro), a classe do erro e o status HTTP quando a tarifa falha, sem mensagem, URL, corpo nem token (`_shared/agentes/diagnostico-tarifa.ts`; main `f595b45a`, `agentes` v8, 48 de 48 arquivos iguais; Grok 4.7 xhigh: aprovado). Seis novas séries com preços inéditos (60,17 a 65,61) vieram completas, 96 de 96 anúncios, e o log não teve registro. Somando, 2 de 10 séries falharam. **A causa segue não medida**: o registro fica ligado e mostra o motivo na próxima ocorrência; ele não foi exercitado por uma falha real. Nenhuma correção foi feita.

## Emenda 5 — preço que o comprador paga (2026-11-25)

**Status:** Aprovada pelo Diego em 2026-11-25, com as mudanças da consulta ao GPT 6.2 Sol (high). No ar desde 2026-11-25 (main `46f04c11`, `agentes` v9, `ads-campanhas` v35).

**Defeito.** `preco_brl` vem de `price` do `/items/bulk` (`agentes/index.ts`, `lerPrecos`; `_shared/ads/campanhas.ts`, `CAMPOS_ITEM_AGORA`), que não acompanhou as promoções ativas. A fórmula está certa; o preço de entrada, não. A aba Campanhas usa a mesma leitura. O glossário já define o número como "preço vivo, com promoção ativa": o código descumpre a definição. O mesmo defeito foi corrigido em Publicados em 2026-10-20 (ADR-0170).

**Medido (Zaven, 2026-11-25, 17h51 a 18h, só leitura, 127 chamadas).**

- 5 casos do relato, os 5 reproduzidos: `price` 56,90 (4) e 42,75 (1); `sale_price` 53,59 (3), 53,99 (1) e 36,09 (1), iguais ao que o relato viu na página. Os 5 com `promotion_type: lightning`.
- Amostra aleatória de 100 anúncios dos 285 com foto de preço no dia (48 ativos, 26 pausados, 26 encerrados): 61 com `price` acima do `sale_price`, 39 iguais, nenhum abaixo. Desvio nos 61: de 0,4% a 133,8%, mediana 18,5%. `em_promocao` errado em 40. O recorte só dos ativos não foi separado.
- **Só ativos** (segunda amostra aleatória, 80 dos 158 ativos de 285; 95 chamadas, 18h06): 79 com `price` acima, 1 igual; mediana 18,4%, até 77,6%; `em_promocao` errado em 50. Tipos: `lightning` 49, `campaign` 27, `marketplace_campaign` 3, nenhum 1. Dos 285, nenhum tem variações dentro do MLB.
- **SMART** (`marketplace_campaign`; vendas no banco desde o início de cada campanha, consulta limitada a 40 linhas, com repetição por venda que está em mais de uma campanha): nas vendas em que o preço vendido é o promocional, a comissão ficou em 9,9% a 14%, nunca acima de 14%; nas com desconto bancado pelo ML a diferença aparece como comissão menor. A conta sem subsídio é conservadora nessas vendas. Não foi provado em outras categorias nem lojas.
- `sale_price` respondeu 200 nos 100; com 8 em paralelo, 3,2 s no total (metade das chamadas em até 0,24 s; máxima 0,56 s).
- `/prices`: a linha cujo `id` é o `price_id` do `sale_price` traz `conditions.end_time` (3 de 3; fim em 2026-11-26 00h BRT).
- O Conjunto UV já aparecia a 37,19 na foto diária de `sale_price` desde 21/11. Não é cache: o preço é lido a cada chamada.
- Os 5 casos e os 100 da amostra são um MLB por SKU, sem variações dentro: a faixa de preço do painel corresponde a duas promoções do mesmo MLB (Black Friday e Relâmpago), e MLB com variações não foi testado.

**Não medido:** documentação oficial do ML (o site recusou acesso automatizado, 403); preço por nível de fidelidade e cupom; promoção encerrando durante a leitura; outras lojas. Os 56,90 serem resto de preço anterior é inferência.

**Mudanças da consulta (GPT 6.2 Sol, high, sem ver o repositório; aceitas):** prazo total de 20 s e timeout de 5 s por leitura; `429` para as leituras restantes, sem repetir, inclusive as de `/prices`; cache da aba Campanhas com versão e conta ML na chave; `preco_lido_em` por anúncio; `em_promocao` nulo quando metadado e valores divergem; `promocao_fim` só com `price_id` e preço iguais e data futura; vendedor conferido também na aba Campanhas; margem rotulada como do momento. **Recusadas:** margem pelo preço base (o base da calça é 89,90, mas sem a Relâmpago o preço volta a 54,90: a margem base sairia otimista), meta semanal, apagar número de pausado ou de promoção ainda não validada, testes de carga.

**Decisão.**

1. Preço = `GET /items/{id}/sale_price?context=channel_marketplace` por MLB, sem cache, na API **e** na aba Campanhas. `preco_brl` = `amount`; `preco_tabela_brl` = `regular_amount` quando maior; `em_promocao` sai dos dois. `price` e `original_price` deixam de entrar na conta.
2. Só lê `sale_price` de MLB que passou pelo `/items/bulk` com `seller_id` da conexão (Emenda 2). O caminho novo é uma leitura própria; `soDoVendedor` continua recusando tudo que não é bulk.
3. Falha fechada: sem `sale_price` legível, sem número e `motivo: preco_nao_verificado`, sem recorrer a `price`. Na simulação, `preco_atual_brl: null` e a conta com o preço simulado segue.
4. Campos novos: `promocao_tipo` (`metadata.promotion_type`, texto do ML, `null` sem promoção) nas três ferramentas de margem; `promocao_fim` só em `publiai_margem_anuncio`, por `/prices` e `price_id`, `null` quando não souber. Não derruba o preço se falhar.
5. Entra `preco_lido_em`. Não entram `preco_comprador_brl` e `preco_base_brl`: seriam cópia de `preco_brl` e `preco_tabela_brl`.
6. Cota `leiturasDia` (3.000) conta as leituras novas: 1 por MLB, mais 1 por MLB em promoção na consulta pontual. O multiget de preço sai: página do catálogo passa de 6 para até 53; uma varredura da Zaven (285 MLBs) custa cerca de 303. O teto não muda.
7. Na aba Campanhas, `sale_price` só dos anúncios que entram no cálculo (teto 200, 8 em paralelo; cerca de 6 s pela amostra). Os demais seguem sem equilíbrio, como hoje, e sem preço exibido, para não mostrar número que pode estar errado.
8. Fórmula, imposto, tarifa e o limite do cupom do vendedor não mudam. `meli_percentage` continua fora (ADR-0170, decisão 7).

**Alternativas descartadas.** Ler promoções e escolher a vencedora: refaz a regra do ML e a visão por item atrasa (a Relâmpago ativa não veio como `started`). Foto diária do banco: perde Relâmpago. Só a API: divergiria da aba Campanhas. Cache de 15 min: sem cache já cabe na cota.

**Aceite.** Os 5 MLBs com `preco_brl` igual ao `sale_price` na hora (tolerância 0,01) e o mesmo número na aba Campanhas para anúncio em campanha ativa; amostra nova comparada com `sale_price`; Relâmpago com `promocao_tipo` e `promocao_fim`; depois das 00h de 26/11, preço de volta ao da promoção que sobrar; testes com respostas gravadas para: promoção, sem promoção, falha, anúncio de terceiro, cota.

**Aceite (2026-11-25, 19h46 BRT, Zaven).** Arquivos implantados das duas funções iguais ao commit (51 e 43). Os 5 MLBs do relato: `preco_brl` igual ao `sale_price` lido no mesmo minuto (53,59, 53,99 e 36,09), `promocao_tipo: lightning`, `promocao_fim` 2026-11-26 00h BRT; margem da calça Classic 16,4% e ROAS mínimo 6,09, iguais à simulação feita antes da correção. Primeira página do catálogo: 50 anúncios, 0 sem número, `parcial: false`, os 50 iguais ao `sale_price` (tolerância 0,005). 55 chamadas de conferência. **Fim da Relâmpago (2026-11-26, 00h05 BRT):** os 5 voltaram ao preço da Black Friday no ML (54,90 nas 4 calças, 37,19 no conjunto, `campaign`), e a API devolveu o mesmo na hora, com `promocao_fim` 2026-12-01 00h BRT; calça Classic 18,0% e ROAS mínimo 5,56. **Falta:** a aba Campanhas aberta por um usuário (precisa de sessão; não foi chamada).

**Revisão de código (GPT 6.2 Sol, high, duas rodadas).** Corrigidos: cache por conta ML, prazo e parada por 429 divididos com `/prices`, falha na reserva do complemento, relógio do fim. Mantidos por decisão: linha fora do cálculo sem preço na aba Campanhas; a cota do complemento pode ser reservada depois de um 429 sem leitura (até 60 de 3.000; a cota é teto de reserva, como a de tarifas). Veredito final do revisor: REVISAR, só por este último ponto.

**Ajuste pedido no aceite (2026-11-25): status do anúncio.** O aceite do Diego notou um anúncio pausado sem aviso. As três ferramentas de margem passam a trazer `status` (texto do ML: `active`, `paused`, `closed`...), lido num multiget próprio `id,status` pelo mesmo filtro de vendedor; falha deixa `status: null` sem tirar a margem nem marcar `parcial`. Pausado mantém a margem (decisão da consulta: não apagar número correto); as instruções do `initialize` mandam avisar. Custo: +1 leitura por bloco de 20 (página do catálogo de 53 para 56). Leitura separada para não mexer em `buscarItensML`, usado por outras cinco funções.

## Pode ligar em outra loja? (2026-11-25)

**Recomendação: sim, uma segunda loja em piloto, e depois uma por vez, com o roteiro abaixo.** As duas condições do piloto que bloqueavam (vendedor do anúncio e cabeçalho de IP) estão fechadas, o alarme está no ar e a assinatura na chave deixou de ser condição (Emenda 3). Se forem várias lojas em pouco tempo, reavaliar a assinatura **antes** de criar as chaves: hoje só 1 precisaria ser refeita.

Roteiro por loja, com o OK do Diego e autorização do administrador dela:

1. Alíquota confirmada, custo e origem preenchidos (sem isso a resposta é `sem_aliquota`, `sem_custo` ou `sem_origem`, em vez de número).
2. Ligar o módulo `agentes`; o administrador da loja cria a chave.
3. `publiai_loja` confere a conta; a primeira página do catálogo não pode vir com anúncio próprio em `anuncio_indisponivel`. Se houver anúncio de catálogo do Mercado Livre, conferir um: é o caso que a amostra da Emenda 2 não cobriu.
4. Comparar um anúncio com a aba Campanhas; testar SKU e palavra; um MLB dela responde com a chave dela e dá `nao_encontrado` com a chave de outra loja, e vice-versa.

Continua aceito: cache de comissão `promo:lp:v1` compartilhado (exatidão, não vazamento), conexão não revalidada depois da leitura do corpo, limite de 10 conexões não atômico, ChatGPT só com a fatia 2, OpenClaw, Hermes e Muse Code não testados.

## Emenda 6 — v2 (solicitações), passo 1: recorte, comparação de preços, sem número e permissões por chave (PROPOSTA, 2026-11-26)

**Status:** **Aprovada pelo Diego em 2026-11-26**, depois de três revisões (seção "Revisões da proposta"). Medição M1 feita no mesmo dia (seção "Medição M1"). Implementação a seguir; migration, merge e deploy com OK.
**Origem:** `docs/superpowers/specs/2026-11-25-api-agentes-v2-solicitacoes-ideias.md` (ideias 2, 7 e 8 e permissões por chave). "Fatia 2 da API", no vocabulário do Diego, é esta v2; a fatia 2 desta ADR continua sendo o OAuth.

**Decisões do Diego (2026-11-26), registradas para as próximas fatias:**

1. Faturamento e lucro só em chave marcada para isso (permissão `vendas`, criada junto com a ferramenta "meu dia", passo 2).
2. Pedido de preço sem piso de margem: recusa só margem zero ou negativa, mostrando o número (ADR própria do pedido).
3. Pedido futuro aprovado só por administrador da loja.

### Ferramentas (somente leitura, mesma conta de `equilibrioDoMlb`, sem fórmula nova)

**1. Recorte e sem número no catálogo.** `publiai_margens_catalogo` ganha dois argumentos opcionais, que podem ir **juntos** (união: o anúncio entra se atende a um dos dois):

- `abaixo_de_pct` (número finito entre −100 e 100): anúncios com número e `margem_pct` menor que o valor, inclusive prejuízo e zero. Para "abaixo de 18%", 18; para "no prejuízo ou zero", 0,01, e só chamar de prejuízo ou zero o anúncio com `motivo = sem_espaco_para_ads` (um valor maior traria margens positivas junto).
- `sem_numero` (só `true`): anúncios sem número (`margem_pct` nulo), com o `motivo` de cada um (`sem_custo`, `sem_origem`, `sem_dimensao`, `pacote_a_conferir`, `preco_nao_verificado`...), ou seja, o cadastro a corrigir.
- "O que está sem margem e por quê", no sentido amplo (sem número **ou** com margem ≤ 0), cabe numa varredura só: `sem_numero: true` com `abaixo_de_pct` pequeno, por exemplo 0,01. `null` em `abaixo_de_pct` ou `sem_numero` vale como ausente, como no `cursor`. Valor fora da faixa, `NaN` ou `sem_numero` diferente de `true` → `argumento_invalido`.

**Regra da página filtrada.**

- A varredura, o custo e a ordem são os da página atual: 50 anúncios por chamada, em ordem de MLB. O filtro corta a resposta, não a cota.
- **O filtro fica gravado no cursor** (`{ o, d, f }`). A página seguinte o herda, e um filtro diferente do gravado responde `cursor_invalido`. Sem isso, o agente que esquece o filtro na página 2 receberia 50 anúncios sem filtro. O cursor não é assinado: o `f` lido dele passa pelo mesmo validador dos argumentos (inválido → `cursor_invalido`), e a comparação com o filtro pedido usa a forma canônica (`18` = `18.0`). A trava de organização (`o`) não muda.
- Todas as respostas do catálogo passam a trazer, inclusive sem filtro (campos novos, sem tipo condicional):
  - `examinados`;
  - `sem_numero_por_motivo`, só os motivos sem número;
  - `com_margem_ate_zero`, contagem de `sem_espaco_para_ads`, que tem número.

  As contagens e `parcial` valem para a página **lida, antes do filtro**; `anuncios` é o recorte. A página vazia (loja sem anúncios ou fim) também traz as contagens, zeradas.
- **Lista vazia com `proximo_cursor` não é o fim.** A resposta da loja inteira exige seguir o cursor até ele ser nulo e somar as contagens. A regra vai na descrição da ferramenta, do argumento `cursor` e do campo `proximo_cursor`, que o modelo vê a cada passo, e não só no `initialize`.
- Limite conhecido: lojas grandes precisam de muitas chamadas em sequência (Zaven 5, loja maior 8). Cliente com teto de chamadas por turno pode parar antes. O agente deve dizer até onde leu.
- Ao listar, as instruções mandam separar `active` de `paused`/`closed` (o `status` já vem em cada anúncio).

**Por que estender em vez de criar ferramenta:** é a mesma varredura e o mesmo cursor.

**Tamanho da página:** 50, como hoje. Crescer exige medir dois relógios: o leitor de `sale_price` tem prazo fixo de 20 s por requisição (`PRAZO_TOTAL_MS`, `_shared/ml/preco-comprador.ts`), e 100 preços com 8 em paralelo levaram 3,2 s (Emenda 5). Depois disso ainda vêm as tarifas, 4 em paralelo. **Fora desta fatia.**

**2. `publiai_comparar_precos`** (nova).

- Argumentos: `identificador` (igual à margem) e `precos_brl`, de 2 a 5 preços na chamada. Cada um é validado como na simulação e arredondado a 2 casas; repetidos depois do arredondamento são deduplicados, e sobrar um só é aceito. Um preço inválido recusa a chamada inteira com `preco_invalido`.
- Resposta: `{ estado: "ok", lido_em, tarifa_idade_max_horas, resultados: [{ preco_brl, anuncios, referencia }] }`, na ordem pedida. `anuncios` tem a forma de `publiai_simular_margem`.
- Implementação: generalizar `calcular` (`margens.ts`) para uma lista de preços. Alíquota, itens, status, preço atual e cadastro são lidos **uma vez**; a tarifa é consultada por preço, porque comissão e frete mudam por faixa. A simulação vira o caso de um preço só. Nunca cinco `calcular` em sequência.
- Teto em dois cortes, com **100** consultas de tarifa por chamada:
  - antes de qualquer reserva ou leitura, `preços × anúncios × 2 > 100` → `alvo_grande` (cada anúncio tem ao menos uma cor);
  - depois do multiget de itens e antes de ler preços ou reservar tarifas, `preços × cores × 2 > 100` → `alvo_grande`.

  O segundo corte vem depois da reserva de leituras e do multiget, então já gastou essa cota; aceito. Com 2 preços distintos, o primeiro corte limita o alvo a 25 anúncios (até 29 leituras); se a deduplicação deixar 1 preço, passam até 50 anúncios (até 56 leituras) antes do segundo corte. Com 5 preços, isso dá até 10 cores. Nesse caso, as instruções pedem um MLB só e não mandam disparar uma simulação por preço.
- Paralelismo por par (anúncio, preço), com 4 de concorrência no total. Assim, um MLB com muitas cores não fica sequencial.
- Sem "preço para atingir X%": com tarifa por faixa, achar o preço exige busca e muitas consultas.
- Regra no `initialize`: para "qual deixa X%", o agente escolhe o menor preço cuja `referencia.margem_pct` seja ≥ X, comparando o número cru. A tela **trunca** em uma casa (aceite de 23/11), então o cru não aprova nada que a tela mostre abaixo de X. Com `referencia.motivo = anuncio_sem_numero`, não escolhe preço.

**3.** Instruções do `initialize`, descrições, teste e guia (`docs/reference/acesso-de-agentes.md`, `docs/reference/api-agentes.md`) no mesmo commit.

### Permissões por chave

- **Migration** (com OK, aplicada antes do deploy da edge):
  - coluna `permissoes text[] not null default '{margens,catalogo}'`; o padrão mantém a edge antiga funcionando no intervalo;
  - check: `permissoes <@ '{margens,catalogo}' and cardinality(permissoes) >= 1` (só valores conhecidos, sem nulos, ao menos um; repetido não abre nada e não é barrado);
  - as chaves existentes ficam com as duas pelo padrão, que é o comportamento de hoje.
- **Valores agora:**
  - **`margens`**: `publiai_margem_anuncio`, `publiai_simular_margem` e `publiai_comparar_precos`;
  - **`catalogo`**: `publiai_margens_catalogo`, com ou sem filtro, a varredura em massa;
  - `publiai_loja` vale para toda chave;
  - `vendas` só nasce no passo 2, com a ferramenta.
- **Mapa único ferramenta → permissão**, lido na mesma consulta da conexão (`buscarConexaoPorHash`) e aplicado em `tools/list` (mostra só o permitido) e em `tools/call`.
  - **Ordem em `tools/call`:** ferramenta existe (senão `-32602`) → chave tem permissão → argumentos e cursor → negócio. Assim, uma chave sem `catalogo` não usa o cursor para testar nada.
  - O mapa é um campo obrigatório `permissao: 'margens' | 'catalogo' | null` em cada ferramenta (`mcp.ts`), `null` só em `publiai_loja`: o compilador cobra toda ferramenta nova.
  - Lista vazia, valor desconhecido ou `permissoes` que não seja lista não libera nada (`LinhaConexao` e o resultado da autenticação ganham o campo).
  - Sem permissão → `estado: "sem_permissao"`, com `isError: true` (não 401: a chave é válida). A mudança vale na chamada seguinte.
  - O texto do `initialize` não muda por chave; `tools/list` e `sem_permissao` bastam.
- **Chave nova:** as duas permissões marcadas por padrão; o administrador desmarca na criação. Criar e alterar usam o mesmo validador (só valores conhecidos, ao menos um; ausente = padrão); hoje `validarNova` só trata nome e validade.
- **Mudar depois:** ação nova na edge `agente-conexoes`, com os portões que ela já tem (organização do JWT, sessão de suporte recusada, só administrador, módulo ligado). O update filtra `org_id` da sessão, `id` e `revogada_em is null`, e exige uma linha afetada, como a revogação já faz (`conexoes.ts`). Inexistente, de outra organização ou revogada responde igual. O corpo do pedido não escolhe organização.
- **O que `catalogo` protege e o que não protege** (dito na tela e no guia):
  - **Protege:** impede a varredura da loja inteira em poucas chamadas.
  - **Não protege:**
    - chave só com `margens` ainda vê custo e margem de anúncios por MLB, SKU ou palavra (até 60 por alvo);
    - essa chave ainda gasta a cota diária da loja.
  - As cotas são contadores próprios do acesso de agentes (`agt:` no Redis) e não afetam o app nem a aba Campanhas.
- **Auditoria:**
  - sem migration: a tabela só tem `ferramenta`, `alvo` e `resultado`, sem check;
  - no catálogo, `alvo` = modo do filtro efetivamente aplicado (`abaixo_de:18`, `sem_numero` ou `abaixo_de:0.01+sem_numero`), inclusive o herdado do cursor: a resposta traz `filtro` com essa forma canônica; sem filtro, nulo como hoje; argumento inválido grava só `argumento_invalido`;
  - em `comparar_precos`, `alvo` = alvo canônico, como em `simular` (o número de preços não é gravado);
  - grava `sem_permissao`; nunca o título.
- **Ordem de deploy obrigatória:** migration → edge `agentes` → edge `agente-conexoes` → front (o front sai com o merge na main, que dispara o deploy no Render). Por quê:
  - edge antes da migration: a coluna `permissoes` não existe e a edge responde 503/500;
  - `agente-conexoes` antes de `agentes`: emite chave restrita que a MCP antiga não respeita;
  - front antes de `agente-conexoes`: a lista de chaves quebra e a tela pode criar chave com acesso total.
- **Não muda:**
  - a organização vem só da conexão; filtro e preços não recebem organização;
  - cursor de outra organização continua `cursor_invalido`;
  - isolamento, limites e somente leitura;
  - nenhuma permissão dá escrita.

### Cota e tempo

**Medido** (2026-11-26, SQL só leitura em produção, sem chamada ao ML): MLBs publicados por loja, pai e filhos, distintos.

| Loja | MLBs publicados |
|---|---|
| Loja maior | 374 |
| Zaven | 247 |
| Outras quatro lojas | 113, 84, 29 e 5 |

Só um MLB (da loja maior) é do modelo legado com variações no cadastro (17 linhas). Só a Zaven tem o módulo ligado.

**Inferência pela fórmula do código** (`calcular` em `_shared/agentes/margens.ts`; não medida):

- **Fórmula:** a reserva é feita por página de 50: `2 × ⌈página/20⌉ + página` leituras e `2 × cores` tarifas. As duas são reservadas **antes** do cache e do cadastro, então um anúncio que vai sair `sem_custo` também gasta reserva.
- **Varredura completa:**

| Loja | Leituras (teto 3.000 por dia) | Tarifas (teto 5.000 por dia) |
|---|---|---|
| Zaven | ~277 (4 × 56 + 53) | ~494 |
| Loja maior (374 MLBs) | ~420 (7 × 56 + 28), cerca de 7 varreduras por dia | ~780 |

- **O que o cache muda:** acerto de cache reduz tempo e carga no ML, não a cota.
- **Teto de tamanho:** uma loja acima de cerca de 2.700 MLBs não caberia numa varredura por dia.

**Não medido:** tempo por página e da varredura completa na edge; tarifa fria (preço inédito), que é o caso da comparação; a loja maior. O tempo da Zaven **não** será extrapolado para a loja maior, que tem o único MLB com 17 variações.

### Medição M1 (2026-11-26, 09h22 de Brasília, Zaven)

Com OK do Diego, pelo conector do claude.ai com a chave da Zaven (a própria edge `agentes`, `v10`). Só GET no ML; nada escrito. Duração lida em `execution_time_ms` do log do gateway (`function_edge_logs`), 10 pedidos, todos 200.

**Medido:**

| Chamada | Tempo na edge |
|---|---|
| Catálogo, páginas 1 a 5, em sequência (cursor nulo na 5ª) | 1.677, 1.098, 1.099, 1.048 e 931 ms (soma 5,9 s) |
| Simulação de `MLB5419187671` com 5 preços inéditos (57,37 a 66,83), em sequência | 824, 616, 602, 533 e 532 ms |

- Todas as páginas vieram com `parcial: false`, sem anúncio sem número e sem `erro_tarifa`. A segunda passada nos MLBs com erro não foi necessária.
- As 5 simulações vieram com número.

**Não medido:**

- se o cache de tarifas estava quente: o acerto não é registrado, e os preços do catálogo já existiam antes;
- o tempo por fase (cadastro, preço, tarifa);
- a rajada de 100 tarifas frias em paralelo da comparação;
- a loja maior.

**Inferência:** uma página de 50 leva cerca de 1 a 1,7 s; a loja inteira da Zaven, cerca de 6 s somando as chamadas. A cota e o tempo não impedem o recorte página a página, que pode ser prometido. O que limita o recorte é o agente seguir o cursor, e não a edge. Página maior continua fora desta fatia, como decidido.

### Pedido de OK (antes de qualquer código)

1. **Aprovar esta emenda** ou ajustá-la.
2. **Medição M1 na Zaven** (já autorizada no piloto), pela chave da Zaven e a própria edge `agentes`. Tudo GET; nada escrito.
   - **a) Catálogo inteiro (5 páginas, em sequência).** Anotar por chamada: duração e status no log do gateway, `parcial` e quantos `erro_tarifa`. Depois, uma segunda passada só nos MLBs com erro (a Emenda 5 viu falha transitória na rajada fria). Anotar também se o cache de tarifas já estava quente: a aba Campanhas aberta nas últimas 8 h aquece o cache.
   - **b) Tarifa fria.** Simular 5 preços inéditos num MLB, como substituto da comparação, que ainda não existe. Duração de cada simulação.
   - **Custo estimado:** ~277 leituras e até ~494 tarifas em (a); ~15 leituras e ~10 tarifas em (b).
   - **Limite:** o tempo por fase (cadastro, preço, tarifa) não aparece no log do gateway. Só sairia com registro novo na edge, o que exige deploy e fica fora de M1.
3. **Loja maior:** sem medição agora. Só quando ela ligar o módulo pelo roteiro de "Pode ligar em outra loja?" (autorização do cliente, ADR-0092). A medição real de `comparar_precos` entra no aceite da implementação.

**Classificação: crítica** (autorização por chave e migration). Depois da aprovação: plano curto, TDD, revisão independente do código (Codex Sol high) antes do merge.

### Revisões da proposta

Pacote sanitizado, com lojas anonimizadas e sem `.env`.

**1. Grok 4.7 xhigh (2026-11-26): APROVAR COM AJUSTES.** Aplicado:

- regra da página filtrada (o revisor a marcou como bloqueador);
- regra de escolha na comparação;
- teto pela reserva de tarifas;
- validação dos argumentos;
- permissão e auditoria;
- M1 sem extrapolar para a loja maior;
- página maior só com os dois relógios medidos.

Os dois filtros eram excludentes por sugestão dele; a revisão seguinte os uniu (abaixo).

**2. Gemini 4 Carbon high (2026-11-26; o Carbon não tem xhigh no cursor-agent), sem ver o parecer do Grok: APROVAR COM AJUSTES.** Conferido no código antes de aceitar.

Aceitos:

- **marcados como bloqueador pelo revisor:**
  - teto em dois cortes, o primeiro antes de qualquer leitura (as cores só se conhecem depois do multiget);
  - `default` na migration e update preso a `org_id` e `revogada_em is null`;
  - ordem existe → permissão → argumentos;
- **demais aceitos:**
  - filtro gravado no cursor;
  - filtros combináveis numa varredura só;
  - contagens separando sem número de margem ≤ 0, sempre presentes;
  - regra de paginação também na descrição do campo;
  - teto de 200 para 100 e paralelismo por par (anúncio, preço);
  - formato da resposta da comparação;
  - `calcular` generalizado para uma lista de preços;
  - conta de leituras por página (277 e 420, antes 273 e 412);
  - tarifa fria e cache quente em M1;
  - auditoria só depois de validar;
  - separar `active` ao listar.

Recusados:

- **Comparar com arredondamento de tela.** A tela trunca, não arredonda; o número cru é o que não aprova nada abaixo da meta.
- **`initialize` diferente por permissão.** É código a mais; `tools/list` e `sem_permissao` já cobrem.

**3. Fable 5.2 (2026-11-26, autorizado pelo Diego, subagente local lendo o código no worktree), última rodada: APROVAR COM AJUSTES, sem bloqueador.**

Conferiu contra o código as contas (277, 420, 494, 780, M1(b)), o `default` da migration, a ausência de cache da conexão, o update preso à organização e a comparação fechada na organização. Não achou caminho para contornar a permissão.

Confirmou os aceites e as recusas anteriores, nenhum revertido.

Aplicado:

- frase contraditória do prejuízo, agora 0,01 e `sem_espaco_para_ads`;
- filtro do cursor validado e comparado em forma canônica;
- formato da auditoria em `alvo`, sem gravar o número de preços;
- mesmo validador de permissões em criar e alterar;
- campo obrigatório `permissao` por ferramenta;
- permissões que não são lista negam tudo;
- check com `<@` e `cardinality`;
- contagens também na página vazia;
- deduplicação de preços;
- custo do segundo corte registrado.

**Ele registrou como inferência:**

- 100 tarifas frias, 4 em paralelo, podem repetir a falha transitória da Emenda 5, e a M1(b), que roda em sequência, não mede essa rajada. Fica para o aceite da implementação.
- Não chamar `campanhas.ts` por fora: `detalheEquilibrioDoMlb` já recebe o preço e é chamada por par dentro de `calcular`.

Os ajustes não passaram por nova rodada.

### Implementação, deploy e aceite parcial (2026-11-26 e 27)

Plano: `docs/superpowers/plans/2026-11-26-agentes-v2-passo-1.md` (6 tarefas, subagente por tarefa com revisão de cada uma; Opus nas tarefas de autorização, migration e `calcular`, Sonnet nas demais). Revisão final do branch: Codex gpt-6.2-sol high, pacote sanitizado (lojas anonimizadas, sem `.env`), veredito REVISAR com 1 bloqueador e 3 importantes, todos corrigidos e conferidos por um revisor Opus: permissão desconhecida na linha passou a negar tudo; a auditoria grava o filtro herdado do cursor (campo `filtro` na resposta); instrução de "sem margem e por quê" no sentido amplo; ordem de deploy acima. Onze achados menores ficaram adiados (nenhum de segurança ou contrato).

**Deploy (2026-11-27, 07h48 de Brasília):** migration `20261126125330` testada antes em transação desfeita (`TESTE_OK`) e aplicada por `db push`; `db:check` alinhado; coluna com default `{margens,catalogo}`, check ativo e nenhuma linha fora do padrão. `agentes` v11 (`verify_jwt` falso) e `agente-conexoes` v4 (`verify_jwt` verdadeiro), 58 de 58 arquivos baixados iguais ao commit. Merge fast-forward na `main` em `00d01014`, CI verde (`frontend`, `backend-lint`).

**Aceite parcial (Zaven, pelo conector do claude.ai desta sessão):**

- Catálogo sem filtro: resposta com `examinados: 50`, `sem_numero_por_motivo: {}`, `com_margem_ate_zero: 0`, `filtro: null` e margens iguais às da M1 (ex.: `MLB5419187671` 17,9964%).
- O conector desta sessão guardou a lista de ferramentas antiga e mandou `abaixo_de_pct` como texto: a edge recusou com `argumento_invalido` e a auditoria gravou `erro` com alvo nulo, como especificado.

**Aceite completo (2026-11-29, Zaven, conduzido pelo Diego em conversas novas do claude.ai e do Claude Desktop; auditoria conferida por SQL só leitura):**

- **Recorte:** "abaixo de 18%" leu o catálogo até o cursor nulo (5 páginas). Margens iguais às da M1: camisas 17,996%, calças skinny 17,993%, Jeans Escuro 16,17%, Sarja 12,63% a 14,05%.
- **Sem número:** nenhum anúncio sem margem calculada e nenhum com margem ≤ 0.
- **Erro de soma do agente:** o modelo somou as páginas como "197 examinados". O certo é 50 + 50 + 50 + 50 + 47 = 247, igual à contagem do banco. A API devolve as contagens por página. A soma entre páginas fica a cargo do agente e não é garantida.
- **Permissões:** chave "Claude Desktop" alterada pela tela para só `margens`.
  - Catálogo: `sem_permissao`, auditado às 18h12. O agente avisou e não tentou outra ferramenta.
  - `publiai_margem_anuncio` de `MLB5419187671`: `ok`, 17,996%.
  - A chave voltou para `{margens,catalogo}`.
  - O cliente chamou o catálogo mesmo com a ferramenta fora de `tools/list`. Inferência: lista guardada pelo aplicativo. Foi recusado no servidor.
- **Comparação:** `MLB5419187671` com 55,70, 57,37 e 61,17 deu 17,996%, 19,860% e 23,720%. São os mesmos números das simulações da M1. O agente escolheu 61,17 para 20%.
  - Antes do `ok`, houve uma chamada `erro` sem alvo, pelo registro um argumento inválido, corrigida pelo próprio cliente na segunda tentativa.
  - O argumento enviado não é guardado.

**Não verificado:** criação de chave nova com uma permissão só (coberta por teste), outros clientes e outra loja.

## Emenda 7 — v2, passo 2: "meu dia", vendas e permissão `vendas` (PROPOSTA, 2026-11-29)

**Status:** **Aprovada pelo Diego em 2026-11-29** (decisões a–e do Pedido de OK), depois das revisões do Codex e do Grok. Medição autorizada no mesmo dia.

**Origem:**
- ideia 1 de `docs/superpowers/specs/2026-11-25-api-agentes-v2-solicitacoes-ideias.md` ("Tenho 5 minutos. O que merece minha atenção hoje?");
- decisão 1 da Emenda 6: faturamento e lucro só em chave marcada.

### Reaproveitamento (o cálculo já existe)

O resumo diário do Telegram (ADR-0190) calcula tudo só a partir do banco, sem chamada ao Mercado Livre. `montarDadosResumo` (`_shared/notificacoes/gerencial/resumo-io.ts`) traz:
- vendas de ontem e do mês fechado em ontem, com lucro e cobertura;
- os mais lucrativos;
- atenção: venda com prejuízo, abaixo do mínimo, sem custo;
- estoque acabando nos campeões;
- devoluções com valor estornado e prazo;
- promoções com prejuízo ou prazo;
- frete que subiu.

O bot responde `/hoje`, `/mes` e `/ontem` com `consultarHoje`, `consultarMes` e `consultarOntem` (`consultas.ts`; `telegram-bot/handler.ts`). Nenhuma fórmula nova: o lucro é o "Lucro (do pedido)" da tela, ao centavo (ADR-0190 D-2). A única diferença registrada é a alíquota não confirmada: lucro `null` aqui, imposto 0 na tela.

### Ferramentas novas (somente leitura, permissão `vendas`)

**1. `publiai_meu_dia`** (sem argumentos): o dia anterior fechado (fuso de São Paulo).

- **Números do dia:** os KPIs de ontem e do mês fechado em ontem, como no resumo das 8h.
- **`atencao`:** uma lista de **cartões, um por seção**, sempre na mesma ordem e sem corte em 3.
  - **Cada cartão traz:**
    - `secao`;
    - `quantidade`;
    - até 3 nomes de produto, no mesmo limite do Telegram (`mensagens.ts`, `MAX_LINHAS`);
    - o valor em reais, quando houver;
    - `estado`: `ok`, `vazio` ou `indisponivel`.

    `indisponivel` vale quando a leitura daquela seção falhou ou o volume estourou. Nunca vira "nada a fazer".
  - **Ordem dos cartões:**
    1. devolução com prazo, separando vencida de "nas próximas 48 h" (hoje o dado mistura as duas: separar na leitura);
    2. campeão de lucro com estoque zerado ou acabando em menos de 7 dias;
    3. venda de ontem com prejuízo;
    4. promoção ativa com prejuízo;
    5. promoção com prazo de adesão perto (oportunidade, separada do prejuízo);
    6. venda abaixo do preço mínimo;
    7. frete que subiu;
    8. vendas sem custo cadastrado.
  - O agente apresenta os cartões com estado `ok` e quantidade maior que zero, na ordem recebida, e não cria seção. Lista sem item = nada detectado **nas seções apuradas**.
- **Diferença deliberada para o Telegram:** promoção e prazo são lidos na hora da chamada. Às 18h, a resposta não é a mensagem das 8h. Os números de venda do dia fechado são os mesmos.

**2. `publiai_vendas`** (`periodo`: `hoje` ou `mes`), com os mesmos números do `/hoje` e do `/mes`:

- **`hoje`:**
  - faturamento, pedidos, ticket e lucro do dia até agora;
  - comparado com ontem até a mesma hora (`janelaOntemAteAgora`).
- **`mes`:**
  - o mês corrente até agora;
  - comparado com o mês anterior até o dia equivalente, sem lucro do mês anterior (o cálculo atual não o faz).

**Contrato comum:**

- **Datas:** `periodo` (início e fim em ISO), `fuso` e `apurado_em`.
- **Lucro:** `null` com a alíquota não confirmada (ADR-0055).
- **`cobertura`:** exatamente o `LucroPeriodo` de hoje.
  - Traz valores em reais por motivo (sem custo, sem imposto), pedidos com frete não lido e o aviso de custo estimado.
  - Não traz "quantos itens por motivo", que não existe no cálculo.
- **`volume_alto`:** estado próprio, equivalente ao `TEXTO_VOLUME` do bot. Hoje o `catch` do MCP o transformaria em `indisponivel`.
- **Saída por lista explícita de campos (allowlist):** valores, contagens, nomes de produto (cortados a 80 caracteres) e SKU do estoque.
  - Nunca entram `orderId`, `packChave`, linha de devolução, comprador, endereço ou número de pedido.
  - A lista vale também para o que vai ao cache.
  - O aviso de dado não confiável continua; ele não garante que o texto do produto não traga dado pessoal.
- **Auditoria:** `alvo` = `ontem:<AAAA-MM-DD>`, `hoje` ou `mes`. Nunca título nem SKU.
- **Sem token de ML:** essas ferramentas não passam por `depsMargens` (que abre token do Mercado Livre). A edge passa só o `orgId` da autenticação, nunca vindo de argumento.
  - Chamar `processarJobResumo` sem `orgId` enfileira o resumo de todas as lojas, então ele não é usado.
  - O código chama `montarDadosResumo`, `consultarHoje` e `consultarMes` diretamente.

### Permissão `vendas`

- **Duas listas no código:** separar `PERMISSOES_ACEITAS` (`margens`, `catalogo`, `vendas`) de `PERMISSOES_PADRAO` (`margens`, `catalogo`).
  - Hoje `validarNova` usa a lista inteira quando o campo vem omitido (`conexoes.ts:26`). Só acrescentar `vendas` a ela daria a permissão às chaves novas criadas por cliente antigo, mesmo com a caixa desmarcada.
  - Omitir `permissoes` = só `margens` e `catalogo`, no banco, na edge e na tela.
- **Migration:**
  - um único `alter table`, com `drop constraint` e `add constraint`, check `permissoes <@ '{margens,catalogo,vendas}' and cardinality(permissoes) >= 1`;
  - default intocado (`{margens,catalogo}`) e **nenhum `update`**;
  - o padrão `exception when duplicate_object` da migration anterior não troca um check que já existe, por isso não é reaproveitado.
- **Tela:** terceira caixa "Vendas e lucro (faturamento, lucro e o resumo do dia)", desmarcada na criação. Ausente no JSON = desmarcada.
- **Ordem de deploy:** a mesma da Emenda 6 (migration → `agentes` → `agente-conexoes` → merge).
  - No rollback, uma edge antiga lê uma lista com `vendas` como inválida e tranca a chave (só `publiai_loja`). Ela fecha, não abre.
- **Delegação revalidada:**
  - O Telegram confere, a cada comando, administrador ativo e chat privado (ADR-0190).
  - A chave confere o administrador só na emissão.
  - Para as ferramentas `vendas`, a edge passa a conferir a cada chamada que quem criou a chave **continua administrador ativo da loja**. Se não, responde `sem_permissao`.
  - Custo: uma leitura a mais por chamada.
- **Isolamento na RPC de custo:**
  - `platform_org_cost_catalog` filtra `variacoes.org_id`, mas junta `familias` só pelo id.
  - Medido em 2026-11-29 (SQL só leitura): 0 de 15.622 variações apontam para família de outra loja.
  - O trigger `validar_variacao_no_tenant` barra criar ou alterar uma variação cruzada. O caso só aparece movendo a família de lote, por isso o filtro na RPC continua útil. A migration acrescenta `f.org_id = p_org` ao join, sem mudar nenhum resultado atual.
  - Itens ligados por `venda_id` (onda final, 2026-11-29; medido: 0 de 11.399 itens e 0 de 11.382 custos cruzados): o embed `ml_vendas_itens` de `metrics-repository.ts` passa a trazer `org_id`, e `normalizeSales` descarta o item de outra loja (filtro que antes nunca disparava); o CTE `sold` da RPC ganha `i.org_id = p_org`.

### Custo e carga

**Medido (2026-11-29, log do gateway, últimas 24 h):**
- `resumo-diario`: 6 execuções (o disparo agendado e um resumo por loja, este já com o envio ao Telegram), mediana 7,4 s, máximo 10,3 s;
- `telegram-bot`: 288 pedidos (comandos e outras mensagens misturados), mediana 2,6 s, máximo 8,7 s.

**Inferência:**
- "meu dia" lê o dia fechado mais 30 dias de vendas;
- `mes` lê o mês inteiro de itens;
- `kpisPeriodo` dispara 4 RPCs por chamada, embora cada resposta use 2: cortar as que não servem.

O limite de 60 por minuto é **por conexão**: cinco chaves da mesma loja somam 300. Ele não protege o banco compartilhado (mesmo risco da Emenda 3).

**Proposta:**
- **Cache:** 10 minutos no Redis, com chave `org + ferramenta + janela canônica` (dia de São Paulo, para "ontem" virar à meia-noite). A permissão é conferida antes de qualquer acerto de cache.
- **Uma execução por vez** por chave de cache: a segunda chamada espera o resultado da primeira.
- **Teto diário de recálculos caros por loja**, separado das 60 por minuto, que fecha quando o Redis falha. Valor a definir pelo Diego depois da medição.

**Medir antes de prometer** (com OK, só leitura de banco, sem token de ML):
- p50 e p95 só do cálculo de `montarDadosResumo` e de `consultarMes`, a frio e com cache;
- linhas lidas;
- se `VolumeAcimaDoLimite` dispara na loja de maior volume de vendas;
- o tempo no horário do resumo das 8h.

O tempo do gateway acima inclui o envio ao Telegram.

**Medição autorizada (2026-11-29, 21h de Brasília).**

Feita por script local (Mac → banco de produção), só leitura, com a conexão de serviço e sem token do Mercado Livre. Cada consulta rodou 3 vezes seguidas, e só tempo e contagens foram guardados. O tempo inclui a latência da rede até o banco; não é o tempo dentro da edge.

| Loja | `meu_dia` (montarDadosResumo) | `vendas` mês | `vendas` hoje |
|---|---|---|---|
| Loja de maior volume (3.171 vendas em 30 dias; 2.529 pedidos no mês) | 6,8 s a frio; 4,7 e 4,6 s | 2,5, 2,5 e 2,3 s | 0,36 a 0,40 s |
| Zaven (180 vendas em 30 dias; 144 pedidos no mês) | 2,0 s a frio; 1,3 e 1,3 s | 0,5 s | 0,36 a 0,40 s |

- `VolumeAcimaDoLimite` não disparou. O teto é de 5.000 vendas por janela; a loja maior tem 3.171 em 30 dias.
- **Inferência:**
  - O tempo cabe numa chamada de ferramenta.
  - Sem cache, uma chave que repete "meu dia" ocupa o banco cerca de 5 s por chamada na loja maior. Por isso o cache de 10 minutos e o teto diário seguem necessários.
  - O valor do teto fica com o Diego.
- **Não medido:** o tempo dentro da edge, as chamadas simultâneas e o horário das 8h (quando o resumo agendado roda para todas as lojas).

### Instruções do `initialize` (a acrescentar)

- **"O que merece minha atenção hoje" ou "como foi ontem":** `publiai_meu_dia`. Mostre os cartões com estado ok e quantidade maior que zero, na ordem recebida, sem criar seção. Cartão `indisponivel`: diga que aquela parte não pôde ser lida.
- **"Como estão as vendas hoje / no mês":** `publiai_vendas`. Diga com o que está comparando (ontem até a mesma hora; mês anterior até o dia equivalente).
- **Lucro:**
  - `null`: diga que falta confirmar a alíquota.
  - `cobertura` com valores: diga quanto ficou de fora e por quê, nunca estime.

### Fora deste passo

- Pedido de preço (passo 4), Ads (passo 3), reposição e promoções (passo 5).
- A API de escrita de estoque pedida por um cliente em 29/11 é tarefa separada, fora da v2.

### Revisões da proposta (2026-11-29)

Pacote sanitizado (lojas anonimizadas, sem `.env`); um revisor sem ver o outro.

- **Codex gpt-6.2-sol high: REVISAR.** 2 bloqueadores, ambos aplicados acima:
  - `PERMISSOES_PADRAO` separado das aceitas;
  - isolamento e saída por lista explícita, com o join da RPC de custo.

  Também aplicados:
  - paridade explicada por período;
  - cobertura em reais, não em itens;
  - devolução vencida separada da próxima;
  - promoção no prejuízo separada da oportunidade;
  - seção indisponível explícita;
  - uma execução por vez e teto por loja;
  - cortar as RPCs de KPI que não servem;
  - revalidar o administrador a cada chamada.
- **Grok 4.7 xhigh: APROVAR COM AJUSTES.** 2 bloqueadores, ambos aplicados acima:
  - migration com `drop` e `add` do check, sem `update`;
  - o cache não é o limite do banco.

  Também aplicados:
  - fila de 3 trocada por cartões por seção;
  - comparação do `/hoje` corrigida;
  - estado `volume_alto`;
  - auditoria por período;
  - sem `depsMargens`;
  - listas no teto de 3 nomes.

  Conferido no código: `exigirModulo` fecha em `false` quando a leitura falha (`_shared/produto/modulo.ts`). A dúvida dele não procede.
- Os ajustes não passaram por nova rodada.

### Pedido de OK

1. **Aprovar esta emenda ou ajustar.** Decisões que recomendo:
   - (a) duas ferramentas com a permissão `vendas`;
   - (b) `vendas` desmarcada por padrão e nunca dada por omissão;
   - (c) cartões por seção, em vez de 3 prioridades;
   - (d) administrador revalidado a cada chamada;
   - (e) cache, uma execução por vez e teto diário por loja.
2. **OK para medir o tempo do cálculo na loja de maior volume.** É só leitura de banco, por script local com a conexão de serviço e sem token do Mercado Livre. Rodo cada consulta 3 vezes e guardo só tempo e quantidade de linhas, nunca o conteúdo.

**Classificação: crítica** (dado financeiro, permissão nova e migration). Depois da aprovação: plano curto, TDD, revisão independente do código (Codex Sol high) antes do merge.

### Implementação e deploy (2026-11-29)

**Processo:**
- Plano: `docs/superpowers/plans/2026-11-29-agentes-v2-passo-2.md`, revisado pelo Codex gpt-6.2-astra high.
- Execução: 4 tarefas, cada uma com subagente e revisão própria (Opus nas críticas, Sonnet na tela).
- Revisão final do branch: Codex gpt-6.2-sol high, com pacote sanitizado. Veredito REVISAR, com 2 bloqueadores e 3 importantes, todos corrigidos e conferidos por um revisor Opus:
  - a tela reabria "Nova conexão" com `vendas` marcada;
  - itens e custos de outra loja podiam ser ligados a uma venda pelo `venda_id`. O filtro existente em `normalizeSales` nunca disparava, porque faltava `org_id` no embed. Correção recomendada pelo GPT Sol, consultado na dúvida;
  - a trava passou para 60 s, a gravação só acontece se a chamada ainda tiver a trava, e `volume_alto` vai ao cache;
  - em `hoje`, `periodo.ate` passou a ser o instante da chamada;
  - valores por item e `venda_frete_nao_lido_brl`.
- **Medido para o filtro de loja (SQL só leitura):** 0 de 11.399 itens e 0 de 11.382 custos ligados a venda de outra loja; o trigger `ml_vendas_itens_org_default` existe.

**Deploy (2026-11-29, cerca de 21h50 de Brasília):**
- **Migration `20261129232437`:**
  - testada antes em transação desfeita (`TESTE_OK`: mesmo md5 do catálogo de custo da maior loja; `vendas` aceita; valor inválido recusado; vínculo cruzado sintético excluído);
  - aplicada por `db push`, com `db:check` alinhado;
  - check com `vendas`; default `{margens,catalogo}`; nenhuma chave com `vendas`; RPC executável só por `service_role`.
- **Edges (9 no ar), 302 de 302 arquivos baixados iguais ao commit, `verify_jwt` conforme o `config.toml`:**
  - `agentes` v12 e `agente-conexoes` v5;
  - `telegram-bot` e `resumo-diario`;
  - as que importam `metrics-repository.ts`: `materializar-metricas`, `platform-admin`, `fechar-mes-plataforma`, `notificar-carrinho` e `sync-venda`.
- **Merge:** a `main` recebeu 5 commits de kits de outra sessão, por merge sem conflito, e foi para `0d37ef32` por fast-forward, com CI verde. O front saiu em produção nesse commit.

**Paridade em produção (2026-11-29, 21h57)** — código do branch contra o banco real, só leitura, com cache em memória e sem debitar o teto; compara com o caminho do Telegram no mesmo instante:

| Loja | Meu dia: pedidos de ontem | Meu dia: mês | Vendas hoje (comparação) | Vendas mês (anterior) |
|---|---|---|---|---|
| Zaven | 8 = 8 | 140 = 140 | 7 = 7 (8 = 8) | 147 = 147 (0 = 0) |
| Loja de maior volume | 68 = 68 | 2.471 = 2.471 | 73 = 73 (64 = 64) | 2.544 = 2.544 (1.630 = 1.630) |

- Faturamento e lucro foram iguais em todas as comparações.
- Nenhum campo de pedido, pacote ou loja apareceu na resposta.

**Aceite pela edge real (2026-11-30, 08h18 de Brasília), autorizado pelo Diego.**

- **Chave temporária:**
  - da Zaven, só com `vendas`, criada no nome do mesmo administrador da chave "Claude Desktop";
  - segredo só na memória do script;
  - revogada no fim. A chamada seguinte com ela respondeu 401.
- **Na chave "Claude Desktop":** `vendas` foi gravada para o teste e retirada em seguida; ela voltou a `{margens,catalogo}`.

| Teste | Resultado |
|---|---|
| `tools/list` com só `vendas` | `publiai_loja`, `publiai_meu_dia`, `publiai_vendas` |
| `publiai_margens_catalogo` sem permissão | `sem_permissao`, `isError: true` |
| `publiai_meu_dia` (dia 29/11) | `ok`; 9 pedidos ontem e 148 no mês, iguais ao caminho do Telegram no mesmo momento; cartões "estoque acabando" 5 e "abaixo do mínimo" 6, iguais; nenhum campo de pedido, pacote ou loja |
| `publiai_vendas` `hoje` | `ok`; 0 pedidos, comparados com 1 de "ontem até 08:18", iguais ao Telegram; `periodo.ate` igual a `apurado_em` |
| `publiai_vendas` `ano` | `periodo_invalido` |
| Auditoria | as 4 chamadas, com alvo `ontem:2026-11-29`, `hoje` ou nulo |

- **Resumo diário das 8h de 30/11:** já com o código novo, 6 execuções, todas 200 (mediana 6,3 s, máximo 10,4 s, log do gateway).
**Aceite no cliente real (2026-11-30, 08h46 a 08h48, Claude Desktop do Diego, a pedido dele):**

- **Montagem:**
  - `vendas` gravada por SQL na chave "Claude Desktop" para o teste e retirada no fim; a chave voltou a `{margens,catalogo}`;
  - perguntas feitas numa conversa nova, pelo controle do computador.

**Resultados:**

- **"O que merece minha atenção hoje na Zaven?"** → `publiai_meu_dia` (`ontem:2026-11-29`, `ok`). O agente apresentou:
  - 9 pedidos, R$ 423,33, ticket R$ 47,04 e lucro R$ 85,14 ontem;
  - 148 pedidos e R$ 8.036,88 no mês, e outubro zerado;
  - os cartões "estoque acabando" (5) e "abaixo do mínimo" (6), com os valores por item de R$ 6,56, R$ 9,00 e R$ 9,57;
  - as seções vazias citadas como sem pendência.

  Todos os números são iguais ao caminho do Telegram no mesmo minuto.
- **"E como estão as vendas hoje?"** → `publiai_vendas` (`hoje`, `ok`): 0 pedidos e R$ 0,00 até 08:48, comparados com 1 pedido e R$ 44,75 de ontem até a mesma hora. Iguais ao Telegram.
- **Observado:** antes do "meu dia", o agente chamou `publiai_margens_catalogo` duas vezes por conta própria (`abaixo_de:0` e `sem_numero`), consumindo cota sem o usuário pedir. A instrução "não chame ferramentas além do necessário" não segurou. Fica para avaliar no próximo passo.

**Não testado:** a tela de permissões aberta por um administrador (coberta por teste automático) e a loja de maior volume pela edge (a paridade dela foi conferida pelo código, só leitura).

## Emenda 8 — v2, passo 3: Ads (leitura), permissão `ads` e ferramenta não pedida (PROPOSTA, 2026-11-30)

**Status:** **Aprovada pelo Diego em 2026-11-30**, com as decisões (a) a (g) como recomendadas no Pedido de OK, depois da revisão do Codex. M2 autorizada e feita no mesmo dia (abaixo). Implementação a seguir; migration, merge e deploy com OK.

**Origem:**
- ideia 4 de `docs/superpowers/specs/2026-11-25-api-agentes-v2-solicitacoes-ideias.md` ("onde gastei em Ads abaixo do ROAS mínimo?"), o motivo original da API;
- ajuste do passo 2: no aceite de 30/11, o agente chamou o catálogo duas vezes sem o usuário pedir.

**Decisões do Diego já tomadas, valem daqui em diante:**
1. Faturamento e lucro só em chave marcada.
2. Pedido futuro sem piso de margem (recusa só margem ≤ 0), aprovado só por administrador da loja.
3. Teto de recálculos caros de `vendas`: 200 por dia por loja.

### O que já existe (lido no código em 2026-11-30)

- **Coleta no banco:** `coletar-ads-ml`, todo dia às 11h17 de Brasília, para **toda** loja com conta do ML (não depende do módulo `ads`). Relê os últimos 15 dias, porque o ML ainda atribui vendas a eles.
  - `ml_ads_conta_dia`: série diária do anunciante (gasto, cliques, impressões, receita direta e total);
  - `ml_ads_grupo_dia`: o mesmo por grupo de anúncios, com unidades;
  - `ml_ads_grupo`: tipo, status e `external_id` (no tipo FAMILY é a família do ML, o número do painel de Ads);
  - `ml_ads_grupo_item`: os MLBs de cada grupo.
- **O `/ads` tem duas fontes:**
  - o topo (Investimento, Vendas por Ads, ROAS, ACOS) vem da série da conta **lida ao vivo no ML** (`ads-metricas`, cache de 5 min), conciliada com a coleta pela tolerância de max(R$ 1,00; 0,1%) (ADR-0179, ajuste de 2026-10-31);
  - as famílias vêm da RPC `ads_painel` (banco) mais o lucro das vendas, **calculado no front** (`useAdsPainel` → `useVendasSku`). O "ACOS de equilíbrio" da família é a margem **realizada nas vendas do período**, não a margem do preço de agora.
- **ROAS no banco é por grupo, não por anúncio.** No modelo de produto do usuário (UP), um grupo FAMILY junta um MLB por variação. Não há gasto por MLB na coleta.
- **ROAS mínimo de agora** = 100 ÷ margem de `equilibrioDoMlb`, a conta das ferramentas de margem e da aba Campanhas. Gasta cota de leituras e tarifas do ML.

### Medição (2026-11-30, 09h de Brasília)

SQL só leitura em produção, pela Management API, sem token do ML. Período: 1 a 28/11 (último dia fechado; a coleta de 30/11 ainda não tinha rodado).

**Medido:**

| Loja | Grupos com gasto | MLBs nesses grupos | Maior grupo | Gasto da conta = Σ grupos |
|---|---|---|---|---|
| Zaven | 22 | 231 (o catálogo tem 247) | 35 MLBs | R$ 657,78 = R$ 657,78 |
| Loja de maior gasto em Ads | 26 | 114 | 26 MLBs | igual ao centavo |
| Terceira loja com gasto | 22 | 26 | 2 MLBs | igual ao centavo |

- Zaven: 4 grupos em `HOLD`, somando R$ 0,91, têm 24 MLBs que não estão no cadastro do PubliAI.
- Todos os 22 grupos da Zaven são do tipo FAMILY.
- **Tempo da consulta do período no banco** (`EXPLAIN ANALYZE`, 3 vezes, grupos + membros + conta): Zaven 15,4, 2,4 e 2,4 ms; loja de maior gasto 5,3, 2,7 e 2,7 ms.

**Inferência:**

- Gasto e retorno custam milissegundos de banco e nenhuma chamada ao ML.
- O custo está todo no ROAS mínimo: a margem de agora de **todos os MLBs dos grupos com gasto**. Na Zaven, 231 MLBs, quase uma varredura do catálogo:
  - pela fórmula de `calcular`, cerca de 255 leituras (2 × ⌈231/20⌉ + 231) e 462 tarifas por pergunta. A conta supõe 231 MLBs distintos, todos no cadastro e com uma cor cada; variações aumentam as tarifas;
  - com as cotas de 3.000 e 5.000 por dia, umas 10 perguntas por dia, se nada mais gastar cota;
  - tempo: a M1 leu 247 MLBs em 5 páginas, somando 5,9 s; numa chamada só, 5 a 8 s com a tarifa em cache.
- A loja de maior gasto tem metade dos MLBs da Zaven: o modelo UP é o que pesa.

**Não medido:**
- o tempo de 231 margens numa chamada só, dentro da edge (limite de CPU por requisição);
- tarifa fria;
- a paridade do total do banco com o topo do painel, que é leitura ao vivo e exige token do ML (item 2 do Pedido de OK).

### Período (comum às três ferramentas)

- `periodo`: `mes` (padrão do painel: do dia 1 até o último dia fechado), `7d` ou `30d`. Datas de Brasília, inclusivas. Sem intervalo livre neste passo.
- **Fim:** a regra do painel (`fimDiasAds`, `src/lib/sku-ads.ts`). É anteontem só quando o último dia coletado é anteontem (a coleta do dia ainda não rodou). Nos outros casos é ontem, inclusive com a coleta parada; aí vale a cobertura abaixo.
- **`mes` no dia 1** (fim antes do dia 1) → `aguardando_mes`, como na tela.
- A resposta traz `periodo` (`desde`, `ate`), a fonte (`coleta`) e o `coletado_em` mais antigo e o mais novo das linhas lidas.
- **Cobertura por fonte:**
  - série da conta: dia sem linha → `cobertura_incompleta`, com os dias faltantes, nunca zero;
  - grupos: dia fora de `cobertura_desde` ou depois da última coleta → o mesmo. Grupo sem linha dentro da cobertura é gasto zero.
- **Atribuição por linha:** um dia só está fechado quando a linha **daquele dia** foi relida 15 dias ou mais depois dele (`atribuicaoFinal`, pelo `coletado_em` da linha, antes de somar). `atribuicao_aberta_desde` = o primeiro dia não fechado; dali em diante, o número é provisório (ADR-0179, emenda de 2026-10-30, item 4).

### Ferramentas (somente leitura)

**1. `publiai_ads_periodo`:** "quanto gastei em Ads no mês e quanto voltou".

- Lê só a série da conta no banco (`ml_ads_conta_dia`). Devolve:
  - investimento;
  - receita atribuída total e direta;
  - ROAS total e direto, sempre razão das somas do período (nunca média de dias); denominador zero → `null`;
  - ACOS em % (gasto ÷ receita total × 100);
  - cliques e impressões.
- **Paridade:** nenhuma igualdade prometida com o topo do painel, que é ao vivo. A fonte vai dita na resposta (coleta, com `coletado_em`). A M2 mede a diferença entre coleta e leitura ao vivo numa janela da Zaven. Se ela ficar dentro da tolerância da conciliação (max(R$ 1,00; 0,1%)), isso é registrado como medido naquela janela, não como garantia.
- **Fora:** Resultado após Ads, lucro e TACOS. Eles precisam do lucro e do faturamento total, e esse cálculo hoje vive no front.
- **Custo:** milissegundos de banco, sem token do ML. Sem cache nem teto próprio além das 60 chamadas por minuto.

**2. `publiai_ads_abaixo_do_minimo`:** "onde estou gastando em Ads abaixo do ROAS mínimo?".

- **Por grupo com gasto no período, em ordem de gasto:**
  - família do ML, nome (dado da loja) e status do grupo;
  - quantos anúncios o grupo soma;
  - `gasto_grupo_brl`, receita total e direta, `roas_total_grupo` e `roas_direto_grupo` (razão das somas; `null` com denominador zero);
  - `roas_minimo_atual` = 100 ÷ a pior margem **de agora** entre os anúncios do grupo, com `pior_mlb` e `margem_lida_em`. Vale a regra da consulta por família: só com todos os anúncios com número; faltando um, fica vazio com o motivo;
  - `classe`, sempre uma só:
    - `abaixo`: ROAS direto histórico do grupo menor que o mínimo de agora (base do semáforo do painel, ACOS direto);
    - `dentro`;
    - `sem_espaco_para_ads`: margem ≤ 0;
    - `sem_numero`: com o motivo;
    - `nao_avaliado`: passou do teto.
- **Os membros do grupo são os vinculados hoje** (`ml_ads_grupo_item`); o gasto é do período. A resposta diz isso.
- **Resposta:**
  - a lista dos grupos `abaixo` e `sem_espaco_para_ads`;
  - contagens por classe;
  - o gasto por classe e `gasto_classificado_pct` (abaixo + dentro + sem espaço, sobre o gasto dos grupos);
  - o gasto da conta, à parte. A diferença entre a conta e a soma dos grupos vai separada em grupo sem anúncio do PubliAI (`fora_do_publiai`) e gasto sem grupo, sem chamar de "não identificado". Conta com dia faltando, ou grupos somando mais que a conta → essa diferença não é calculada, com o motivo (mesma trava do dossiê SKU).
- **Grupo com anúncio fora do PubliAI:** `sem_numero` (`fora_do_publiai`), sem gastar reserva.
- **Teto, por grupo inteiro e em ordem de gasto:**
  - MLBs repetidos entre grupos entram uma vez só;
  - um grupo entra se, com ele, a chamada fica em até 250 MLBs **e** 500 reservas de tarifa; senão ele e os seguintes ficam `nao_avaliado`. As cores só se conhecem depois do multiget, então o corte de tarifas usa o mesmo esquema de dois cortes da comparação (Emenda 6);
  - prazo da chamada: os grupos que não terminarem a tempo viram `nao_avaliado`, nunca resposta pela metade sem aviso;
  - **os 250 só são liberados depois de medidos** na edge (CPU e latência, com tarifa fria) no aceite. Até lá, o teto inicial é o que a medição sustentar, e o número vai registrado aqui;
  - **sem cursor:** uma chamada responde. No aceite do passo 1, o agente errou a soma entre páginas.
- **Cota:**
  - as mesmas reservas de leituras e tarifas do catálogo (contadores `agt:` por loja);
  - cache do resultado por 10 min. A chave leva loja, período, fim e o `coletado_em` mais novo dos grupos lidos (coleta nova não reaproveita resposta velha). O cache é lido depois da permissão e antes da reserva, e a resposta traz `margem_lida_em`;
  - **uma execução por vez por loja** (não por chave de cache): dois períodos ao mesmo tempo não disputam a cota.
- **Ressalva no contrato e no `initialize`:** compara o ROAS direto **histórico** do grupo com o mínimo **de agora**. Não afirma que o período deu prejuízo: o preço, a promoção ou os membros podem ter mudado. Por isso pode diferir do semáforo do painel, que usa a margem realizada nas vendas.

**3. `publiai_ads_anuncio`:** "ROAS real deste anúncio ao lado do ROAS mínimo de agora".

- **Argumentos:** `identificador` e `periodo`. O identificador tem de resolver para **um MLB só**:
  - MLB direto;
  - SKU, MLBU ou texto que resolva para um MLB;
  - texto → `candidatos`, como na margem (mesmo com um só);
  - mais de um MLB (SKU de vários anúncios ou família do ML) → `varios_anuncios`, com a lista de MLBs, para o usuário escolher. Nunca escolhe sozinho. Nome ajustado no plano (2026-11-30): `candidatos` tem outra forma.
- **Resposta:**
  - `roas_minimo_atual` e a margem **desse MLB** (a mesma conta de `publiai_margem_anuncio`);
  - por grupo que o contém (pode haver mais de um, por isso uma lista): gasto, receita, `roas_total_grupo`, `roas_direto_grupo` e quantos anúncios o grupo soma.
  - A pior margem do grupo **não** vem aqui; ela é da varredura (`ads` + `catalogo`).
- **Sem gasto:** só declara `sem_gasto_no_periodo` com cobertura dos grupos no período inteiro; sem cobertura → `cobertura_incompleta`.
- **Custo:** um MLB, cerca de 3 leituras e 2 tarifas por cor (inferência pela fórmula).
- **Limite dito na resposta:** não há ROAS por MLB, porque o ML junta a família. O ROAS é do grupo, e o mínimo é do anúncio.

**Contrato comum:**
- saída por lista explícita de campos;
- nunca dado de comprador, configuração de campanha nem token;
- organização só da conexão;
- auditoria: `alvo` = `periodo` nas ferramentas 1 e 2; na 3, o alvo canônico do identificador, como na margem.

### Permissão `ads`

- **Nova e separada de `vendas`.** Desmarcada na criação e nunca dada por omissão: `PERMISSOES_PADRAO` não muda.
- **O que cada ferramenta exige (todas as permissões listadas):**
  - `publiai_ads_periodo`: `ads`;
  - `publiai_ads_anuncio`: `ads` e `margens`, porque o ROAS mínimo revela a margem (margem = 100 ÷ ROAS mínimo). É um MLB por chamada, então não abre o cálculo em massa;
  - `publiai_ads_abaixo_do_minimo`: `ads` e `catalogo`, porque é uma varredura de margem (na Zaven, 231 de 247 anúncios).
- **No código:** o campo `permissao` de cada ferramenta vira lista, e todas são exigidas. `tools/list` e `sem_permissao` continuam como estão.
- **Na chave "Claude Desktop"**, hoje com `{margens,catalogo}`: marcar `ads` libera as três.
- **Administrador revalidado a cada chamada**, como em `vendas` (`permissoesEfetivas`): `ads` sai das permissões efetivas antes de `tools/list`, dos argumentos e do cache. Marcar `ads` autoriza ver gasto e receita atribuída, que são dado financeiro; a tela e o guia dizem isso.
- **Isolamento:** as RPCs do painel (`ads_painel`, `ads_resumo_periodo`) usam `current_org_id()` da sessão e **não servem** na edge, que roda com service role. Toda consulta nova (conta, grupos, membros, vínculo com o cadastro), o resolvedor e o cache filtram pela organização da conexão. Teste de isolamento em cada entrada, como na Emenda 6.
- **Migration:**
  - um `alter table` com `drop` e `add` do check `permissoes <@ '{margens,catalogo,vendas,ads}' and cardinality(permissoes) >= 1`;
  - default intocado e nenhum `update`.
- **Tela:** quarta caixa, "Ads (gasto, retorno e ROAS mínimo)", desmarcada.
- **Ordem de deploy:** a mesma das Emendas 6 e 7 (migration → `agentes` → `agente-conexoes` → merge). No rollback, a edge antiga lê `ads` como inválido e tranca a chave: fecha, não abre.

### Ajuste do passo 2: ferramenta não pedida

**Observado (30/11, n = 1):** antes de `publiai_meu_dia`, o agente chamou `publiai_margens_catalogo` duas vezes por conta própria. A frase "não chame ferramentas além do necessário" estava no meio das instruções, depois das regras de catálogo.

**Proposta:**
- **Primeira linha do `initialize`:** "Escolha uma ferramenta pela pergunta e responda com ela. Não chame outra para contexto, conferência ou por garantia; só se o usuário pedir." Logo depois, a lista pergunta → ferramenta, nesta ordem: meu dia, vendas, Ads, margem, catálogo.
- **Descrição de `publiai_margens_catalogo` e de `publiai_ads_abaixo_do_minimo` começa com:** "Só quando o usuário pedir a loja inteira ou uma lista; gasta cota diária. Não use para o resumo do dia, vendas ou um produto." O modelo vê a descrição a cada passo; as instruções, só no começo.
- **Descrição de `publiai_meu_dia`:** "Já traz o que merece atenção: não chame outras ferramentas antes."
- **A regra não corta o que a pergunta exige:** resolver candidatos (texto → lista → MLB escolhido) continua permitido.
- **Frase trocada:** "ROAS mínimo = 100 ÷ margem: abaixo dele o Ads dá prejuízo" vira "ROAS mínimo = 100 ÷ margem de agora: abaixo dele, no preço de agora, o Ads não se paga". Nas ferramentas de Ads, o agente compara histórico com o mínimo de agora e não afirma que o período deu prejuízo.
- **No servidor:** o cache de 10 min da ferramenta 2 segura a repetição dela. No catálogo, nada: não há estado entre chamadas, e cortar uma chamada legítima seria pior.
- **Aceite:** três conversas novas no Claude Desktop (ocupa o Mac; aviso antes): "o que merece atenção hoje", "quanto gastei em Ads no mês" e "onde estou abaixo do mínimo". Critério: zero chamadas não pedidas na auditoria. A amostra é pequena, e a instrução não dá garantia.

### Fora deste passo

- Qualquer escrita em Ads (orçamento, ROAS alvo, pausar). O ML recusa com 401, e esta ADR proíbe.
- ROAS objetivo e configuração da campanha: leitura ao vivo no ML, já na aba Campanhas.
- ROAS por MLB, Resultado após Ads, lucro, TACOS, comparação com o período anterior e intervalo livre.

### Pedido de OK

1. **Aprovar esta emenda ou ajustar.** Decisões, com a minha recomendação:
   - (a) três ferramentas, todas só leitura;
   - (b) `ads` desmarcada por padrão e nunca dada por omissão;
   - (c) `ads` + `margens` para um anúncio (só o mínimo dele) e `ads` + `catalogo` para a varredura;
   - (d) **ROAS mínimo pela margem de agora (recomendado).** A alternativa é a margem realizada do painel: não gasta cota, mas o lucro por família teria de sair do front (esforço G), e família sem venda fica sem número;
   - (e) **"abaixo" pelo ROAS direto (recomendado, base do semáforo do painel).** A alternativa é o ROAS total, o número que o Mercado Ads mostra; os dois vêm na resposta;
   - (f) administrador revalidado a cada chamada;
   - (g) varredura sem cursor, com corte por grupo inteiro em até 250 MLBs e 500 tarifas, liberado só depois da medição na edge.
2. **OK para a medição M2 na Zaven, com o token do ML (só GET).** Lê a série da conta ao vivo, como a `ads-metricas`, para comparar com o banco. São 2 chamadas ao Mercado Ads: o anunciante e `campaigns/search` com `aggregation_type=DAILY`. O tempo de 231 margens numa chamada só fica para o aceite, porque precisa do código.

**Classificação: crítica** (permissão nova, migration, dado financeiro). Depois da aprovação: plano curto, TDD e revisão independente do código (Codex Sol high) antes do merge.

### Revisão da proposta (2026-11-30)

Codex gpt-6.2-sol high, pacote sanitizado (lojas anonimizadas, sem `.env`, pasta isolada fora do repositório). **Veredito: REVISAR**, com 2 bloqueadores e 3 importantes. Todos foram conferidos no código e aplicados acima:

1. **Consulta pontual contornando `catalogo` (bloqueador):** com `ads` + `margens`, um MLB abria a pior margem dos grupos dele.
   - Procede em parte: `margens` já abre uma família do ML inteira (até 60 MLBs, Emenda 6).
   - A correção é mais barata e foi aplicada: a ferramenta resolve um MLB e devolve só o mínimo dele. Também aplicados a revalidação antes do cache e o isolamento sem as RPCs do painel.
2. **Teto por MLB não limita o trabalho (bloqueador):** as cores multiplicam as tarifas. Aplicados:
   - corte por grupo inteiro;
   - MLB repetido conta uma vez;
   - teto de tarifas e prazo da chamada;
   - cache ligado à coleta;
   - trava por loja;
   - 250 só depois de medido.
3. **Janela, cobertura e atribuição:** a regra do fim estava errada no texto. `fimDiasAds` só recua quando o último dia coletado é anteontem (`sku-ads.ts:99`). Aplicados a atribuição por linha, a cobertura por fonte e o `aguardando_mes`.
4. **Paridade:** a promessa de igualdade com o painel caiu; a fonte vai dita na resposta. O residual entre conta e grupos foi separado por motivo, com a trava do dossiê SKU.
5. **Contrato:** nomes `_grupo` e `_atual`, razão das somas, ACOS em %, classe única por grupo e `gasto_classificado_pct`. A frase do `initialize` que afirmava prejuízo foi trocada.

Os ajustes não passaram por nova rodada.

### Medição M2 (2026-11-30, 09h35 de Brasília, Zaven)

Com OK do Diego. Script local, só GET, 2 chamadas ao Mercado Ads, com o token lido por SQL, guardado só na memória e sem renovação. Comparado com `ml_ads_conta_dia` no mesmo instante. Período: 1 a 28/11; a coleta de 30/11 ainda não tinha rodado.

**Medido:**

| | Ao vivo (ML) | Banco (coleta) |
|---|---|---|
| Dias | 28 | 28 |
| Gasto | R$ 657,78 | R$ 657,78 |
| Receita total | R$ 4.138,06 | R$ 4.138,06 |
| Receita direta | R$ 3.692,71 | R$ 3.692,71 |

- Nenhum dia com diferença de gasto ou de receita.
- As linhas do banco foram coletadas entre 16/11 e 29/11.
- Tempo: 278 ms (anunciante) e 362 ms (série).

**Inferência:** nesta janela, a coleta e o topo do painel deram o mesmo número. Uma amostra, uma loja e uma janela: não vira garantia de paridade, como decidido acima. A resposta continua dizendo que a fonte é a coleta.

### Implementação e deploy (2026-11-30)

**Processo:**
- Plano: `docs/superpowers/plans/2026-11-30-agentes-v2-passo-3.md`, revisado pelo Codex gpt-6.2-sol high (REVISAR; 1 bloqueador e 4 importantes, aplicados).
- Execução: 6 tarefas, cada uma com subagente e revisão própria (Opus nas de permissão, banco, serviço e MCP; Sonnet em período e tela).
- Revisão final do branch: Codex gpt-6.2-sol high, pacote sanitizado. Veredito REVISAR, sem vazamento entre lojas nem contorno de permissão. Corrigidos:
  - resposta gravada no cache depois do prazo;
  - exceção num lote descartava os lotes concluídos;
  - chave do cache sem a coleta dos grupos e da conta, cada uma à parte;
  - recusa de período no guia (`argumento_invalido`).

  Adiado: a sobra de reserva de leituras no lote em que o teto de tarifas corta (o maior grupo real tem 35 MLBs). A re-revisão confirmou as correções.
- `varios_anuncios` (identificador com mais de um MLB) substitui `candidatos` nesse caso; texto continua dando `candidatos`.

**Deploy (2026-11-30, cerca de 14h58 de Brasília):**
- **Migration `20261130151755`:**
  - testada antes em transação desfeita no banco real (`TESTE_OK`: `ads` aceito, valor inválido recusado, default intocado);
  - rollback conferido;
  - aplicada por `db push`, com `db:check` alinhado;
  - check com `ads`, default `{margens,catalogo}` e nenhuma chave com `ads`.
- **Edges:** `agentes` v13 (`verify_jwt` falso) e `agente-conexoes` v6 (`verify_jwt` verdadeiro). Eram as únicas que importam os arquivos alterados (conferido por grep). 78 de 78 arquivos baixados iguais ao commit.
- **Liberação:** nenhuma chave real tem `ads` até a M3 passar.

### Medição M3 (2026-11-30, cerca de 15h20 de Brasília, Zaven)

Com OK do Diego. Pela edge real (`agentes` v13), com uma chave temporária `{ads,margens,catalogo}`:
- criada por SQL no nome do administrador da chave "Claude Desktop";
- segredo só na memória do script;
- revogada no fim.

Tempo medido no cliente (Mac → edge), período `mes` = 1 a 29/11. O log do gateway não pôde ser lido: o endpoint de logs da Management API respondeu 410.

**Medido:**

| Chamada | Tempo | Resultado |
|---|---|---|
| `tools/list` (edge fria) | 3,7 s | as 8 ferramentas da chave |
| `publiai_ads_abaixo_do_minimo`, 1ª (tarifas frias) | 22,4 s | 22 grupos com gasto: 6 abaixo, 6 dentro, 4 `sem_numero` (`fora_do_publiai`, R$ 0,91), 6 `nao_avaliado` pelo prazo (R$ 29,01); `gasto_classificado_pct` 95,66; **não gravada no cache** (interrompida) |
| `publiai_ads_abaixo_do_minimo`, 2ª | 22,6 s | completa: 11 abaixo, 7 dentro, 4 `sem_numero`, 0 `nao_avaliado`; `gasto_classificado_pct` 99,87; **não gravada no cache** (terminou depois dos 20 s) |
| `publiai_ads_periodo` | 1,5 s | R$ 689,47 de investimento, R$ 4.290,44 de receita total e R$ 3.845,09 de direta; ROAS 6,22 (direto 5,58); ACOS 16,07% |
| `publiai_ads_anuncio` `MLB5419187671` | 3,4 s | margem 17,996% (igual à M1) e ROAS mínimo 5,56; grupo de 35 anúncios, R$ 9,79 de gasto e ROAS direto 0 |

- **Paridade:** no mesmo instante, a série da conta lida ao vivo no ML (2 GETs) deu os mesmos R$ 689,47, R$ 4.290,44 e R$ 3.845,09, sem diferença em nenhum dos 29 dias.
- **Maior gasto abaixo do mínimo:** a família `7426410283933201`, com R$ 278,95, ROAS direto 6,83 e mínimo 7,92.
- **`atribuicao_aberta_desde`:** 11/11 na varredura (grupos) e 16/11 na série da conta. As fontes são diferentes, como especificado.

**Inferência:**
- Na Zaven (231 MLBs), a varredura leva cerca de 22 s, mais que o prazo de 20 s, mesmo com as tarifas em cache. Com a regra atual, ela nunca vai ao cache, e a primeira chamada fria sai parcial.
- O custo está nos 5 ou mais lotes em sequência, cada um com o próprio cadastro, preços e tarifas. É o mesmo efeito que a revisão do plano tinha apontado.

**Decisão do Diego (2026-11-30): prazo maior.** `PRAZO_ADS_MS` passou de 20 s para 45 s. A trava por loja (60 s) continua acima do prazo. Otimizar os lotes (cadastro uma vez só, lotes em paralelo) fica para quando uma loja maior ligar o módulo. `agentes` v14, 78 de 78 arquivos iguais ao commit.

**Remedição (mesmo dia, nova chave temporária, revogada no fim):**
- 1ª varredura: 24,5 s, completa (11 abaixo, 7 dentro, 4 `sem_numero`, 0 `nao_avaliado`; `gasto_classificado_pct` 99,87). Gravada no cache.
- 2ª varredura: 3,6 s, vinda do cache (sem reserva de cota).
- `publiai_ads_periodo`: 2,2 s. `publiai_ads_anuncio`: 3,7 s.

### Aceite no Claude Desktop (2026-11-30, 15h50 de Brasília) — interrompido

- **Montagem:** chave "Claude Desktop" com `ads` e `vendas` gravadas por SQL só para o teste; voltou a `{margens,catalogo}` no fim (conferido).
- **"O que merece minha atenção hoje na Zaven?"** (conversa nova, n = 1): o agente chamou `publiai_loja`, depois `publiai_margens_catalogo` duas vezes (`abaixo_de:0` e `sem_numero`), e só então `publiai_meu_dia` (`ok`). **O critério "zero chamadas não pedidas" falhou**, com o mesmo padrão de 30/11.
  - Não verificado: se o aplicativo já usava as instruções novas (`agentes` v13 e v14) ou se guardou as da conexão anterior.
- **Perguntas 2 e 3 não feitas.** O teste foi interrompido: o Diego estava usando o Mac, e a janela do Claude não estava na tela.

### Aceite da varredura no Claude Desktop (2026-12-01, 07h47 de Brasília)

Feito pelo próprio Diego, com a chave "Claude Desktop" marcada por ele com `{margens,catalogo,vendas,ads}`. Pergunta sobre o Ads abaixo do ROAS mínimo; o agente escolheu `30d` (31/10 a 29/11). Conferido por SQL só leitura.

**Medido (n = 1):**
- **Uma chamada só:** `publiai_ads_abaixo_do_minimo` com `30d`, `ok`. Nenhuma ferramenta chamada sem pedido.
- **Números iguais ao banco:**
  - gasto da conta R$ 689,47;
  - 10 grupos abaixo do mínimo, somando R$ 411,55;
  - gasto e ROAS direto de cada grupo, por exemplo `7426410283933201` com R$ 278,95 e 6,83;
  - classificado 85,44%;
  - R$ 100,41 em 5 grupos sem número: `8122309229595665` com R$ 99,50, mais 4 em `HOLD` fora do cadastro (R$ 0,91).
- **Ressalvas que o agente fez:**
  - comparou o ROAS histórico com o mínimo de hoje, sem afirmar prejuízo;
  - disse que os dias desde 11/11 ainda podem mudar.
- **Não conferido:** o "mínimo hoje", que depende do preço ao vivo. Alguns mudaram desde 30/11; por exemplo, `8632963637759506` foi de 4,92 para 2,25.
- **Lacuna de contrato:**
  - A lista `grupos` trazia só os grupos abaixo e os sem espaço para Ads. O grupo `8122309229595665` (PAUSED, 14% do gasto) saiu sem número e ficou invisível.
  - Por isso o agente escreveu "sem número de margem, que não foram avaliados", misturando duas classes.
  - **Correção:** a lista passa a incluir os grupos `sem_numero`, com motivo, e os `nao_avaliado`; a instrução manda citar cada um pela classe.

**Correção no ar (2026-12-01, `main` `b68c89b3`, `agentes` v15, 78 de 78 arquivos iguais ao commit):**
- `grupos` lista todas as classes menos `dentro`.
- Em `sem_numero`, `pior_mlb` é o primeiro anúncio sem margem do grupo, e `motivo` é o motivo dele. A mudança vale só dentro de `margensDeGrupos`; `referenciaDe` ficou intacta.
- A instrução manda citar `nao_avaliado` sem atribuir causa (teto, prazo ou cota do dia).
- Revisão Codex gpt-6.2-sol high: 1 importante e 2 menores, aplicados.
- Junto saiu, só no front: a tela de Agentes esconde as chaves revogadas atrás de "Mostrar revogadas (N)".

### Aceite do "meu dia" com as instruções novas (2026-12-01, 09h03 de Brasília)

Feito pelo Diego, numa conversa nova do Claude Desktop, com a pergunta "o que merece minha atenção hoje?". Auditoria conferida por SQL só leitura.

- **Uma chamada só:** `publiai_meu_dia` (`ontem:2026-11-30`, `ok`). Nem `publiai_loja` nem `publiai_margens_catalogo` antes. **O critério "zero chamadas não pedidas" passou** (n = 1).
- **Resposta:**
  - 7 pedidos ontem, R$ 422,62, ticket R$ 60,37 e lucro R$ 70,29;
  - novembro com R$ 8.386,60 e 153 pedidos;
  - os cartões "estoque acabando" (7) e "abaixo do mínimo" (2), na ordem recebida. O agente avisou que o primeiro lista só 3 nomes (limite de 3 por cartão, como no Telegram);
  - as seções zeradas, citadas sem seção nova.
- **Inferência:** a falha de 30/11 (catálogo chamado duas vezes) veio do aplicativo ainda com as instruções antigas. A amostra é de 1 contra 1, sem prova; a trava no servidor não é necessária por ora.

## Emenda 9 — v2, passo 5: reposição (leitura) e permissão `reposicao` (PROPOSTA, 2026-12-08)

**Status:** **Aprovada pelo Diego em 2026-12-08**, com as decisões (a) a (h) como recomendadas no Pedido de OK, depois de duas rodadas do Codex e uma do Fable 5.2. Implementação a seguir; migration, deploy e merge com OK.

**Origem:** ideia 5 de `docs/superpowers/specs/2026-11-25-api-agentes-v2-solicitacoes-ideias.md`: "O que pode faltar antes da reposição chegar?" → lista por urgência, sem fornecedor. Promoção (ideia 6) fica para a emenda seguinte.

### O que já existe (lido no código em 2026-12-08)

- **A conta é a da tela Reposição (ADR-0207), e só lê o banco.** A edge `reposicao` (GET) faz `lerDados` (`_shared/reposicao/dados.ts`) e `calcularReposicao` (`_shared/reposicao/calculo.ts`), com `hoje` = dia de São Paulo. A `reposicao-diaria` usa as mesmas duas funções para a foto das 08h30 e o resumo do Telegram. Nenhuma das duas abre token do Mercado Livre.
- **`lerDados` lê 6 fontes.** A tabela raiz de cada uma é filtrada pelo `org_id` da loja: `organizations` (com configuração, Não repor, fornecedores, vínculos e pedidos embutidos), `variacoes`, `estoque_movimentos`, `ml_vendas` (só o preço unitário dos itens), `anuncios_externos` (1ª publicação) e `kits_variacao`. Os embutidos (`familias`, `ml_vendas_itens`, `pedidos_compra_itens`, `kit_variacao_skus` e `kit_variacao_componentes`) vêm pela chave estrangeira, **sem filtro próprio** (ver Isolamento).
- **A visão da tela é montada no front** (`src/hooks/useReposicao.ts`, `montarVisao`, função pura e exportada):
  - SKU com Não repor é mostrado como `em_dia`. É redundante: o cálculo já lhe dá velocidade 0 e pedido 0 (`usada` só é preenchida para os elegíveis), então ele nunca sai em outra faixa;
  - o card de uma faixa conta os SKUs nela e, como "produtos", as famílias com **ao menos um** SKU nela (a mesma família pode contar em mais de um card);
  - "sem vendas" = nenhum SKU com `unidades > 0`;
  - o aviso de loja aparece com `pctEstimadoPelaFamilia` acima de 0,5.

  Tudo isso sai direto do resultado do cálculo; a ferramenta não precisa do hook.
- **A tela guarda o resultado por 60 s** (`staleTime` de `useReposicao`; o Estoque usa 5 min): não recalcula a cada abertura.
- **A urgência sai da projeção por SKU (ADR-0207, item 14):**
  - `ruptura`: estoque hoje 0 e velocidade > 0;
  - `vai_faltar`: a projeção zera antes de hoje + prazo (o dia em que chega um pedido feito hoje);
  - `pedir_agora`: há quantidade a pedir, mas não falta antes da chegada;
  - `em_dia`.

  Kit, fora de linha, Não repor e Completar grade já saem com velocidade 0 e, por isso, nunca caem em `ruptura` nem em `vai_faltar`.
- **O que o resultado traz por SKU:** estoque hoje, velocidade usada (`v`), dias até zerar (`diasDeEstoque`), quantidade a caminho e data da 1ª chegada (dos pedidos abertos), quantidade sugerida e "pouco histórico".
- **O que os dados também carregam e a ferramenta tem de cortar:** nome e CNPJ do fornecedor, código do produto no fornecedor, custo e preço do SKU, e os pedidos de compra com quem salvou, aprovou e alterou.
- **O cartão "estoque acabando" do `publiai_meu_dia` é outra conta** (`_shared/notificacoes/gerencial/estoque-acabando.ts`): os 20 campeões de lucro de 30 dias, ritmo = unidades ÷ 30, alerta abaixo de 7 dias. Os números dele não batem com os da Reposição, e não devem.

### Medição (2026-12-08, cerca de 10h de Brasília)

SQL só leitura pela Management API (só contagens, sem nome) e log do gateway. Sem token do ML.

**Medido:**
- Duas lojas têm o módulo `reposicao`: a Zaven e uma segunda, **sem configuração e sem nenhuma variação**. Só a Zaven tem dado.
- **Zaven, foto das 08h30 de hoje** (a mesma conta da tela naquele instante), 249 SKUs:

  | Faixa | SKUs | Famílias | Sugestão (un.) |
  |---|---|---|---|
  | `ruptura` | 56 | 11 | 214 |
  | `vai_faltar` | 6 | 3 | 24 |
  | `pedir_agora` | 21 | 10 | 38 |
  | `em_dia` | 166 | 19 | 0 |

- **Últimos 8 dias (01 a 08/12):** `ruptura` + `vai_faltar` ficou entre 47 e 62 SKUs, em no máximo 14 famílias por dia (soma das duas faixas; uma família pode estar nas duas).
- **Pedidos abertos na Zaven: 0.** "A caminho" e "chega em" nunca foram exercidos com dado real.
- **Tempo do GET da `reposicao`** (gateway, respostas 200, 01 a 08/12): 36 chamadas; mediana diária entre 1,3 e 1,45 s; p95 diário de até 10,6 s; máximo de 15,5 s. Inclui partida a frio e rede; não é CPU.
- **Embutidos cruzando loja, no banco inteiro:** 0 de 15.673 variações apontam para família de outra loja; 0 de 12.479 itens de venda para venda de outra loja; 0 de 128 componentes de kit para SKU de kit de outra loja; 0 SKUs de kit cruzados; `pedidos_compra_itens` está vazia.

**Inferência:**
- A mesma conta dentro da `agentes` deve levar o mesmo tempo: cabe numa chamada, sem cursor, na Zaven. Não medido: tempo e CPU dentro da `agentes`, nem chamadas simultâneas.
- A leitura cresce com o histórico de movimentos (a parte anterior à janela é paginada inteira). Por isso esta emenda põe uma condição própria: **medir na `agentes` antes de ligar a ferramenta numa loja com mais de 1.000 SKUs.** (A fase 2 da ADR-0207 pede validade, lote e sazonalidade, não medição de tempo.)

### Ferramenta (somente leitura)

**`publiai_reposicao_faltas`**, sem argumentos: "o que pode faltar antes da reposição chegar?".

- **Conta:** chama `lerDados` e `calcularReposicao` uma vez e só filtra e projeta o resultado. Nenhuma fórmula nova, nenhum número recalculado. Paridade = mesmos dados de entrada.
- **A tela não muda.** Faixas, contagens e "sem vendas" saem de `resultado.skus`; um teste compara a saída da ferramenta com `montarVisao` sobre os mesmos dados, para as duas não divergirem.
- **Resposta (`estado: ok`):**
  - `hoje`, `apurado_em`, `prazo_dias`, `cobertura_dias` e `reposicao_chega_em` = hoje + prazo: a chegada de um pedido **hipotético** feito hoje, não de um pedido real;
  - `contagens`: por faixa (`ruptura`, `vai_faltar`, `pedir_agora`), `skus` e `familias` com a regra dos cards da tela (família com ao menos um SKU na faixa; a mesma família pode contar em mais de uma faixa);
  - `familias`: só as que têm SKU em `ruptura` ou `vai_faltar`. Cada uma traz `codigo_pai`, `nome` (só o campo `nome` de `FamiliaTela`, que também carrega o fornecedor; cortado em 80 caracteres), a pior urgência entre os seus SKUs e os SKUs dessas duas faixas;
  - por SKU, sem conta nova:
    - `sku` e `urgencia` (do resultado); `cor` e `tamanho` de `entrada.skus`, nunca de `SkuTela`, que carrega custo e preço;
    - `estoque_hoje`;
    - `vende_por_dia` = `v`, sem arredondar;
    - `zera_em` = hoje + `diasDeEstoque`: o primeiro dia em que o saldo projetado, já somadas as chegadas daquele dia, fica em zero ou abaixo da tolerância do cálculo (`<= EPS`). Na lista é sempre preenchido: hoje em `ruptura`; entre amanhã e o dia anterior a hoje + prazo em `vai_faltar`;
    - `a_caminho` = `aCaminho` e `chega_em` = `chegaEm`: a menor data dos pedidos abertos do SKU, **já normalizada como na tela** (`montarPedidosAbertos`: pedido aprovado sem data conta como hoje). A data pode ter passado; a projeção põe amanhã toda chegada de hoje ou do passado, inclusive a sem data. Sem campo extra de atraso: o agente compara `chega_em` com `hoje`. O "atrasado" da tela é outra regra (só pedido enviado ou parcial);
    - `pedir_sugerido` = `pedir`, já com o múltiplo de compra;
    - `pouco_historico`;
  - `pct_estimado_pela_familia` = `pctEstimadoPelaFamilia` copiado (fração de 0 a 1 dos SKUs com `unidades > 0` e `w < 1`, Não repor incluído, como na tela); a tela avisa acima de 0,5;
  - `lista_cortada` e `skus_fora_da_lista`.
- **Ordem:** `ruptura` antes de `vai_faltar`; dentro da faixa, o menor `zera_em`; depois a maior `vende_por_dia`; por fim o SKU em ordem alfabética. A família fica na posição do seu SKU mais urgente, e os SKUs dentro dela seguem a mesma ordem.
- **`pedir_agora` só em contagem:** não falta antes da chegada, então não responde à pergunta. A lista continua na tela.
- **Corte:** até 150 SKUs listados, família inteira, na ordem acima. A lista **para na primeira família que não cabe**, então tudo o que fica de fora é menos urgente que o listado. Se a **primeira** família sozinha passa de 150, ela entra cortada nos 150 primeiros SKUs dela (a lista nunca fica vazia com ruptura). As contagens são sempre da loja toda. Na Zaven, o máximo medido foi 62.
- **Nunca sai pela resposta, pelo erro, pela auditoria nem pelo log:** fornecedor (nome, id, CNPJ), código do produto no fornecedor, custo, preço, preço das vendas, pedidos de compra e rascunhos (id, status, quantidades por pedido), quem salvou, aprovou ou alterou, e qualquer dado de comprador. **Dos pedidos abertos sai só o agregado por SKU**: `a_caminho` e `chega_em`.
  - A resposta é montada por uma lista explícita de campos.
  - A ferramenta não faz a leitura de `profiles` que a GET da tela faz.
  - Erro de leitura vira `indisponivel`, com código fixo, sem a mensagem do banco (a captura atual do MCP já faz isso).
  - O `console.warn` de `lerDados` que cita o código do kit sem base continua na tela; no caminho do agente, o log leva só um código fixo.
- **Estados vazios e motivos:**
  - `modulo_desligado`: a loja não usa a Reposição;
  - `sem_configuracao`: prazo e cobertura nunca salvos (caso da segunda loja hoje).

    Os dois saem de uma **leitura enxuta** de módulo e configuração antes de `lerDados`, que hoje descobre a configuração junto com os embutidos de fornecedor e pedido. Essa leitura distingue os três casos: módulo desligado, configuração ausente e **erro de leitura → `indisponivel`**. O `exigirModulo` de hoje devolve `false` também quando a leitura falha (a tela mostra isso como "módulo não habilitado"), por isso não serve aqui. Ela roda **antes** do cache e do teto: loja sem módulo ou sem configuração não gasta cota. Se a configuração sumir entre ela e `lerDados` (`semConfig` tardio), a resposta também é `sem_configuracao`;
  - `ok` com `familias` vazia: o cálculo não pôs nenhum SKU em `ruptura` nem em `vai_faltar`. Quando o cálculo não tem nenhuma venda computada (o predicado "sem vendas" da tela: nenhum SKU com `unidades > 0`), vem `sem_vendas_na_janela: true`. Ele não afirma que a loja não vendeu: venda de SKU ainda sem anúncio publicado, por exemplo, fica fora da conta. Serve para o agente não dizer "está tudo bem" quando só falta histórico;
  - `limite_diario`: passou do teto do dia;
  - `indisponivel`: a leitura falhou. Nunca vira lista vazia.
- **Auditoria:** `alvo` = `hoje:<AAAA-MM-DD>`, nunca nome nem SKU.

### Isolamento

- A organização vem só da autenticação, como em todas as ferramentas.
- As raízes já filtram `org_id`. Os embutidos dependem da chave estrangeira; medido hoje: 0 linhas cruzadas em todas as junções (Medição).
- **Cada embutido, com a garantia dele** (vale para a tela e para o agente):

  | Embutido | Garantia |
  |---|---|
  | `reposicao_config`, `reposicao_nao_repor`, `fornecedores`, `vinculos_fornecedor`, `pedidos_compra` | embutidos em `organizations` pela chave da própria loja (`org_id` → `organizations.id`); só existem linhas daquela loja |
  | `familias` (em `variacoes`), `ml_vendas_itens` (em `ml_vendas`), `pedidos_compra_itens` (em `pedidos_compra`), `kit_variacao_skus` (em `kits_variacao`), `kit_variacao_componentes` (em `kit_variacao_skus`) | têm `org_id` (as cinco consultas da Medição o usaram); `lerDados` passa a filtrar `org_id` = loja em cada um, como a Emenda 7 fez com os itens de venda |

  O plano confere esta tabela contra o DDL atual (`information_schema`) antes do código; embutido novo sem uma das duas garantias não entra. O filtro não muda nenhum número de hoje (0 cruzadas).
- Teste com duas organizações, **mesmos códigos de SKU e de família**, e valores-sentinela nos embutidos da outra loja: nada dela aparece na resposta, nem nos números.

### Permissão `reposicao`

- **Nova, desmarcada na criação e nunca dada por omissão:** `PERMISSOES_PADRAO` não muda.
  - Nenhuma permissão atual serve. `margens` e `catalogo` tratam de margem e de cota do ML; reaproveitar `catalogo` daria a reposição, em silêncio, a toda chave que já existe.
  - A resposta mostra ritmo de venda em unidades e falta de estoque: dado operacional que a loja pode não querer abrir a todo agente.
- **Administrador revalidado a cada chamada**, como `vendas`, `ads` e `pedir_preco` (`FINANCEIRAS` em `credencial.ts`; o nome deixa de descrever o conjunto e muda no código, por exemplo para `REVALIDADAS`). Custo: uma leitura a mais. Na tela, qualquer membro lê a Reposição; a revalidação existe porque a chave não é um membro.
  - Criador que deixou de ser admin ativo (removido, rebaixado, nulo ou verificação com erro): `reposicao` sai das permissões efetivas **antes** do `tools/list`, de qualquer leitura da Reposição e do débito do teto, junto com `vendas`, `ads` e `pedir_preco`, que caem pela mesma regra (`permissoesEfetivas`). Só `margens` e `catalogo` continuam.
- **Exige também o módulo `reposicao` ligado na loja** (pela leitura enxuta acima, que separa desligado de erro), além do módulo `agentes`.
- **Migration:** um `alter table` com `drop` e `add` do check `permissoes <@ '{margens,catalogo,vendas,ads,pedir_preco,reposicao}' and cardinality(permissoes) >= 1`; default intocado e nenhum `update`. A RPC do pedido de preço (`@> '{pedir_preco,margens}'`) não muda.
- **Tela:** caixa "Reposição (o que pode faltar no estoque)", desmarcada.
- **Ordem de deploy:** primeiro, **em commit e deploy separados**, o filtro dos embutidos em `lerDados` (decisão h) com `reposicao` e `reposicao-diaria`, conferindo a tela e a foto do dia seguinte, para uma regressão na tela não se misturar com a ferramenta nova. Depois, a das Emendas 6 a 8: migration → `agentes` → `agente-conexoes` → merge. `credencial.ts` também é importado por `operacoes-massa` (via `_shared/operacoes/reajuste/pedido-agente.ts`), que entra no redeploy. A lista final sai de um grep no plano, com os arquivos baixados conferidos com o commit.
- **Rollback:** a edge antiga lê uma lista com `reposicao` como inválida **inteira** (`permissoesDaLinha` devolve `[]`): a chave fica só com `publiai_loja`, inclusive as permissões que ela já tinha. Fecha, não abre.
  - O check ampliado **fica no banco** durante o rollback (não se volta a migration com chave que tenha `reposicao`).
  - Para devolver as permissões antigas, com OK do Diego:
    1. pausar a criação de chaves com `reposicao` (a tela antiga já volta com o rollback do front);
    2. listar por SQL só leitura as chaves com `reposicao`;
    3. nas chaves mistas, tirar só `reposicao`;
    4. as chaves que têm **só** `reposicao` (como a do aceite) são **revogadas**, com a lista intacta: tirar o valor as deixaria com lista vazia, que o check (`cardinality >= 1`) recusa e que abortaria a correção das mistas no mesmo lote.

### Custo e carga

- **Mercado Livre: zero chamadas.** A ferramenta não passa por `depsMargens`, não abre token e não gasta as cotas de leituras e tarifas.
- **Banco:** a mesma leitura de uma abertura da tela (6 fontes, paginadas). As 60 chamadas por minuto são por chave e não protegem o banco (mesmo risco da Emenda 3).
- **Cache de 60 s por loja, reaproveitando `comCache` de `vendas.ts`** (o mesmo frescor da tela, que guarda o resultado por 60 s). O `comCache` já faz uma execução por vez: a segunda chamada simultânea, de qualquer chave da loja, **espera e recebe a mesma resposta**, sem ler o banco. Vai ao Redis só a resposta já filtrada pela lista de campos, como em `vendas`.
- **Teto diário de 200 cálculos por loja** (só cálculo sem cache conta), com contador `agt:rep:` próprio (o mesmo valor que o Diego deu para `vendas`), pela operação atômica de `limite.ts` (dia de São Paulo), fechando quando o Redis falha. É o `reservar` do próprio `comCache`.
- **Ordem:** permissão efetiva → leitura enxuta (módulo e configuração) → cache → teto → `lerDados`. Loja sem módulo ou sem configuração não gasta cota.
- **Prazo e trava:** a trava de `comCache` (60 s) é liberada pelo token do dono **só quando `lerDados` termina**, com sucesso ou erro, nunca no meio. A leitura não é cancelável: se ela demorar mais que a trava, a trava vence por TTL. Na Zaven, um cálculo leva ~1,4 s; a medição do aceite confere a folga.

### Instruções do `initialize` (a acrescentar)

- Na linha "Pergunta → ferramenta": "o que pode faltar no estoque antes da reposição chegar → publiai_reposicao_faltas".
- **Texto novo:** "'O que pode faltar antes da reposição chegar' ou 'o que vai acabar no estoque': use publiai_reposicao_faltas, se ela estiver na sua lista de ferramentas; é a mesma conta da tela Reposição. Mostre ruptura antes de vai_faltar, na ordem recebida. reposicao_chega_em é quando chegaria um pedido feito hoje; chega_em é a data de um pedido já aberto (antes de hoje = já devia ter chegado). pouco_historico ou pct_estimado_pela_familia acima de 0,5: diga que o ritmo é estimado pela família, não medido no SKU. A ferramenta não lista o que só precisa ser pedido sem faltar antes (pedir_agora vem só em contagem): para a lista completa de compra, indique a tela Reposição. lista_cortada: diga quantos SKUs ficaram de fora. sem_vendas_na_janela: diga que não há venda para estimar, não que está tudo bem. modulo_desligado ou sem_configuracao: diga que a loja não usa ou não configurou a Reposição. limite_diario ou indisponivel: diga que a consulta não pôde ser feita agora; nunca conclua que o estoque está bem. A resposta não traz fornecedor, custo nem preço; não os busque em outra ferramenta. O cartão de estoque do publiai_meu_dia é outra conta: não o use no lugar desta."
- **Descrição da ferramenta** começa com "Mesma conta da tela Reposição; não gasta cota do Mercado Livre."

### Plano de teste

TDD, sem rede:
- **Paridade, com dados congelados:** o mesmo conjunto de dados passa por `montarVisao` (a visão da tela, sem mudança) e pela ferramenta. Cada SKU listado tem os números do resultado; as contagens são as dos cards; nenhum SKU de `ruptura` ou `vai_faltar` fica de fora sem estar contado em `skus_fora_da_lista`.
- **Cenários obrigatórios de chegada** (a Zaven não tem pedido aberto, então só o teste cobre): pedido parcial; pedido vencido (`chega_em` antes de hoje, chegada projetada amanhã); pedido previsto para hoje e pedido aprovado sem data (os dois com `chega_em` = hoje e chegada projetada amanhã); chegada no mesmo dia em que o estoque zeraria; e uma família com SKUs nas três faixas.
- **Lista de campos e vazamento:** com fornecedor, CNPJ, custo, preço, id e status de pedido e usuário preenchidos com valores-sentinela, nenhum deles aparece na resposta, no erro, na auditoria, no log nem no valor guardado no cache, e as chaves da resposta são exatamente as da lista. Quantidade a caminho e data do pedido aberto saem, por desenho, só agregadas por SKU (`a_caminho`, `chega_em`).
- **Filtro:** kit, fora de linha, Não repor, Completar grade e `pedir_agora` nunca aparecem na lista.
- **Estados:** módulo desligado, sem configuração e erro na leitura enxuta dão cada um o seu estado (`modulo_desligado`, `sem_configuracao`, `indisponivel`) sem chamar `lerDados` e sem gastar o teto; `semConfig` tardio de `lerDados` vira `sem_configuracao`; erro em `lerDados` vira `indisponivel`; teto estourado e Redis fora recusam sem ler o banco; duas chaves da mesma loja chamando juntas fazem uma leitura só e recebem a mesma resposta; a trava é liberada pelo token do dono só quando `lerDados` termina, com sucesso ou erro.
- **"Sem vendas":** SKU Não repor com venda deixa `sem_vendas_na_janela` falso, como na tela.
- **Corte:** família inteira, lista que para na primeira família que não cabe, primeira família com 151 SKUs urgentes (sai cortada, nunca vazia), contagens inteiras, `lista_cortada` e ordem.
- **Permissão:** sem `reposicao`, a ferramenta some do `tools/list` e a chamada dá `sem_permissao`. Criador removido, rebaixado, nulo ou verificação com erro: `reposicao` some antes de qualquer leitura ou débito do teto, junto com `vendas`, `ads` e `pedir_preco`; `margens` e `catalogo` continuam.
- **Isolamento:** duas organizações com os mesmos códigos e sentinelas nos embutidos (seção Isolamento).
- **`initialize`:** o teste cobra o nome da ferramenta no texto. O guia `docs/reference/acesso-de-agentes.md` ganha a seção.

### Aceite real na Zaven (cada passo com OK)

1. **Pela edge real, depois do deploy:** chave temporária só com `reposicao`, criada por SQL (hash, `criada_por` do admin), como no aceite da Emenda 7. Chamadas JSON-RPC: `initialize`, `tools/list` e a ferramenta. Revogar no fim. Grava só a chave e as linhas de auditoria; nenhum dado da loja muda.
   - **Medir na própria `agentes`:** 1 chamada fria, 1 depois de 61 s (cache vencido) e 2 simultâneas (aceita uma leitura só ou duas respostas ok em sequência; a prova da execução única fica no teste). Tempo de execução e status pelo log do gateway; CPU pelo log da função (estouro de CPU aparece como erro). Critério: nenhum estouro de CPU e tempo registrado aqui.
2. **Conferência com a tela (verificação operacional, não prova de paridade):** logo depois, o Diego **recarrega** a Reposição (a tela guarda o resultado por 60 s) e confere os cards Ruptura e Vai faltar e 3 SKUs escolhidos por ele (estoque, zera em, sugestão). Se diferir, conferir na auditoria e no ledger se houve venda ou entrada entre as duas leituras antes de chamar de erro. A prova de paridade é o teste com dados congelados.
3. **Claude Desktop, conversa nova:** "o que pode faltar antes da reposição chegar?" (ocupa o Mac; aviso antes). Critério: uma chamada só na auditoria e nenhum fornecedor, custo ou preço na resposta. Amostra de 1, sem garantia.
4. **"Chega em" com dado real** só quando houver um pedido aprovado na Zaven; até lá fica coberto só pelos cenários do teste e registrado como não exercido em produção.

### Fora deste passo

- Qualquer escrita: criar, editar ou aprovar pedido de compra; marcar fora de linha ou Não repor.
- Fornecedor, custo, preço, valor do pedido, texto do WhatsApp, pedidos de compra e recebimentos.
- Consulta de um produto só, a lista de `pedir_agora` e a sugestão de Completar grade.
- Loja sem o módulo `reposicao` e a fase 2 da ADR-0207 (validade, lote, sazonalidade).
- Promoção (ideia 6): emenda seguinte.

### Revisões da proposta (2026-12-08)

Pacote sanitizado (lojas anonimizadas, sem `.env`, pasta isolada fora do repositório).

**Rodada 1 — Codex gpt-6.2-sol high: REVISAR**, 1 bloqueador e 10 importantes. Todos conferidos no código e aplicados acima:
1. **Isolamento dos embutidos (bloqueador):** a emenda dizia "todas filtradas"; só as raízes são. Medido 0 cruzadas em todas as junções; filtro explícito em `lerDados` e teste com duas lojas de códigos iguais.
2. Log e erro também na lista do que nunca sai, não só a resposta.
3. Semântica de `zera_em`, `reposicao_chega_em` (pedido hipotético) e `chega_em` (pode estar no passado; `chegada_atrasada`).
4. Contagem de famílias pela regra dos cards; `pedir_sugerido` com múltiplo; `pct_estimado_pela_familia` de 0 a 1. Achado nosso ao conferir: parte da regra da tela vive no hook do front, daí a decisão (g).
5. Corte que nunca deixa a lista vazia com ruptura.
6. Leitura enxuta de módulo e configuração antes de `lerDados`; "sem vendas" pela regra da tela.
7. Revalidação antes de qualquer leitura e do débito do teto, com permissões mistas.
8. Rollback: a edge antiga zera a lista inteira da chave; o check fica no banco.
9. Trava por loja contra rajada; condição de medição acima de 1.000 SKUs (a fase 2 da ADR-0207 não a tinha).
10. `initialize` limitado ao que a ferramenta responde, com os estados de recusa.
11. Paridade provada por teste com dados congelados e cenários de chegada; a conferência na Zaven vira verificação operacional.

**Rodada 2 — Codex gpt-6.2-sol high: REVISAR**, sem bloqueador. Da rodada 1: 4 resolvidos (2, 5, 10, 11) e 7 parciais. Mais 5 importantes novos. Todos conferidos no código e aplicados acima:
- garantia de isolamento por embutido, em tabela, conferida contra o DDL no plano;
- `zera_em` com a tolerância do cálculo; `chega_em` normalizado como na tela (sem data = hoje) e `chegada_atrasada` definido;
- `pct_estimado_pela_familia` copiado do cálculo;
- leitura enxuta que separa módulo desligado de erro (`exigirModulo` não separa);
- "sem vendas" descrito como ausência de venda computada pela Reposição, não da loja;
- revalidação: `vendas`, `ads` e `pedir_preco` caem junto, só `margens` e `catalogo` ficam;
- rollback: chave só com `reposicao` é revogada, não esvaziada;
- trava: ordem trava → teto → leitura, prazo de 45 s, trava de 120 s liberada pelo token;
- aceite mede tempo e CPU na própria `agentes`, com chamadas simultâneas.

**Rodada 3 — Fable 5.2 (subagente, contexto limpo, só leitura), pedida pelo Diego: APROVAR COM AJUSTES**, sem bloqueador. 10 achados (5 importantes, 5 menores), todos conferidos no código e aplicados acima. Alguns **substituem** o que a rodada 2 tinha posto:
1. Pedido de compra: dos pedidos abertos sai só o agregado por SKU (`a_caminho`, `chega_em`); o teste de sentinela foi corrigido.
2. Não repor como `em_dia` é redundante (o cálculo já zera velocidade e pedido). **A tela não muda**: a ferramenta deriva do resultado, e um teste compara com `montarVisao`. Substitui a decisão (g) anterior (módulo compartilhado).
3. A tela guarda o resultado por 60 s (`staleTime`), não recalcula a cada abertura; o aceite manda recarregar.
4. Trava liberada só quando `lerDados` termina.
5. O corte para na primeira família que não cabe (não pula), para nada mais urgente ficar de fora.
6. `zera_em` nunca é nulo na lista.
7. `chegada_atrasada` saiu: não era o "atrasado" da tela; o agente compara `chega_em` com `hoje`.
8. `cor` e `tamanho` vêm de `entrada.skus`, nunca de `SkuTela` (que tem custo e preço); da família, só `nome`.
9. Leitura enxuta antes do cache e do teto; `semConfig` tardio vira `sem_configuracao`.
10. `initialize` fala de estimativa pela família; aceite das chamadas simultâneas sem exigir `ocupado`.

Sobre as decisões: concordou com (a) a (d); (e) sugeriu **cache de 60 s reaproveitando `comCache`** no lugar da trava com `ocupado` (conferido: o `comCache` já faz uma execução por vez e a segunda chamada espera a primeira); (f) concordou, sem pular família; (g) discordou de mexer na tela; (h) concordou, em commit e deploy separados e antes. O texto acima já segue essas posições. Conferido também: a coluna `resultado` da auditoria é texto livre (sem check), então os estados novos não pedem migration. Fora do pacote e não conferido por ele: `exigirModulo`, `criadorAdminAtivo` com criador nulo e `gravarChamada`; o plano confere.

### Pedido de OK

1. **Aprovar esta emenda ou ajustar.** Decisões, com a minha recomendação:
   - (a) uma ferramenta, só leitura, sem argumentos;
   - (b) **permissão nova `reposicao`, desmarcada, com migration (recomendado).** A alternativa é reaproveitar `catalogo`, sem migration, mas toda chave atual ganharia a reposição sem ninguém marcar;
   - (c) **administrador revalidado a cada chamada (recomendado).** A alternativa é não revalidar, porque na tela qualquer membro lê;
   - (d) **`pedir_agora` só em contagem (recomendado).** A alternativa é listá-los também, com resposta maior;
   - (e) **cache de 60 s por loja com o `comCache` que já existe, mais teto de 200 cálculos por dia por loja (recomendado).** Tem o mesmo frescor da tela, e quem chama junto recebe a mesma resposta. A alternativa é sem cache, com trava própria e recusa `ocupado`: mais código novo e pior para o agente;
   - (f) corte em 150 SKUs, por família inteira, parando na primeira que não cabe;
   - (g) **a tela não muda (recomendado):** a ferramenta deriva do resultado do cálculo, e um teste compara com `montarVisao`. A alternativa é tirar a visão do hook para um módulo compartilhado: mexe na tela em produção sem necessidade;
   - (h) **filtro de `org_id` também nos embutidos, dentro de `lerDados` (recomendado),** valendo para a tela, a foto diária e o agente: a mesma leitura mantém a paridade. Hoje há 0 linhas cruzadas, então nenhum número muda. Vai **em commit e deploy separados e antes** (`reposicao`, `reposicao-diaria`).
2. Nenhuma medição a mais antes do código: a Zaven já foi medida acima, sem token do ML.

**Classificação: crítica** (permissão nova, migration, dado de cliente fora do app). Depois da aprovação: plano curto, TDD e revisão independente do código (Codex Sol) antes do merge.
