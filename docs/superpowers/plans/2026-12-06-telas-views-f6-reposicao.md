# F6 do ADR-0219 — Reposição › Sugestões: filtro facetado, Exibição e views

Plano mestre: `docs/superpowers/plans/2026-12-06-telas-views.md` (linha F6). Padrão: ADR-0218/0219, F2 (Estoque) e F5.
Classificação: MODERADA (UI + estado de URL; sem backend, sem migration — `telas_views` aceita `tela='reposicao'`).

## Hoje (`src/pages/Reposicao.tsx`)
- Estado local: `busca`, `fornecedor` (Select único, `__todos__`), `urgencia: FiltroUrgencia` (Select único, padrão
  `precisa`), `mostrarFora` (switch). Da URL só lê `?urgencia=` (inicial) e `?produto=` (expande, rola, sempre visível).
- `?urgencia=` vem do resumo do Telegram (`_shared/reposicao/resumo.ts`: `ruptura|vai_faltar|pedir_agora`) e
  `?produto=` do selo do Estoque (`produto-card.tsx`).
- `passaUrgencia`: `precisa` = `urgencia !== 'em_dia' || pedir > 0`; `comprar` = `pedir > 0`; `em_dia` = família em dia;
  `ruptura|vai_faltar|pedir_agora` = algum SKU nessa urgência (= como os cards contam "N produtos").
- Lista em grid (8 colunas fixas em `COLUNAS`, `lista-familias.tsx`), ordem fixa por urgência; aba Pedidos à parte.

## Decisões
1. **Escopo:** só a aba Sugestões. Aba Pedidos fica como está (estado local). Hooks de views na página.
2. **Facetas (URL, `faceta.ts`, "não é" em `nao`):**
   - `urgencia` (multi): `ruptura`, `vai_faltar`, `pedir_agora` casam se **algum SKU** está nela (multi-valor por
     família, igual aos cards e ao filtro de hoje); `em_dia` casa a família **em dia e sem nada a pedir**
     (`urgencia === 'em_dia' && pedir === 0`). Assim "não é Em dia" ≡ `precisa`.
   - `fornecedor` (multi): nome do fornecedor; família sem fornecedor = valor `__sem__` ("Sem fornecedor").
3. **Padrão "o que pedir hoje" preservado sem filtro escondido no chip:** switch novo **"Mostrar em dia"**
   (`emdia=1`), irmão do "Mostrar fora de linha" (`fora=1`). Desligado (padrão), famílias em dia e sem nada a pedir
   ficam ocultas — exceto se a faceta Urgência marcar positivamente `em_dia`. URL sem parâmetro = tela de hoje.
4. **Atalho `comprar=1`** ("Com sugestão de compra", `pedir > 0`): card "Sugerido para comprar" alterna. Entra no
   estado/view.
5. **Cards** continuam com os totais da visão inteira (não seguem o recorte, como hoje). Clique em Ruptura/Vai
   faltar/Pedir agora = atalho: se a faceta é exatamente esse valor positivo, limpa; senão vira só esse valor.
   `aria-pressed` = faceta é exatamente esse valor positivo (comprar: `comprar=1`).
6. **Links legados:** `?urgencia=ruptura|vai_faltar|pedir_agora|em_dia` já são a faceta (mesmo nome de parâmetro).
   `urgencia=precisa` → sem filtro; `urgencia=comprar` → `comprar=1`; ambos reescritos na 1ª escrita da URL
   (`replace`). `?produto=` fica fora da view (como `q`): família sempre visível, expandida e rolada; não é apagado
   pela view.
7. **Contagens** por família: aplica todos os filtros (busca, outras facetas, `comprar`, ocultos por fora de linha/em
   dia) menos a própria faceta. Na contagem de Urgência, `em_dia` conta mesmo com o switch desligado (é o que
   apareceria ao marcá-la).
8. **Busca** `q` via `useTextoBusca`, fora da view (padrão F2).
9. **Exibição:** colunas `fornecedor`, `urgencia`, `tendencia`, `dias`, `a_caminho`, `sugestao` (Foto+Produto fixas).
   Grid do desktop montado das visíveis (`gridTemplateColumns` inline em `md:`), na ordem escolhida; celular segue o
   layout empilhado, só sem as ocultas. Registro `reposicao-colunas.ts`, chave `reposicao.exibicao`.
10. **Views:** `useViewsDaTela({ tela: 'reposicao' })`; estado da view = `urgencia`, `fornecedor`, `nao`, `comprar`,
    `emdia`, `fora`, `view` + exibição. Fora: `q`, `produto`. Sem `paramView` (rota só desta tela).
    `podeEscrever` = aba Sugestões ativa (a aba é estado local; na aba Pedidos a URL não é reescrita).
