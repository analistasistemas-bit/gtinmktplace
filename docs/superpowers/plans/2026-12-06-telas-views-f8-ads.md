# F8 do ADR-0219 — Ads: ranking de famílias e tabela de campanhas com facetas, Exibição e views

Plano mestre: `docs/superpowers/plans/2026-12-06-telas-views.md` (linha F8: "duas tabelas na mesma rota: prefixo de
params e chave de sessão próprios; remontagem do ranking ao mudar período"). Padrões: F5 (duas telas na mesma rota com
prefixo `v`), F6/F7 (cards como atalho), F7 (componente de aba dentro do conteúdo, `isPending`).
Classificação: MODERADA (só frontend; `telas_views` aceita qualquer `tela`).

## Hoje
- `src/pages/Ads.tsx`: URL tem `aba` (desempenho|campanhas, com fallback `localStorage` e escolha automática),
  `periodo`/`desde`/`ate`/`comparar`. Escritor `gravarUrl` via `setParams(atual => …)`.
- Desempenho → `RankingFamilias` (`src/components/ads/ranking-familias.tsx`), remontado por `key` com período, janela,
  `foco` ("Ver desempenho" vindo de Campanhas) e `atalho` ("Ver famílias acima do equilíbrio", que entra com filtro
  `acima` + ordem investimento desc). Estado local: `filtro` (todas|acima|dentro|sem_referencia, cards exclusivos),
  `busca`, `ordem`. Tabela xl (4 métricas: Investimento, ACOS direto, Equilíbrio observado, Resultado após Ads) e
  cartões abaixo de xl.
- Campanhas → `AbaCampanhas` → `TabelaCampanhas` (`src/components/ads/campanhas/tabela-campanhas.tsx`): estado local
  `visao` (resultado|eficiência = dois conjuntos de 5 colunas), `status` (Select único com os presentes), `busca`,
  `ordem`. Tabela xl + cartões.

## Decisões
1. **Duas telas de views** com prefixo próprio (padrão F5):
   - `ads-familias`: `ffaixa` (multi: `acima`, `dentro`, `sem_referencia` — `acima` inclui sem espaço, como o card),
     `fnao`, `fview`; busca `fq` fora da view. Exibição `ads-familias.exibicao`: `investimento`, `acos_direto`,
     `equilibrio`, `resultado` (Família fixa no início, Detalhes no fim).
   - `ads-campanhas`: `cstatus` (multi: status presentes ∪ os da URL), `cnao`, `cview`; busca `cq` fora da view.
     Exibição `ads-campanhas.exibicao`: as 10 métricas (Investimento, Vendas atribuídas, Receita Ads, ROAS, ACOS,
     Impressões, Cliques, CTR, CPC, Conversão); padrão = visão Resultado (5 primeiras visíveis, eficiência oculta).
2. **Visão Resultado/Eficiência vira atalho da Exibição:** os dois botões aplicam o conjunto (Resultado = Investimento
   + 4 de resultado; Eficiência = 5 de eficiência) mantendo a ordem do operador; botão aceso quando as visíveis são
   exatamente aquele conjunto. Sem parâmetro próprio: a view guarda a Exibição.
3. **Cards do ranking = atalhos** (padrão F6/F7): "Todas" = limpa `ffaixa`/`fnao`/`fq`; card de faixa aceso ⇔ Faixa é
   exatamente aquele valor ("é"); clicar no aceso desliga. Contagem dos cards = período inteiro (como hoje); menu da
   faceta conta com a busca aplicada.
4. **Atalhos que remontam o ranking escrevem na URL:** "Ver famílias acima do equilíbrio" põe Faixa = só `acima`
   (positivo) e mantém busca; a ordem inicial segue pela `key`. "Ver desempenho" (de Campanhas) limpa `ffaixa`/`fnao`/
   `fq` (a família focada precisa aparecer, como hoje) e troca a aba. Mudar o período **mantém** filtros e busca (antes
   a remontagem os zerava; agora vivem na URL — padrão F1: período fora da view).
