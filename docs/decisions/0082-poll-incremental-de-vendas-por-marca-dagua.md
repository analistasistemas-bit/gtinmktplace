# ADR-0082: Poll incremental de vendas por marca d'água (`atualizado_em`)

**Status:** Aceito
**Data:** 2026-07-19
**Decisores:** Diego

## Contexto

ADR-0081 já cortou o poll de `useVendas` de 45s para 180s, reduzindo o REST de ~227 MB/dia para
~57 MB/dia. Mas o desenho continua igual: cada tick baixa a **janela inteira** de vendas com
itens, e a janela anterior — usada só para calcular variação percentual — é imutável (pedidos
fechados não mudam de `date_closed`), ainda assim é rebaixada por inteiro a cada 3 minutos.
`Dashboard.tsx:103-104` monta **duas** janelas (`vendasRaw` e `vendasRawAnt`), dobrando o
problema no pior caso.

## Decisão

Poll incremental por marca d'água: `buscarVendas` ganha um 4º parâmetro opcional
`atualizadoDesde`, que filtra `atualizado_em >= atualizadoDesde`. `useVendas` guarda o maior
`atualizado_em` do cache atual (`marcaDagua`) e, a partir do segundo tick, busca só o delta desde
essa marca, mesclando no cache existente (`mesclarVendas`, substitui por id, nunca deleta).

Contrato que isso impõe: **todo writer que altera uma coluna exibida na UI de vendas precisa
bumpar `atualizado_em`**. Sem isso o delta fica cego à mudança — a linha nunca reaparece até um
fetch completo (troca de página, refresh de sessão). `registrar_saque_ml_vendas` /
`desfazer_saque_ml_vendas` e o marcador de `tem_devolucao` em `devolucoes-io.ts` foram corrigidos
para cumprir esse contrato (ver A1/A2 do plano de execução).

A marca d'água vem sempre dos **dados** (`atualizado_em` da última linha recebida), nunca do
relógio do cliente — clock skew perderia updates em silêncio.

### Folga de 60s na marca d'água (obrigatória)

`atualizado_em = now()` no Postgres é o timestamp do **início da transação**, não do commit. Uma
escrita que começou antes de outra mas commitou depois carrega um timestamp **menor** que uma já
visível: se o poll ler entre os dois commits, a marca avança para o valor maior e a linha atrasada
**nunca mais entra no delta** — some do Faturamento até a troca de período. O backfill grava
centenas de vendas em transações concorrentes dentro do mesmo segundo (confirmado em produção:
três linhas em `.326`, `.936`, `.978` do mesmo segundo), então a janela é real, não teórica.

Por isso `marcaDagua` recua o máximo em `FOLGA_MARCA_MS = 60_000` antes de usá-lo como filtro.
Custa reler as poucas linhas do último minuto por tick e fecha a janela. É dado financeiro:
sumiço silencioso de venda não é tradeoff aceitável por alguns KB.

### Armadilha ao recriar as RPCs de saque

A migration de A1 recria `registrar_saque_ml_vendas` / `desfazer_saque_ml_vendas`. O corpo correto
é o **que está em produção** (`pg_get_functiondef`), não o da migration original
`20260702162832`: a E7 (`20260705165828_e7_rls_org.sql`) dropou `is_membro_operacao()` e reescreveu
as duas para `current_org_id()` + filtro `org_id = v_org`. Copiar da migration antiga quebraria o
saque (função inexistente) e **removeria o isolamento entre organizações** — qualquer membro
marcaria saque em venda de outra org. Foi exatamente o erro cometido na primeira tentativa, pego
na revisão.

## Alternativa descartada: Realtime em `ml_vendas`

Supabase Realtime entregaria o delta via websocket sem poll. Descartado porque exige policy de
Realtime própria (a RLS de `select` não cobre Realtime automaticamente), um canal extra por
usuário/janela, e reintroduz o problema original: o payload de cada evento ainda carrega a linha
inteira com itens. O ganho de banda não compensa a complexidade de mais uma superfície
stateful (canal, reconexão, replay) para o mesmo tipo de corte que o watermark já entrega em
poll.

### Chave de cache pela data, não pelo instante

`resolverJanela` chama `new Date()`: 'hoje' e 'mes_atual' têm `ate` = agora, e 'preset' tem
também o `desde` = agora−N. Duas montagens do mesmo período produziam ISOs diferentes por alguns
segundos e, com o ISO cheio na queryKey, viravam **caches distintos**. Como as abas do Faturamento
desmontam ao trocar (Radix `TabsContent`), cada ida e volta entre Vendas e Geografia refazia o
fetch completo da janela e ainda descartava o cache de que o delta depende — medido: 3 fetches
completos em 4 trocas de aba, contra **0** depois da correção.