11. **Botão Limpar** (zera facetas, `comprar`, `emdia`, `fora`; mantém `view`, `q`, `produto`). Vazio: "Nenhum produto
    com esse filtro." quando há qualquer filtro; "Nada para pedir hoje." só sem filtro.

## Arquivos
- novo `src/lib/reposicao-url.ts` (estado, ler/escrever, legado, `recorteReposicao` com contagens, config de view);
- novo `src/lib/reposicao-colunas.ts`;
- `src/pages/Reposicao.tsx` (URL viva, FiltroFacetado ×2, switches, Limpar, AbasViews, ExibicaoColunas);
- `src/components/reposicao/lista-familias.tsx` (colunas visíveis), `cards-urgencia.tsx` (ativo por estado novo);
- `useReposicao.ts`: `passaUrgencia`/`FiltroUrgencia` saem se ficarem sem uso.

## Testes (TDD, red primeiro)
- lib: ler/escrever, legados (`precisa`, `comprar`, `em_dia`, valor inválido), casamento multi-SKU, "não é Em dia" =
  `precisa`, `__sem__`, contagens (própria faceta fora; `em_dia` com switch desligado), oculto por em dia/fora de
  linha, `produto` sempre visível, config de view (normalizar lixo, chave canônica).
- página: entra igual a hoje sem parâmetro; `?urgencia=ruptura` filtra; card alterna e `aria-pressed`; faceta
  multi + "não é"; switch em dia; Limpar; views (salvar, aplicar, Padrão); Exibição esconde coluna e o grid acompanha;
  `?produto=` sobrevive a aplicar view; aba Pedidos não reescreve a URL.
- migrar os testes atuais de `reposicao.test.tsx` (Select de urgência/fornecedor → facetas).

## Fora
Ordenação configurável (lista segue por urgência), aba Pedidos, cards seguindo o recorte.

## v2 — revisão Codex (rodada 1 do plano)
1. **Visibilidade = predicado de hoje, em ordem** (`visivel(f)`):
   1. barreira: fora de linha (`familiaForaDeLinha`) sem `fora=1` → oculta (vale também para `?produto=` e expandida);
   2. exceção: `f.codigoPai === produto` ou expandida → visível (desfazer "Não repor" na mesma linha);
   3. `fornecedor` e busca casam **e** (`casaRecorte(f)` **ou** consulta de fora de linha: `fora=1` e a família tem
      marca de produto ou de cor — ignora urgência, `comprar` e em dia, como hoje).
   `casaRecorte` = faceta Urgência ∧ `comprar` ∧ regra de em dia (oculta salvo `emdia=1` ou Urgência "é em_dia").
   **Contagens** só por mérito (passo 3 sem a própria faceta, com barreira); linha mantida por exceção ou pela
   consulta de fora de linha não conta. Testes: `fora=1&urgencia=ruptura`; `?produto=` de família fora de linha
   (oculta); marcar e desfazer "Não repor" com a linha expandida (fica visível).
2. **Escrita só na aba Sugestões:** `abaRef` (ref da aba atual) e `podeEscrever = () => abaRef.current ===
   'sugestoes'`, lido na conclusão das mutações. `bloqueiaFavorita = sp => sp.has('produto')`. `view` é o id da aba
   na URL, fora da config. Testes: mutação pendente com troca para Pedidos; favorita carregada depois de `?produto=`;
   aplicar view preserva `q` e `produto`.
3. **Cards exclusivos entre si, como hoje:** card de urgência ativa só esse valor e **limpa `comprar`**; card
   "Sugerido para comprar" liga `comprar=1` e **limpa a faceta Urgência**; clicar no ativo desliga. Pela faceta e pelo
   atalho, combinações seguem livres. Testes: as duas sequências com ruptura `pedir=0` e compra fora de Ruptura;
   entrada por `?urgencia=comprar`.
4. **Grid:** template dinâmico numa variável CSS (`style={{'--cols': ...}}`, classe `md:grid-cols-[var(--cols)]`) e a
   ordem por `md:order-[var(--o)]` em cada célula (Foto/Produto fixas antes): o celular não muda (sem template nem
   order fora de `md`), cabeçalho e células usam a mesma sequência. Fornecedor perde o posicionamento fixo de `md`.
   Ocultar Urgência no desktop mantém o selo "Fora de linha" junto do nome. Validação no navegador: reordenar
   Fornecedor e Sugestão, ocultar e restaurar, 1440/1024/390.
5. **Fornecedor da view que sumiu:** opções = fornecedores carregados ∪ valores da URL (padrão F2), ausente com 0 e
   removível; editar outra opção preserva. Teste nos dois operadores.