5. **Abas:** `aba` fora das duas views. Cada tabela usa `useViewsDaTela` dentro do próprio componente com
   `montagemDecidida` (ref da página, um por tabela: a remontagem por período não reabre a favorita) e
   `podeEscrever = () => abaAtual(urlViva) === '<aba>'`. A página passa a usar `useUrlViva` (escritor único) em
   `gravarUrl`; preferência em `localStorage` e escolha automática da aba intactas.
6. **Ordenação** continua local (fora da URL e da view, como F7). Ordem do ranking que aponta coluna oculta: a lista
   cai na ordem do domínio (gasto desc) — pré-ordenar por investimento desc antes de ordenar; idem campanhas.
7. **Cartões** (abaixo de xl) seguem a Exibição (mesmas métricas visíveis, na ordem), nas duas tabelas.
8. **Limpar** (botão novo da barra, só com filtro ativo) e "Ver todas" do vazio: facetas e busca da tabela; `aba`,
   período e a view ficam.
9. Libs novas: `src/lib/ads-familias-url.ts` e `src/lib/ads-campanhas-url.ts` (estado, config de view, chave com
   ocultas ordenadas) e registros de colunas junto. `filtrarFamiliasAds` ganha a versão por faceta (contagens sem a
   própria faceta); `FiltroFamiliasAds` e `ATALHO_ACIMA_EQUILIBRIO` ajustados.

## Testes (TDD)
- libs: ler/escrever com prefixo (aba, período e a outra tabela intocados), valores inválidos, `acima` inclui sem
  espaço, semáforo desligado (tudo sem referência), contagens, config/chave.
- página: filtros de uma tabela não mexem na outra; trocar aba e voltar mantém; período novo mantém filtro; atalho
  acima; "Ver desempenho" limpa ranking e foca; cards; Visão = atalho de Exibição; ocultar coluna tira da tabela e do
  cartão; views (aplicar, Padrão, favorita não abre na outra aba nem reabre ao trocar período); status de campanha
  some da lista mas continua removível se está na URL.

## Fora
Ordenação na URL/view; Sonar; `SerieDiaria`, `ResumoConta`, `FaixaKpis` e detalhe de campanha.

## v2 — ajustes das revisões do plano (Codex r1 REPROVADO; Fable r1 APROVADO COM AJUSTES). Substitui o v1 onde conflita.

1. **Aba efetiva única** (Fable B1, Codex 3): `abaEfetiva(sp) = abaValida(sp.get('aba')) ?? abaSalva() ?? automaticaRef`
   — a mesma função no render e nos dois `podeEscrever` (a aba de `localStorage` ou automática nunca vai à URL).
2. **Exibição e views acima da remontagem** (Codex 3): wrapper `PainelFamilias` (sem `key`) com `useUrlViva` da página,
   `useExibicao` e `useViewsDaTela`; ele renderiza o `RankingFamilias` com `key` (período/janela/foco/atalho reiniciam
   só ordem e detalhes abertos). Montado só na aba Desempenho (desmonta fora dela, padrão F7). Campanhas: o mesmo na
   `AbaCampanhas` (não tem remontagem por período).
3. **"Ver desempenho" e "Ver famílias acima"** (Codex 1–2, Fable B2/6): uma escrita só (aba + filtros) e marcam
   `familiasMontagemDecidida = true` (a favorita não abre por cima de uma navegação). "Ver desempenho" limpa
   `ffaixa`/`fnao`/`fq`; "acima" grava Faixa = só `acima` positivo e limpa `fnao`(faixa) e `fq`; ordem inicial segue
   pela `key`.
4. **Campanhas sem Exibição livre** (Fable 4/5/10, Codex 4): os botões Resultado/Eficiência continuam sendo o controle
   de colunas (comportamento e troca de ordem de hoje intactos); a Visão vira estado da view (`cvisao=eficiencia`,
   Resultado omitido). Evita 0–10 colunas em `table-fixed` e o seletor de ordem vazio. Exibição livre só no ranking.
5. **Ranking — Exibição** (4 métricas): selo do semáforo sobe para a coluna Família (tabela e cartão), como na F5; as
   marcas de custo e "Composição divergente" ficam no Resultado (qualificam aquele número; oculto o número, oculta a
   marca — risco aceito). Larguras: Família 28% e Detalhes 6% fixos; os 66% restantes divididos proporcionalmente aos
   pesos atuais das visíveis. `colSpan` do detalhe = 2 + visíveis. **Ordem efetiva**: coluna oculta → primeira métrica
   visível desc (nenhuma → Família asc), aplicada à lista, ao `aria-sort` e ao seletor dos cartões (opções = visíveis).