`chaveJanela` troca **só o `ate`** pelo fim do dia local (era a data até a emenda de 2026-12-06), e só
quando a janela termina hoje. Isso é seguro
porque não existe venda com `date_closed` no futuro: duas janelas que terminam no mesmo dia cobrem
o mesmo conjunto pelo lado de cima. Desde a emenda de 2026-12-06 (abaixo) o `ate` da chave é o
fim do dia local em ISO e é ele, não a janela da tela, que vai para a query.

O "hoje" dessa comparação é o **dia local** (`diaLocal`), não a data do ISO. Comparar
`ate.slice(0, 10)` com a data UTC de hoje quebrou o filtro "Personalizado" do Dashboard: em BRT, o
fim de um dia local (`23:59:59.999`) já é o dia seguinte em UTC, então um range terminando ONTEM
era truncado como se terminasse hoje e colidia com a chave de `mes_atual`, que tem o mesmo `desde`
(1º do mês 00:00 local) — a tela devolvia os KPIs do mês inteiro para o range escolhido. A suíte
roda com `TZ=America/Sao_Paulo` fixo (`vitest.config.ts`) porque em UTC o bug não se manifesta.

O `desde` fica inteiro na chave, de propósito. Truncá-lo também seria mais eficiente e foi a
primeira versão — mas abre um furo financeiro: um preset resolvido às 15:00 começa às 15:00 de N
dias atrás, enquanto um range que escolha aquele mesmo dia começa às 00:00. Colidindo na chave, o
range herdaria o cache do preset e o refetch, em modo delta, nunca traria as vendas da madrugada
que faltam — KPI menor que o real, sem nenhum aviso. Preferimos perder compartilhamento de cache
a arriscar número errado. **Consequência aceita:** telas com período `preset` (Geografia,
Devoluções) continuam refazendo o fetch completo a cada remontagem, porque o `desde` delas é
móvel; 'hoje', 'mes_atual' e 'range' têm `desde` fixo e reaproveitam. Medido na troca de abas:
3 fetches completos em 4 movimentos → 2.

Fechar o resto exigiria mudar a semântica de `preset` para começar à meia-noite, o que altera os
números exibidos — decisão do dono, não de refactor.

### Emenda 2026-12-06: o filtro do delta vem da chave, a tela recorta no `select`

**Bug (pré-existente, achado na revisão da F5 do ADR-0219):** a marca d'água só é correta se o filtro
de linhas for o MESMO em todo fetch da mesma chave. A chave de "hoje" levava só a data, mas o `queryFn`
filtrava `date_closed <= janela.ate` com o `ate` da janela memoizada da tela (T0 da montagem). Venda
fechada depois de T0 ficava fora do delta; quando outra venda atualizava e a marca passava dela, ela
sumia de Faturamento, Dashboard e Financeiro até a próxima carga completa. A correção "buscar até
agora" foi revertida (relógio do navegador no filtro, cortes diferentes entre KPI e comparativo).

**Decisão:**
- A chave de janela que termina hoje carrega o limite da busca: **próxima meia-noite local − 1 ms, em
  ISO** (não `23:59:59.999` local, que se repete na volta do horário de verão; não só a data, que com
  troca de fuso mudaria o filtro sem mudar a chave). O `queryFn` lê filtro e cache **só do
  `queryKey`**, nunca da janela da tela nem do relógio.
- O `select` recorta o cache para a `[desde, ate]` de quem chama (memoizado pelos limites): KPIs,
  tabela e comparativo continuam no mesmo corte T0, e o anterior de "range só hoje" (termina hoje
  00:00, chave com o dia inteiro) não conta as vendas de hoje. Delta só com venda fora do corte
  devolve a mesma referência (structural sharing).
- O recorte do `select` respeita µs no empate com o `ate`, igual ao `lte` do SQL (o Postgres guarda µs;
  `Date.parse` corta em ms). Fica local ao `useVendas`: mudar o `dentroDaJanela` compartilhado abriria um
  buraco de < 1 ms na tendência da Vendas SKU (`jAnt.ate = j30.desde − 1 ms`).
- Carga completa deduplicada por id (`mesclarVendas([], …)`): a paginação por offset repete a linha da
  fronteira se uma venda entra durante a carga.

