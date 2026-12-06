# Plano: delta do `useVendas` perde venda recente (ADR-0082) — CRÍTICA, financeiro

Pendência: docs/TASKS.md, "Pendência pré-existente achada na revisão da F5".
Revisões do plano: Fable 5.2 (aprovado com ajustes) e Codex gpt-6.2-sol (r1: REVISE) — achados incorporados abaixo.

## Causa raiz

Invariante do poll incremental (ADR-0082): a marca d'água (`max(atualizado_em) − 60s`) só garante
que nada se perde se **o filtro de linhas for o mesmo em todos os fetches da mesma chave**.

Quebra: `chaveJanela` trunca o `ate` em "hoje" (chave = `[desde, 'AAAA-MM-DD']`), mas o `queryFn`
filtra `date_closed <= janela.ate` com o `ate` da closure — o instante em que a tela memoizou a
janela (`useMemo(() => resolverJanela(periodo), [periodo])`). Cada tela/montagem tem um T0
diferente para a mesma chave. Sequência real:

1. Tela monta às 10:00 (T0). Carga completa até 10:00.
2. Venda B fecha 10:01 (`atualizado_em` 10:01). Delta das 10:03 filtra `date_closed <= 10:00` → B fora.
3. Venda A (antiga) muda status às 10:10 → entra no delta, marca vai a 10:09.
4. Reabrir a tela (T1 = 11:00): mesma chave, delta `date_closed <= 11:00 AND atualizado_em >= 10:09`
   → B (10:01) nunca vem. Some de Faturamento/Dashboard/Financeiro até carga completa.

## Por que a correção ingênua ("buscar até agora") foi revertida

- Relógio do navegador entra no filtro da query: atrasado → venda fora do filtro com
  `atualizado_em` já abaixo da próxima marca (mesma perda).
- O dado passa a ir além do `ate` da tela: KPIs sobem até "agora" enquanto o comparativo
  (`janelaAnterior`, Dashboard/Financeiro 'hoje') e a Vendas SKU (`dentroDaJanela`) ficam no T0
  → cortes diferentes na mesma tela.
- Virada do dia: `diaLocal(janela.ate) !== hoje` devolvia a janela congelada, mas o cache da chave
  antiga já tinha dado até outro corte.

## Correção

Separar **o que a chave guarda** de **o que a tela mostra**:

1. **Limite da busca materializado na chave** (Codex #1, Fable #2): chave que termina hoje passa a ser
   `[desde, fimDoDiaLocalISO]` (`D 23:59:59.999` local, em ISO) em vez de `[desde, 'D']`. O `queryFn`
   lê `desde` e `ate` **só do `ctx.queryKey`** (nada de closure, `chaveJanela` ou `new Date()` dentro
   dele; o `getQueryData` também usa `ctx.queryKey`). O filtro é idêntico em todo fetch da chave, mesmo
   com troca de fuso com o cache vivo (fuso novo → ISO novo → chave nova). Chave não truncada: igual.
2. **`select` recorta o cache para a janela de quem chamou** (`dentroDaJanela(date_closed, janela)`),
   memoizado com `useCallback([janela.desde, janela.ate])`: cada tela vê exatamente seu `[desde, ate]`.
   O cache bruto (de onde sai a marca) nunca é lido sem recorte. É o `select` que impede contagem em
   dobro no anterior de "range só hoje" (termina hoje 00:00 → chave truncada → cache com o dia inteiro).
3. **Carga completa deduplicada por id** (`mesclarVendas([], completo)`; Fable #5, Codex #4): a
   paginação por offset pode repetir a linha da fronteira se uma venda entra durante a carga.

4. **Fim do dia = próxima meia-noite local − 1 ms** (Codex r2 #1): `23:59:59.999` local acontece duas vezes
   na volta do horário de verão e o `Date` pega a primeira.
5. **O recorte respeita µs no empate com o `ate`** (Codex r2 #2): o Postgres guarda µs e `Date.parse`
   corta em ms; venda meio µs depois do corte, antes barrada pelo SQL, passaria no recorte. Local ao
   `useVendas` (Codex r3 #1: no `dentroDaJanela` compartilhado abria buraco na tendência da Vendas SKU).

Efeito: B entra no cache no 1º delta após fechar (está no filtro da chave e tem `atualizado_em`
acima da marca). A tela montada em T0 não a mostra (fora do seu corte, igual a hoje); remontagem ou
troca de período com relógio do navegador T1 ≥ `date_closed` mostra. Nada some "até a carga completa".

Por que não quebra o que reverteu a ingênua:
- Relógio: o filtro da query está na chave; o relógio só define o corte de exibição, que não toca a
  marca. Navegador atrasado esconde os últimos minutos (sem perda: estão no cache).
- Cortes: exibição continua no `ate` da janela da tela; comparativo e Vendas SKU já usam o mesmo T0.
- Virada do dia: chave D continua com filtro fixo em D; tela que re-renderiza depois da meia-noite
  troca para a chave com ISO inteiro (comportamento atual) — dado coerente com o filtro dela.

## Fora do escopo

- Pré-existentes, para TASKS: venda com `date_closed` exatamente na fronteira
  `janelaAnterior.ate == janela.desde` conta nos dois períodos (Codex #3); paginação por offset sem
  desempate — cursor por `(date_closed, id)` (Codex #4); "Novo" não marca vendas trazidas por delta
  entre T0 e T1 ao remontar (Fable #6).
- Decisão do Diego: **corte que avança** com a tela aberta (venda fechada depois de T0 aparecer sem
  remontar; "Atualizar"/"Sincronizar"; link KPI → detalhe recalculando a janela — Fable #4, Codex #2).
  Nunca funcionou para `date_closed > T0` desde a memoização; exige reancorar janela e comparativo juntos.

## Tarefas (TDD)

1. RED `src/hooks/__tests__/useVendas-delta.test.tsx` (`renderHook` + `buscarVendas` mockado como
   "banco" que filtra `date_closed` em `[desde, ate]` e `atualizado_em >= marca`): roteiro 1–4 acima
   (B some na remontagem); duas telas com T0 diferentes mandam o MESMO limite; tela T0 não mostra venda
   posterior que já está no cache; range passado busca até o `ate` dele; anterior de "range só hoje"
   não mostra venda de hoje; delta só com venda fora do corte mantém a MESMA referência de `data`;
   troca de fuso com o cache vivo não reaproveita a chave; carga completa com linha repetida devolve uma.
2. GREEN em `src/hooks/useVendas.ts` (só ele). Provas de vermelho: reverter cada proteção (limite da
   chave, `select`, dedupe) e ver o teste correspondente falhar.
3. `pnpm preflight`.
4. Docs: emenda no ADR-0082 (inclui corrigir "a janela real, com hora, continua indo para a query"),
   comentário de `chaveJanela`, TASKS.md, project-status.md.

Só frontend; sem migration, sem edge.