6. **Cards do ranking**: "Todas" acende sem faixa e sem busca e limpa as duas (mudança: hoje não limpa a busca);
   `desabilitado = contagem 0 && !aceso`; "Acima" some com zero (saída pela faceta/Limpar).
7. **Barra sempre editável** (Codex 5, Fable): controles do ranking aparecem com filtro ativo mesmo com 0 famílias no
   período; idem campanhas. Semáforo desligado + `ffaixa=acima`: lista vazia, faceta removível.
8. **Status (campanhas)**: multi, opções = presentes ∪ URL; valor lido só se `^[a-z_]{1,30}$`; contagem com a busca e
   sem o próprio Status; selecionado ausente aparece com 0 e removível.
9. **Testes existentes**: `tests/pages/Ads.test.tsx` e `src/components/ads/__tests__/{tabela-campanhas,campanhas}.test.tsx`
   ganham router/QueryClient onde faltar, mock de `useViews` e `sessionStorage.clear()`; reescrever os que fixam o
   comportamento antigo (período reinicia filtro; Select de status; "Todas" que não limpa busca).
10. **Testes novos** (além do v1): favorita e "Salvar como" com aba vinda de `localStorage` e da automática (sem `aba`);
    favorita filtrante + "Ver desempenho" mostra a família aberta; "acima" com busca que excluiria todas; link `fview`
    com views atrasadas + troca de período mantém as colunas; uma tabela não mexe na outra (abrir/Padrão/Descartar);
    `fview` apagada limpa só ela; ordem em coluna oculta (lista, `aria-sort`, cartões); zero colunas; reload em
    Campanhas com `cstatus` e aba do `localStorage`.
11. **Fora**: alvo de toque 44 px de `FiltroFacetado`/`ExibicaoColunas`/`AbasViews` (compartilhados, `h-8`) — vira
    pendência própria. **Docs**: emenda F8 no ADR-0219, `TASKS.md`, `project-status.md`.

## v3 — Codex r2 (REPROVADO: 2 P1 + 2 P2). Substitui o v2 onde conflita.

1. **Hooks no nível da página** (P1 de remontagem; regra do plano mestre): `Ads.tsx` monta `useExibicao` do ranking e
   os dois `useViewsDaTela` (com os dois refs `montagemDecidida`) uma vez por visita, acima de `Tabs`, do aviso e de
   qualquer `key`. Ranking e tabela de campanhas recebem estado e callbacks por props (sem `PainelFamilias`). Ir a
   Campanhas e voltar antes de a view chegar não regrava a Exibição padrão.
2. **Barra do ranking fora do corpo** (P1 `sem_ads`): na aba Desempenho, barra (busca, Faixa, Exibição, views,
   Limpar) renderizada sempre que o período foi lido, acima do corpo; o corpo continua sendo o aviso (`sem_ads`,
   sem período, sem acesso) ou o ranking. Limpar preserva período, aba e view. Campanhas: a barra fica acima do
   aviso de lista vazia (já é assim) e aparece também no aviso de período sem campanhas.
3. **Ordem efetiva das campanhas derivada da Visão em todo render** (P2): ordem local que não existe na Visão atual
   (vinda de link, favorita, Padrão, Descartar) → primeira métrica da Visão desc; Campanha e métrica ainda visível
   se mantêm. O clique no botão Visão usa a mesma regra.
4. **Clique de cabeçalho a partir da ordem efetiva** (P2) nas duas tabelas: o próximo estado inverte a ordem
   mostrada. Opções do seletor dos cartões = Família/Campanha + métricas visíveis.
5. **Testes a mais**: `sem_ads` com `ffaixa` na URL mostra a faceta e Limpar mantém período e view; `fview` em
   sessão limpa com views atrasadas + ida a Campanhas e volta mantém as colunas da view; entrada em Eficiência por
   link e volta a Resultado por Padrão (ordem válida, `aria-sort`); ocultar Investimento e clicar ACOS inverte no
   primeiro clique.