**Consequências aceitas:** venda fechada depois de T0 entra no cache no tick seguinte, mas a tela aberta
só a mostra ao remontar ou trocar de período (corte congelado, como antes). O selo "Novo" da aba
Vendas não marca essas vendas na remontagem (já chegam na referência inicial). Pendências registradas
em `docs/TASKS.md`: corte que avança com a tela aberta (decisão do dono), venda exatamente na fronteira
`janelaAnterior.ate == janela.desde` contando nos dois períodos e paginação por cursor.
Plano: `docs/superpowers/plans/2026-12-06-usevendas-delta-corte.md`.

### Emenda 2026-12-06b: o corte anda com a tela aberta (decisão do Diego)

**Decisão:** o fim do período anda sozinho com a tela aberta, e o dia vira junto.
- **Chave por dias inteiros com folga:** `[21:00 local da véspera do dia do desde, 03:00 local do dia seguinte ao do
  ate − 1 ms]`, função pura da janela. Substitui "`desde` inteiro" e "`ate` truncado só quando termina hoje": como o
  filtro da busca vem SÓ da chave, as colisões que aquelas regras evitavam (filtro herdado da 1ª janela) não existem
  mais. As folgas cobrem dia que não começa à meia-noite e meia-noite repetida no fim do horário de verão; o `select`
  corta as pontas; piso no `desde` e teto no `ate` garantem que a chave contém a janela mesmo em calendário com dia
  pulado. Preset, range e o anterior de Hoje nos mesmos dias dividem o cache (o preset do Publicados deixa
  de refazer a carga completa a cada abertura).
- **`useJanela(periodo)`:** relógio de 60 s parado com a aba oculta e acertado ao voltar; range fixo; `avancar()` em
  Atualizar/Sincronizar. Usado no Dashboard, Financeiro, Detalhe do líquido, Detalhe de vendas, Faturamento (Vendas,
  Geografia, Devoluções), Vendas SKU (Ads continua com a janela fixa dele) e Publicados. No mesmo dia o tick só
  recorta de novo, sem busca; a virada do dia é uma chave nova (uma carga completa, como abrir a tela). `avancar()`
  também marca as vendas como velhas: na virada o `refetch` da tela ainda iria na chave antiga.
- **Comparativo:** anterior de Hoje é ontem no calendário local, até a mesma hora (hora inexistente avança, hora
  repetida usa a 1ª ocorrência, regra do `Date`); o delta só aparece com os dois períodos carregados.
- **Saque (Detalhe do líquido):** no Confirmar a janela é resolvida com a hora do clique e o cache lido é o da chave
  dela; chave diferente da abertura do diálogo (dia virou) ou pedido que saiu do período recusa, com a seleção mantida
  e o corte da tela acertado na hora (reabrir não recusa em loop).
- **Selo "Novo":** referência por org + período escolhido + chave do cache, preservada entre ticks.

**Consequências aceitas:** o dado chega no poll (3 min) e o corte a cada minuto, então o atual de Hoje pode ficar
alguns minutos atrás do anterior; Atualizar na virada do dia busca uma vez a chave velha (a nova busca sozinha);
busca até ~3 h a mais em cada ponta; memos da Vendas SKU recalculam a cada minuto em preset (sem busca); na virada
do dia os KPIs mostram zero enquanto a chave nova carrega (igual a abrir a tela ou trocar de período) — o Exportar
fica travado nesse intervalo (também no diálogo já aberto), então nenhum arquivo sai zerado (07/12); o detalhe aberto por um KPI perto da meia-noite usa o relógio dele (pode já estar no dia novo); no
horário de verão, o anterior de Hoje segue a regra do `Date` (o Brasil não tem horário de verão hoje).
Plano: `docs/superpowers/plans/2026-12-06-corte-que-avanca.md`.

## Verificação

- Tick sem mudança: resposta `[]` (~2 bytes) em vez da janela inteira (~120 KB).
- Teste automatizado (`marcaDagua`, `mesclarVendas`) cobre merge idempotente, reordenação por
  `date_closed` e delta vazio preservando a referência (evita re-render).
- Confirmação final é o próximo ciclo de billing, junto com a métrica do ADR-0081.

## Como reverter

Remover o parâmetro `atualizadoDesde` de `buscarVendas` e voltar o `queryFn` de `useVendas` para
`() => buscarVendas(janela, origem, canal)` (fetch completo a cada tick). Não é preciso reverter
a migration — bumpar `atualizado_em` a mais nunca quebrou nada, só deixou de ser aproveitado.
