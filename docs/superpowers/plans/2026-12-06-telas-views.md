# Plano — Padrão de filtros, colunas e views em todas as telas (ADR-0219)

Decisões do Diego (06/12): tabela genérica `telas_views`; ordem F0 → Vendas SKU → Estoque → Financeiro Detalhe →
Promoção Detalhe → Faturamento Vendas → Reposição → Pulse Radar → Ads → Revisão (só facetado); fora: Admin e
Pulse Sonar. **Cada fatia e este plano passam por revisão Fable 5.2 + Codex Sol (high, read-only).**
Rodada 1 do plano (06/12): Fable APROVADO COM AJUSTES; Codex REPROVADO (corte com duas tabelas graváveis).
Rodada 2 (06/12): Fable APROVADO COM AJUSTES (F0 liberada; portão com trava, regra por fase, revisão da migration 2);
Codex REPROVADO (portão sem trava). v3 aplica os dois; a rodada 3 do Codex e a do Fable vão junto com o diff da F0.
Ajustes aplicados na v2: migration 2 vira portão; teste SQL local; RPC valida `tela`; lista de permitidos
em `paramsComView`; normalizador e config padrão nos hooks; F3/F4/F9 críticas; critérios por fatia.
Merge na `main` ao fim de cada fatia (preflight completo + CI verde + validação visual + revisões).

## F0 · Generalização (CRÍTICA: migration + RLS). Sem mudança visível no Publicados.

### Banco (2 migrations; uma tabela gravável por vez e nenhuma sincronização)
1. `20261206082936_telas_views.sql` — cria `telas_views` (= `publicados_views` + coluna `tela` com CHECK de
   formato; índices únicos e favorita por usuário+org+tela; mesmas policies, grants por coluna com `tela` só no
   INSERT), RPC `telas_view_favoritar(p_org, p_tela, p_id)` (valida o formato de `p_tela` antes da trava,
   advisory lock por usuário+org+tela, FOR UPDATE da linha alvo da mesma tela) e copia `publicados_views` com
   `tela='publicados'` (mesmos ids/datas/favorita). A tabela antiga fica (rollback do frontend ainda funciona).
   Produção hoje: 1 view, 1 usuário, 0 favoritas.
2. `<ts>_drop_publicados_views.sql` — **portão, não sincronização**. O arquivo só é criado e commitado depois de
   Vercel ok e validação em produção, em mini-merge próprio com `db push` imediato (nunca na `main` antes disso:
   outro agente daria push). Conteúdo, numa transação só: `lock table public.publicados_views,
   public.telas_views in access exclusive mode` (nenhuma escrita antiga ou nova entre comparar e apagar), depois
   um bloco `DO` que compara `publicados_views` com `telas_views where tela='publicados'` por (id, user_id,
   org_id, nome, config, favorita) nos dois sentidos — qualquer diferença → `raise exception` — e, ainda dentro
   do `DO`, `drop function publicados_view_favoritar` e `drop table publicados_views`.
   **Quem recebe escrita em cada fase:** entre o push da migration 1 e o deploy, só a antiga (frontend antigo);
   depois do deploy, a nova (frontend novo) e a antiga só por aba/PWA antiga. Divergência do lado novo
   (`criado_em` posterior à cópia ou `atualizado_em` maior) é legítima; do lado antigo é levada à mão para a nova
   com o Diego antes de repetir o portão. A validação em produção termina com saldo zero (cria e apaga o que
   criou, devolve nome/config/favorita). **Rollback do frontend antes do drop:** volta a ler a antiga, que pode
   estar atrás da nova; aceito (1 view) e resolvido à mão. **Se o portão abortar:** o commit da migration 2 é
   revertido na hora (senão o `db push` de todos os agentes quebra nele). O SELECT de diferença roda só-leitura
   imediatamente antes do merge. **A migration 2 tem revisão própria (Fable + Codex)** e prova de vermelho/verde
   pelo `scripts/teste-sql-desfeito.py` (divergência forçada aborta; tabelas iguais passam).
   Por que não a view de compatibilidade atualizável (sugestão Codex r1): mais SQL crítico (view com grants por
   coluna, default de `tela`, RPC delegando) para proteger 1 view de 1 usuário; o portão com trava falha fechado.
   Bundle antigo (aba aberta ou PWA no service worker, `src/main.tsx`) depois do drop: a query de views falha
   (`retry: false`), a tela segue sem as abas de view e gravar mostra o erro genérico — aceito.
3. `database.types.ts`: adiciona `telas_views` e `telas_view_favoritar` (remove os antigos no passo 2).
4. **Teste SQL antes do push**: `supabase/tests/telas_views.sql` rodado por `scripts/teste-sql-desfeito.py
   <teste> <migration>` (transação sempre desfeita sobre o schema real; o banco local não reproduz a cadeia de
   migrations — tentativa de 06/12 confirmou). Prova de vermelho: sem a migration o teste falha. Cobre anônimo sem
   acesso; usuário B da mesma org não lê/altera/apaga view de A; org diferente da ativa recusada (insert e RPC);
   suporte somente-leitura não grava (`can_write_current_org`); `update tela`, `insert id/user_id/favorita`
   negados pelo grant; nome igual em telas diferentes aceito e igual na mesma tela recusado (23505 com
   `telas_views_nome_uidx`); favorita de `publicados` não mexe na de outra tela; RPC com id de outra tela → P0002
   e com tela malformada → 22023; cópia preserva ids (semeia uma linha antiga e reexecuta o `insert … select`).
   Concorrência (duas trocas de favorita; troca × delete) pela trava da RPC, igual à `publicados_view_favoritar`
   já revisada.