## v3 — revisão Fable (plano) + consolidação
- **Faceta `em_dia` = pill da linha** (`f.urgencia === 'em_dia'`, como o filtro de hoje e o legado). O oculto padrão
  (switch "Mostrar em dia" desligado) esconde só `urgencia === 'em_dia' && pedir === 0`; marcar "é Em dia" isenta
  do oculto. Cai a equivalência "não é Em dia ≡ precisa" (o padrão é o switch, não a faceta). Teste: família em dia
  com `pedir > 0` no padrão (aparece), com "é Em dia" e com `comprar=1`.
- **Fora de linha (substitui o v2 §1.3 quanto à faceta):** mantém o comportamento de hoje — com `fora=1`, família com
  marca de produto ou de cor aparece qualquer que seja urgência/`comprar`/em dia (só fornecedor e busca valem); não
  conta nas facetas. Teste do `reposicao.test.tsx:361` continua valendo sem mudança.
- **`recorteReposicao(visao, estado, busca, fixos)`**: `fixos` = `produto` + expandidas (passo 2 do v2 §1), entram na
  lista e não nas contagens.
- **`podeEscrever` sai (substitui o v2 §2):** a rota `/reposicao` é só desta tela e a aba Pedidos não lê nenhum
  parâmetro; a trava não protege nada e impediria a favorita de abrir quando as views carregam com Pedidos aberta e o
  "Salvar como" concluído lá de marcar a view. Fica `bloqueiaFavorita: sp => sp.has('produto')`.
- **Legado na leitura:** `lerEstadoReposicao` converte `urgencia=precisa` (some), `urgencia=comprar` (→ `comprar`),
  descarta inválidos; a URL é reescrita na montagem por `replace` só se mudou. Testes: os três links do Telegram,
  `urgencia=comprar&urgencia=ruptura`, inválido não vira "modificada".
- **Cards:** exclusivos como no v2 §3; o card ativo é o único valor positivo da faceta (ou `comprar` sem faceta).
  Clicar card com multi/"não é" ativo substitui (como hoje o Select). Cards com total da visão inteira: exceção ao
  precedente F5 registrada na emenda do ADR-0219.
- **`comprar=1` visível:** chip "Com sugestão de compra ×" na barra de filtros.
- **Limpar** apaga também a busca (padrão F2); vazio "Nenhum produto com esse filtro" considera a busca.
- **Grid:** registro com largura e alinhamento por coluna; selo "Fora de linha" e "chega dd/mm" vão junto do nome se
  Urgência estiver oculta; no celular, grade de métricas com 0–4 itens (sem wrapper vazio).
- **Fornecedor:** opções = fornecedores da visão inteira (`nome.trim()`, vazio → `__sem__`) ∪ valores da URL.
- `passaUrgencia`/`FiltroUrgencia` saem (cards passam a receber `ativo` próprio). Docs: emenda no ADR-0219.

## v4 — revisão Codex (rodada 2 do plano: APROVADO COM AJUSTES) — plano fechado
- Contagens pelo predicado normal sem a própria faceta (mérito): fixo que casa conta, fixo que não casa não conta;
  cor fora de linha parcial conta. Teste: expandir/fechar não muda contagem.
- Card de urgência ativo ⇔ faceta = esse valor positivo isolado **e** sem `comprar`; card de compra ativo ⇔
  `comprar` sem faceta Urgência. Clique no ativo desliga; nos demais estados aplica só aquele e limpa o outro.
- Sem reescrita na montagem (substitui v3 "legado reescrito por replace"): a leitura já é tolerante e a 1ª escrita
  limpa. ponytail: link antigo à mão com valor inválido não abre a favorita naquela entrada (o Telegram só gera
  valores válidos, que são filtro e não abrem a favorita de qualquer forma).
- Testes extras: trocar de aba preserva a URL; "Salvar como" concluído em Pedidos marca a view.

## Revisões do diff
- Codex r1 e Fable: APROVADO COM AJUSTES (corrigidos em f58ed1ba). Codex r2: APROVADO COM AJUSTES (d7727a86).
- Codex r3: APROVADO COM AJUSTES — risco aceito, sem mudança: URL com o legado `urgencia=comprar` **e** `view=` ao
  mesmo tempo, com a view apagada e o refetch antes do `onSuccess`, deixaria `comprar=1` na Padrão. Esse estado só
  existe montado à mão: favoritos antigos são anteriores às views, o link do Telegram não leva `view` e toda escrita do
  app (inclusive abrir view) já sai canônica.
- Fora, de propósito: `negarPendente` do `FiltroFacetado` (anterior à F6, compartilhado) e o teste "Salvar como
  concluído em Pedidos" (comportamento do hook genérico).
