# F9 do ADR-0219 — Revisão com filtro facetado (sem views, sem Exibição)

Classificação: **CRÍTICA** (publicar em massa no Mercado Livre envia os IDs marcados, mesmo os que o filtro esconde).
Só frontend; sem dado, query, RLS ou edge novos. Base: `useUrlViva`, `useTextoBusca`, `faceta.ts`, `FiltroFacetado`.
Plano pai: `2026-12-06-telas-views.md` (linha F9: "Tipo (multi); publicar envia IDs marcados mesmo ocultos; só
facetado, sem views nem Exibição" — a tela é por lote).

## Hoje (`src/pages/Revisao.tsx`, rota `/revisao/:loteId`)
- Filtro de escolha única em abas (`useState<FiltroOp>`): Todos, CREATE, UPDATE, Avisos (preço abaixo de 20%),
  Incompletas, Preço alterado (só aparece com UPDATE). Contagem sobre o lote inteiro (ignora a busca).
- "Só com cores novas" (botão, `useState`, E com a aba), busca (`useState`), "Ocultar sem estoque" (apresentação das
  variações abertas, não filtra famílias). Nada na URL: recarregar perde tudo.
- Seleção `Set<familiaId>` sobrevive a qualquer filtro. "Selecionar todos" marca só as publicáveis visíveis; "Desmarcar
  todos" desmarca só as visíveis. **`confirmarPublicacao` envia `[...selecionadas]` inteiro**; o diálogo não lista as
  famílias e as contas dele (famílias, cores, CREATE/UPDATE, preço alterado, divisão, canais) usam a seleção inteira.
  Ou seja: família marcada e escondida pelo filtro é publicada sem o operador vê-la.
- Rota sem `key`: ir de `/revisao/A` para `/revisao/B` mantém a seleção de A na mesma montagem.
- Nenhum link do app abre a Revisão com query (todos são `/revisao/:id` puro).

## URL
| Param | Valor |
|---|---|
| `tipo` (+ `nao=tipo`) | multi: `CREATE`, `UPDATE` |
| `situacao` (+ `nao=situacao`) | multi: `avisos`, `incompletas`, `preco_alterado`, `cores_novas` |
| `q` | busca (`useTextoBusca`) |

Valor inválido some na leitura. Sem views (a tela é por lote) e sem Exibição (lista de cartões, sem colunas).
"Ocultar sem estoque" fica local (é apresentação, não filtro).

## Filtros e contagem
- Novo `src/lib/revisao-url.ts`: `lerEstadoRevisao`/`escreverEstadoRevisao`, `situacoesDe(f)` (avisos =
  `precoAbaixo20pc`; incompletas = `familiaIncompleta`; preco_alterado = UPDATE com `temAlteracaoPreco`; cores_novas =
  `coresNovasComEstoque(f).length > 0`, as mesmas regras de hoje) e `recorteRevisao(familias, estado, busca)` →
  `{ visiveis, contagens: { tipo, situacao } }`. Tipo e Situação com `casaFaceta` (OU dentro, E entre). Contagem por
  família, com busca + a outra faceta (exclui a própria). `filtrarFamilias` sai (testes migram para o recorte).
- Barra: `FiltroFacetado` "Tipo" e "Situação", busca, "Limpar filtros" (com filtro ativo; limpa tipo, situação e `q`),
  "Ocultar sem estoque" como hoje. Abas saem.
- "Só com cores novas" vira atalho da faceta: aceso quando Situação = exatamente {é, [cores_novas]}; clicar grava
  isso (mantém Tipo e busca) ou limpa a Situação se já aceso. Contagem do botão = a da opção na faceta.
- Aviso "preço abaixo de 20%" aparece com Situação "é" contendo `avisos`.
- Paginação volta à página 1 quando tipo, situação ou `q` mudam.

## Seleção × filtro (decisão crítica, mesma linha da F4)
1. **Seleção sobrevive aos filtros** (como hoje). "Selecionar/Desmarcar todos" seguem agindo só nas visíveis.
2. **Aviso:** a barra fixa mostra "N família(s) · M cor(es) · **K fora do filtro**" (`text-warning`) quando há marcadas
   fora de `visiveis`.
3. **Inclusão explícita no diálogo:** ao abrir, congela `noFiltro` = marcadas que estão em `visiveis` naquele clique.
   As marcadas fora dele aparecem numa lista "Fora do filtro atual" com checkbox **desmarcado** por família; o operador
   inclui uma a uma. **Alvo** = marcadas ∩ (`noFiltro` ∪ incluídas). Envio, textos e todas as contas do diálogo
   (famílias, cores, CREATE/UPDATE, Tipo de anúncio, Somente estoque, preço alterado e exceções, conferência de
   promoção, divisão, avisos de canal) passam a usar o alvo; exceções enviadas = exceções ∩ alvo. Alvo vazio →
   "Confirmar publicação" desabilitado.
4. **Confirmação amarrada ao filtro:** o clique grava a chave do estado da URL (`tipo`, `situacao`, `nao`, `q`). Efeito
   fecha o diálogo se a chave da URL muda (voltar no histórico com o diálogo aberto); `confirmarPublicacao` relê
   `urlViva.current` e recusa (toast, fecha, nada enviado) se mudou. Família do alvo que deixou de ser publicável
   (refetch/realtime) também recusa o envio com toast.
5. **Lote remonta:** `key={loteId}` no elemento da rota (`RevisaoRota`, como `PromocaoDetalheRota`): seleção, diálogo e
   exceções nunca atravessam lotes.
6. Depois do envio: como hoje (limpa seleção e exceções, navega para o relatório).

## Testes (RED antes)
1. `src/lib/__tests__/revisao-url.test.ts`: ler/escrever (inválidos somem, `q` preservado ao escrever estado), Tipo
   multi, Situação OU, "não é", busca com acento (migra `Revisao.busca.test.tsx`), preço alterado (migra
   `Revisao.test.tsx`), contagens excluindo a própria faceta.
2. Página (`src/pages/__tests__/Revisao.filtros.test.tsx`, mocks do polling + `publicarFamilias`): faceta → URL; URL
   inicial aplica; Limpar; atalho cores novas; aviso de preço.
3. **IDs enviados (crítico):** marcar A (CREATE) e B (UPDATE) → Tipo = CREATE → barra "1 fora do filtro" → diálogo
   lista B desmarcado → confirmar envia só `[A]`; incluir B → envia `[A, B]`; texto do diálogo conta o alvo.
4. Diálogo aberto + voltar no histórico fecha sem enviar; família do alvo que vira não publicável recusa o envio.
5. Trocar de lote (`/revisao/A` → `/revisao/B`) zera a seleção.

## Entrega
`pnpm preflight` → Fable + Codex do diff → playwright (vite preview, 1440/1024/390, SW e caches limpos, só leitura:
nada publicado) → docs (ADR-0219 emenda F9, `TASKS.md`, `project-status.md`) → push → CI → ff na main → Vercel →
limpeza.

## v2 — revisão do plano (Fable: APROVADO COM AJUSTES; Codex rodada 1: REPROVADO)
1. **Cores novas fica em E, filtro próprio** (Codex 4, Fable 10). Situação = `avisos`, `incompletas`,
   `preco_alterado` (OU). "Só com cores novas" segue botão, gravado em `cores=novas` (E com Tipo, Situação e busca);
   contagem do botão = famílias com cores novas no recorte sem ele. Barra de "Selecionar todos" aparece com lista não
   vazia ou o botão aceso (Fable 7). Opção "Preço alterado" só com UPDATE no lote ou já marcada na URL (Fable 8).
   Aviso de preço com Situação = é exatamente [avisos] (Fable 9). Contagens das facetas passam a respeitar a busca
   (registrar na emenda; Fable 6).
2. **Seleção válida derivada + poda** (Fable 2, Codex 2). `marcadas` = selecionadas que existem em `familias` e são
   publicáveis; barra, diálogo e alvo partem dela. Efeito poda da seleção (e das exceções) os ids que sumiram do lote
   ou deixaram de ser publicáveis — hoje o checkbox fica desabilitado e o operador não conseguiria desmarcar.
3. **Snapshot com impressão digital** (Codex 1–2, Fable 3; padrão F4 v3). Ao abrir: `chave` = pathname + estado do
   filtro **do mesmo render que fez `visiveis`** (`lerEstadoRevisao(searchParams)` + `q` renderizado); não abre se a
   localização efetiva do router (`navigator.location`, como a F4) ou a URL viva difere dela (escrita pendente / `q` em
   transição). Grava `noFiltro` (marcadas visíveis), `fora` (marcadas ocultas) e `digital` = `JSON.stringify` de cada
   família marcada. Inclusões dos ocultos moram no snapshot (zeram ao reabrir). Efeito e `confirmarPublicacao`
   recusam (fecha + toast "A lista mudou: confira de novo", nada enviado) se: localização efetiva ou chave do render
   ≠ `chave`; alguma família do snapshot sumiu, não é mais publicável ou mudou a digital (cobre sair do recorte com a
   mesma URL e mudança ainda publicável). Servidor continua sem versão por família (fora do escopo; registrar).
4. **Um alvo para tudo** (Fable 1/4/5, Codex 3). Alvo = `noFiltro` ∪ incluídas. Dele saem: texto do diálogo, contagem
   de variações (rótulo passa a "variação(ões) incluída(s)"), Tipo de anúncio, bloco de já publicados, lista de preço
   alterado, exceções **enviadas = exceções ∩ ids da lista de preço alterado do alvo** (o que o operador vê), conferência
   de promoção, divisão (com o mesmo modo efetivo), avisos de canal, toast (`alvo.length`). Texto de só UPDATE vira
   "Vou atualizar N família(s) já publicada(s)" (o modo efetivo está no bloco abaixo). Alvo vazio: texto "Nenhuma família
   no envio: inclua abaixo as que quer publicar" e Confirmar desabilitado. Diálogo avisa "K com preço abaixo de 20% do
   da planilha" quando houver no alvo (Codex 4). Barra fixa: N famílias · M variações **do filtro** + "K fora do filtro".
5. **Testes extras:** payload completo (`familia_ids`, `listing_type`, canais, global ligado/desligado, exceções) com
   exceção de oculta incluída e não incluída e exceção cujo preço deixou de divergir; marcada que virou incompleta ou
   sumiu do lote antes de abrir (podada) e depois de abrir (recusa); refetch que tira marcada do recorte com a mesma URL
   e diálogo aberto (fecha, zero envio); executar com URL efetiva já mudada antes do render (Voltar/Avançar com
   entradas distintas no `MemoryRouter`) → zero envio; todas ocultas → Confirmar desabilitado; cancelar e reabrir zera
   inclusões; Avisos + cores novas em E; Selecionar/Desmarcar todos atua no recorte inteiro (duas páginas) e filtro
   volta à página 1; "Ocultar sem estoque" não filtra famílias; trocar de lote pela rota real zera seleção.

## v3 — rodada 2 do Codex (REPROVADO) · a rodada 3 vai junto com o diff
1. **Cache à frente do render** (P1). No clique de Confirmar, a digital é comparada também com
   `queryClient.getQueryData(QK.familias(loteId))` (dado já mapeado); família do snapshot ausente, não publicável ou
   diferente no cache → recusa sem enviar. Teste: cache atualizado sem re-render → zero `publicarFamilias`.
2. **Promoção pendente bloqueia** (P2). Confirmar desabilitado enquanto "Conferindo promoções…" (inclusão de oculta
   pode disparar nova consulta). Modo por UPDATE = global + exceções efetivas (só as da lista visível), o mesmo no
   payload, na divisão e nos avisos de promoção.
3. **Redação** (P2). Situação "Preço >20% abaixo"; banner e aviso do diálogo: "mais de 20% abaixo do preço da sua
   planilha" (regra de `familiaFromRow`: `precoPublicacao < preco × 0,8`).
4. **Toast** (P2): segue `familiasEnviadas(alvo.length, resultado)` (desconta recusadas). Teste de recusa parcial.
5. **`cores` no contrato** (P2): `chaveFiltroRevisao` cobre tipo, situação, `nao`, `cores` e `q`; ela é a base do reset
   de página, da abertura e da confirmação; Limpar remove os cinco.
6. **Teste de páginas** (r1 #5): lote com mais de uma página — Selecionar todos marca as publicáveis do recorte
   inteiro, mudar filtro volta à página 1; "Ocultar sem estoque" não muda a lista de famílias.

## Revisão do diff (Fable: APROVADO COM AJUSTES; Codex rodada 3: REPROVADO → rodada 4 com o Fable)
- **Versão da marcação** (Codex P1): cada marcação guarda a digital da família no clique; família que mudou entre marcar e
  abrir o diálogo vai para a lista de pendentes ("mudou desde que você marcou"), desmarcada, como as de fora do filtro.
- **Diálogo lista o envio** (Codex P2): "Ver as N família(s) do envio" com código PAI, título e operação (cobre o
  Selecionar todos de páginas não abertas). Pendentes mostram o código PAI e o levam no nome acessível (homônimas).
- **Promoção** (Codex P2): `isFetching` (não só `isLoading`) trava Confirmar e o handler.
- **Altura** (Codex P2): diálogo limitado à viewport, com rolagem; rodapé alcançável.
- **Testes** (Fable): payload completo com global "Somente estoque" + exceção da incluída; promoção pendente trava;
  barra sem "0 família(s)" quando todas estão fora do filtro. Provas de vermelho: 10 mutações, todas vermelhas.

## Validação visual (vite preview, 1440/1024/390, SW e caches limpos, só leitura)
- Org de validação: lote real com 1 família já publicada → 6 famílias simuladas **só no navegador** a partir dela
  (CREATE, UPDATE com preço alterado, aviso de preço, incompleta, cor nova). Escrita bloqueada no navegador; publicar
  nunca confirmado. Nada gravado em produção.
- Tipo = CREATE grava `?tipo=CREATE`; barra "1 família(s) · 1 variação(ões) incluída(s) · 1 fora do filtro"; diálogo
  envia 1 e lista a UPDATE oculta como pendente (código PAI, "fora do filtro"); incluída → "publicar/atualizar 2".
- Situação "Preço >20% abaixo" mostra o aviso com a redação nova; "Só com cores novas" grava `cores=novas` e sobrevive
  ao reload; Cancelar mantém a seleção ("2 fora do filtro"). 1024 e 390: barra de filtros quebra sem cortar.