## v4 — Codex r3 (REPROVADO: 2 P1 + 1 P2). Substitui o v3 onde conflita. Daqui em diante revisor = Fable.

1. **Aba ativa nos efeitos** (P1): `useViewsDaTela` calcula `ativaAgora = podeEscrever?.() ?? true` no render e a põe
   nas dependências dos efeitos de montagem e de limpeza de id (a escrita continua conferindo a URL viva). Assim a
   aba automática decidida depois das views ainda abre a favorita. Hook compartilhado: o efeito só reroda quando a
   atividade muda e segue guardado por `montagemDecidida`.
2. **Link de view só restaura colunas se o id ainda é o da URL viva** (P1, parte a): `urlViva.current.get(paramView)
   === idUrl` antes de `setExibicao`. Parte b (favorita sobre edição de Exibição em URL limpa) já é pendência
   compartilhada aceita (TASKS, F7).
3. **Atalhos bloqueiam só a favorita** (P2): em vez de marcar `montagemDecidida`, "Ver desempenho" e "Ver famílias
   acima" ligam uma ref da página usada em `bloqueiaFavorita` de `ads-familias`; `fview` na URL ainda restaura as
   colunas.
4. **Testes**: views prontas antes do painel, sem `aba` nem preferência → favorita abre quando a automática decide;
   `fview` + Padrão antes das views carregarem não restaura as colunas da view; "Ver desempenho" com `fview` na URL
   restaura as colunas e não abre a favorita.

## Implementação (2026-12-06)

- Libs `src/lib/ads-familias-url.ts`, `src/lib/ads-campanhas-url.ts` (+ `src/lib/__tests__/ads-views-url.test.ts`);
  barra única `src/components/ads/barra-tabela-ads.tsx`; `filtrarFamiliasAds`, `FiltroFamiliasAds` e
  `ATALHO_ACIMA_EQUILIBRIO` saíram (a ordem padrão já é investimento desc).
- `useViewsDaTela`: `ativaAgora` nas dependências e conferência do id na URL viva (2 testes novos + limpeza de id ao
  ativar). Revisão do plano: Fable r1 (APROVADO COM AJUSTES), Codex r1–r3 (REPROVADO, achados incorporados), Fable r4
  (APROVADO COM AJUSTES: 4 menores, aplicados).
- Testes: 11 de página (F8) + 2 migrados (período mantém filtro; Status facetado). Provas de vermelho: bloqueio da
  favorita no "Ver desempenho", favorita só com a aba ativa, ordem efetiva.

## Revisão do diff (r1)

- Codex r1 APROVADO COM AJUSTES (2 importantes, 3 menores) e Fable r1 APROVADO COM AJUSTES (2 importantes, 7 menores).
- Corrigido: `useExibicao` grava só depois de mudar (visitar Campanhas fixava o padrão do ranking e um link `fview`
  perdia as colunas); barra sem lista também com view ativa (Limpar em `sem_ads` sumia com Padrão/Exibição); opção de
  Status só no formato da URL; Família 94% com zero métricas; `atalhoFamilias` só no "Ver desempenho"; sem `export`
  em `ordemEfetivaFamilias`; testes: isolamento nos dois sentidos, view real no `sem_ads`, "Salvar como" com aba do
  localStorage, Padrão do ranking não toca campanhas (provas de vermelho no "Salvar como" e na Exibição).
- Aceito (ADR): `cnao`/`fnao` órfãos de link adulterado, favorita escrevendo com o Desempenho bloqueado, re-render
  da página por tecla na busca.

## Validação visual (2026-12-06)

vite preview 1440/1024/390, SW e caches limpos, org de validação. Sem Ads nessa org: painel simulado só no navegador
(RPC `ads_painel` + códigos com famílias reais do catálogo; nada escrito). Conferido: faceta Faixa, Exibição sem
ACOS (tabela com larguras redistribuídas e cartões), view salva, período 30→7 mantendo filtro e view, Campanhas com
Status/Visão/views e `cvisao` sem tocar no ranking, volta ao Desempenho intacta. Views de teste apagadas (0 restantes).