5. Conferência pós-push: `npm run db:check`; `has_column_privilege`/`has_function_privilege` efetivos,
   `pg_policies` de `telas_views`; cópia = origem por id.

### Frontend genérico (novos)
- `src/lib/faceta.ts`: `FiltroValores`, `casaFaceta`, `textoFaceta`, `filtroAtivo` saem de `publicados.ts`
  (que reexporta para não mexer nos imports atuais); helpers de URL de faceta:
  `lerFacetas(params, defs)` / `escreverFacetas(params, filtros, defs)` com defs `{ faceta, param, validos? }`
  (valores repetidos + `nao=<faceta>`; ex.: faceta `kit` usa o param `comkit`). A conversão de link antigo
  (`status=problema`, `comkit=1`) fica na tela, antes do helper. Os helpers são usados por `publicados-url.ts` (comportamento idêntico, testes atuais passam sem mudança).
- `src/lib/colunas.ts`: `criarRegistroColunas(defs, ocultasPadrao)` → `{ colunas, padrao, def, normalizar,
  visiveis, ehPadrao }` genérico no id. `publicados-colunas.ts` vira uma chamada dele mantendo os exports atuais.
- `src/lib/views.ts`: `ConfigView<Id>` (`{ v:1, q, exibicao }`), `ViewSalva<Id>`, `nomeDeCopia`, `LIMITE_NOME`,
  `semEstadoDeView(sp, paramsDeEstado)`, `paramsComView(atual, cfg, id, paramsDeEstado)` — **lista de permitidos**:
  apaga só `paramsDeEstado` da URL e copia de `cfg.q` só chaves de `paramsDeEstado`, nunca `view` (que o próprio
  helper põe); `config` é JSON gravável pelo usuário, então nada fora da lista entra na URL (ex.: `tab`, `kit`). `publicados-views.ts`
  fica só com o que é da tela (`configDoEstado`, `normalizarConfig`, `chaveConfig`, `PARAMS_DE_ESTADO`).
- `src/hooks/useViews.ts` (substitui `usePublicadosViews.ts`): `useViews(tela, normalizar)` (normalização da
  tela no `queryFn`, referência estável) e `useMutacoesViews(tela)` sobre
  `telas_views`/`telas_view_favoritar`; query key `['telas-views', tela, orgId]`; `erroView` traduz os novos
  nomes de índice. Toda leitura e escrita filtra `tela` e `org_id`.
- `src/hooks/useExibicao.ts`: estado de colunas na sessionStorage (`chave`, `registro`) com o `try/catch` e o
  `exibicaoNaSessao` lido antes do efeito que grava.
- `src/hooks/useViewsDaTela.ts`: o bloco "Views salvas" de `Publicados.tsx` (linhas ~1722–1800) como hook:
  entrada `{ tela, normalizar, configPadrao (Padrão/Descartar/comparação), searchParams, setSearchParams,
  paramsDeEstado, configAtual, chave(cfg) → string, exibicao/setExibicao/exibicaoNaSessao, bloqueiaFavorita(sp) }`;
  saída = as props de `AbasViews` + `navegar`. **Todo escritor de URL da tela passa por `navegar`** e deriva da
  `urlViva` no momento da escrita — inclusive o efeito do deep link `kit=` do Publicados. A troca de aba do
  Publicados (`setAba`, componente pai) segue no `setSearchParams(prev)` como antes (não é regressão); passa
  para o escritor único quando os hooks subirem ao nível da página (F7, revisão Fable F0). Assinatura provisória:
  nasce de um consumidor; nenhuma opção que o Publicados não use (prefixo de params só na F8).
  Preserva todas as armadilhas pagas: `urlViva` atualizada antes do `setSearchParams`; aplicar view troca só os
  params de estado; favorita só na montagem com a tela sem estado e sem deep link; view inexistente sai da URL;
  apagar a ativa decide a volta ao Padrão na conclusão; link de view só traz colunas se a sessão não tem.
- `AbasViews`: só o import de `ViewSalva` muda (genérico).
- `ExibicaoColunas`: props novas `registro` (do `criarRegistroColunas`) e `fixasInicio`/`fixasFim` (rótulos).
- `Publicados.tsx`: passa a usar `useExibicao` + `useViewsDaTela('publicados', …)`; nenhum comportamento muda.

### Testes
- Novos: `faceta` (ida e volta de URL genérica), `colunas` (registro genérico: id desconhecido sai, faltante
  entra oculta no fim), `views` (paramsComView com lista de params), `useViewsDaTela` (montagem com favorita,
  link de view com/sem sessão, apagar ativa, duplicar, urlViva com dois escritores no mesmo ciclo, favorita
  chegando depois de o operador mexer no filtro (não abre), mutação assíncrona durante outra mudança de URL,
  colunas editadas enquanto as views carregam (view que chega tarde preserva as colunas da sessão),
  `paramsComView` ignorando chave fora da lista; `erroView` com `telas_views_nome_uidx` → "Já existe uma view
  com esse nome").
- Existentes devem passar sem mudança de asserção: `publicados-*.test.ts`, `exibicao-colunas`, `abas-views`,
  `tests/pages/Publicados*.test.tsx` (só o caminho do mock do hook muda para `@/hooks/useViews`).
- `pnpm preflight` completo.

### Validação
Migration 1 → `db push` → `db:check` → ACL. Validação visual no `vite preview` (desktop 1440 e 390): a view
copiada aparece, salvar/favoritar/renomear/duplicar/apagar, reload limpo abre a favorita, Exibição igual.
Ordem: teste SQL local verde → revisões Fable + Codex do diff → migration 1 `db push` → `db:check` + ACL →
CI verde → ff na `main` → Vercel ok → validação em produção → SELECT de diferença → migration 2 (portão) em
mini-merge com `db push` imediato. Docs no commit: `docs/reference/modelo-de-dados.md`, `docs/TASKS.md`,
`docs/project-status.md`, ADR-0218 (tabela substituída pela do ADR-0219); Graphify atualizado depois.

## Fatias por tela (F1…F9) — só frontend, cada uma com plano curto próprio revisado (Fable + Codex)
**Classificação:** F1, F2, F5–F8 MODERADAS; **F3, F4 e F9 CRÍTICAS** (ação em massa sobre dinheiro, preço no ML
e publicação): o plano da fatia define se trocar filtro/view cancela confirmação pendente, limpa a seleção ou
mantém ocultos com aviso explícito, e há teste dos IDs enviados após aplicar view, mudar faceta e voltar no
histórico. **Cada subplano fixa os resultados esperados** (IDs enviados, destino da seleção e da confirmação
pendente; F1 unidade da contagem e volta do dossiê; F2/F6 destino dos links legados; F5 escopo de lista, KPIs e
export; F7/F8 aba preservada e independência das duas tabelas). Hooks de views montam no nível da página (aba que remonta não reabre a favorita). **Depois da F1:** tela que é aba
de uma página usa o escritor único da página (`useUrlViva` no pai, `useCanalAtivo(atualizarUrl)`), `montagemDecidida`
e `podeEscrever` do `useViewsDaTela` (padrão da F1, `src/pages/Faturamento.tsx`); a F5 (mesma rota do Vendas SKU)
prefixa os parâmetros dela.
Para cada tela: (1) facetas na URL com `lerFacetas/escreverFacetas` + links antigos da tela; (2) contagem
por opção com `casaFaceta` aplicando todos os filtros menos a própria faceta; (3) registro de colunas da tela +
`ExibicaoColunas` + `useExibicao`; (4) `useViewsDaTela('<tela>')` + `AbasViews` com `chave` canônica da tela;
(5) testes da lib + componente e migração dos testes antigos; (6) preflight, revisões, validação visual, docs.

| Fatia | Tela (`tela`) | Facetas previstas | Notas de risco |
|---|---|---|---|
| F1 | Vendas SKU (`vendas-sku`) | Família, Fornecedor, Origem; atalhos Só sem custo / Agrupar; ABC | período fica fora de `paramsDeEstado` (não bloqueia favorita nem some ao abrir view); dossiê volta por `location.state`; contagem por SKU ou família agrupada a definir |
| F2 | Estoque (`estoque`) | Situação (multi), Fornecedor; ordenação | lista em cards: Exibição só nas colunas do grid; `?produto=` da Reposição |
| F3 | Financeiro Detalhe (`financeiro-detalhe`) | Liberação (multi) | CRÍTICA: confirmação de saque já congelou IDs; seleção × filtro; export |
| F4 | Promoção Detalhe (`promocao-detalhe`) | Semáforo, Visão, Produto PAI | CRÍTICA: alvos de aderir/sair vêm da coleção maior; preservar a ação do clique; view não guarda o PAI |
| F5 | Faturamento Vendas (`faturamento-vendas`) | Origem, Status de envio | origem filtra no servidor antes do agrupamento: decidir trazer ao cliente ou faceta sem contagem; KPIs e export no mesmo escopo |
| F6 | Reposição (`reposicao`) | Fornecedor, Urgência | links `?urgencia=` e `?produto=` continuam valendo |
| F7 | Pulse Radar (`pulse-radar`) | Status, Foco | setters atuais trocam a query inteira (inclusive aba): passar por `navegar`; `?tab=` fora do estado |
| F8 | Ads (`ads-familias`, `ads-campanhas`) | Faixa; Status | duas tabelas na mesma rota: prefixo de params (`view`, `nao`, `ord`, `pg`) e chave de sessão próprios; remontagem do ranking ao mudar período |
| F9 | Revisão | Tipo (multi) | CRÍTICA: publicar envia IDs marcados mesmo ocultos; só facetado, sem views nem Exibição |
