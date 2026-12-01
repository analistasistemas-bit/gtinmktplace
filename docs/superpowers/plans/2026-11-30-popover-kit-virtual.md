# Popover do Kit Virtual em Publicados — plano

**Objetivo:** localizar os anúncios do Kit Virtual sem sair de Publicados. Clique na badge "Compõe kit
virtual" (linha do produto) lista os kits; clique na pill "Kit Virtual" (linha do kit) lista os produtos
componentes. Cada item: título, MLB, status, Clássico/Premium, preço atual, estoque, "ML ↗" e "Ver na lista".

**Classificação:** moderada (5 arquivos, só frontend, sem migration/edge, sem escrita no ML).

**Decisões do grilling (Diego, 30/11):** popover (não sheet); ações ML + Ver na lista (troca filtro se o
alvo estiver oculto, como o foco do kit com variação); dois sentidos; badge perde o tooltip (vira botão
com `›`), outras badges de kit inalteradas; quantidade por componente e componente sem anúncio no
PubliAI em linha cinza.

## Design (system work — herda tokens)
- `PopoverContent` existente, `w-80`, `p-0`; cabeçalho `text-xs font-medium text-muted-foreground`
  ("Kits virtuais com este produto · N" / "Produtos deste kit · N"); lista `max-h-80 overflow-y-auto`
  com `divide-y`.
- Linha: título `text-sm font-medium line-clamp-2`; 2ª linha `text-xs text-muted-foreground
  tabular-nums`: `MLB… · Clássico · R$ 43,54 · 12 em estoque`; `StatusPill` só quando status ≠ ativo
  (o caso normal fica quieto; pausado/encerrado chamam atenção); quantidade `2×` à esquerda do título
  quando > 1 (modo kit) ou "leva 2×" (modo produto).
- Ações: `Button variant="ghost" size="sm"` com `ExternalLink` "ML" (link `target=_blank`) e
  `LocateFixed` "Ver na lista". Sem permalink → botão ML ausente.
- Componente sem anúncio: linha `text-muted-foreground`, "Código X · sem anúncio no PubliAI", sem ações.
- Trigger: badge atual vira `PopoverTrigger` (mesmas classes) + `ChevronRight` 3 px; pill "Kit Virtual"
  vira `<button>` com as classes da `StatusPill info` + chevron. `aria-haspopup="dialog"` vem do Radix.
- Destaque da linha alvo: `ring-2 ring-inset ring-primary` + `bg-primary/5` por 2,5 s, scroll
  `block: center` (auto com reduced-motion) — mesmo idioma do `KitsComVariacao`.

## Tarefas (TDD)
1. **Dados** — `queries.ts`: select `kits_virtuais_componentes(codigo_pai, codigo, quantidade, ordem)`;
   novo campo `PublicadoItem.kitVirtualItens?: {codigoPai: string|null; codigo: string|null;
   quantidade: number}[]` ordenado por `ordem`. `kitVirtualComponentes` inalterado (filtros/fiscal).
2. **Puras** (`publicados.ts`) + testes:
   - `kitsVirtuaisDoProduto(itens, codigoPai)` → `{ kit: PublicadoItem; quantidade: number }[]`
     (kits cujo `kitVirtualItens`/`kitVirtualComponentes` contém o código; ordem por título).
   - `componentesDoKitVirtual(itens, kit)` → `{ quantidade, codigo, anuncios: PublicadoItem[] }[]`
     (anúncios = itens não-kit, não incompletos, com `codigoPai` igual; vazio = sem anúncio).
   - Mover `STATUS_LABEL`/`STATUS_TONE` de `Publicados.tsx` para reuso (sem mudar valores).
3. **Componente** `src/components/kit-virtual/popover-kit-virtual.tsx` (+ teste RTL): renderiza as duas
   listas, `onVerNaLista(mlItemId)` fecha o popover e chama o callback.
4. **Badge** — `BadgesKit` recebe `popoverVirtual?: ReactNode`; marca `virtual/tem` com conteúdo vira
   Popover (sem tooltip); demais seguem Tooltip. Teste em `badge-kit.test.tsx`.
5. **Tela** — `Publicados.tsx`: estado `alvoLinha {mlItemId, seq}`; efeito: na página → scroll +
   destaque; em `itensExibidos` → muda página; só em `doCanal` → filtro `{busca: mlItemId}` limpando os
   demais; fora → toast "Anúncio não está na lista deste canal". `TableRow` de `LinhaTabela` e
   `LinhaKitVirtual` ganham `data-ml-item-id` + prop `destacado`.
6. **Validação** — `pnpm test` (alvos), `pnpm preflight`, Playwright: abrir popover nos dois sentidos,
   ML abre aba, Ver na lista rola/destaca, tema claro e escuro, 390 px.

## Revisão 1 (Codex gpt-6.2-sol: REVISE → incorporado)
- **Identidade do componente (P0):** componente = SKU (`user_product_id`/`item_externo_id`), não o código pai.
  Duas identidades explícitas: *componente* (link ML = `/up/<userProductId>`, fallback
  `urlAnuncioML(item_externo_id)`) e *linha destino* (item com `mlItemId === item_externo_id` ou
  `mlItemIdsUP` contendo; fallback por `codigoPai` só se `item_externo_id` nulo). Só itens do canal ML
  (`canal ?? 'mercado_livre'`), não-kit, não-incompletos. Consultor (Grok 4.7 xhigh, pelo Diego): linha
  destino que agrega >1 MLB **não mostra estoque/preço** (seriam da família); mostra `SKU <codigo>` e status.
- **Foco (P0):** estado próprio `alvoLinha` (não mexe em `focoPedido`). Resolve só quando o `tr` com
  `data-ml-item-id` existir no DOM; página → muda página; oculto → filtro inteiro `{busca: MLB}`;
  confirma por id exato; desiste após 8 s com toast. Linha recebe foco (`tabIndex=-1`) ao chegar.
- **Quantidades (P1):** produto→kits: um kit por linha, quantidade = soma dos componentes do kit que casam
  a linha; sem `kitVirtualItens` → quantidade desconhecida (não exibe). Kit→produtos: um item por
  componente (UPs distintos com mesmo código ficam separados); "sem anúncio no PubliAI" só quando não há
  linha destino no canal (encerrado carregado conta como destino — a busca o acha).
- **Interação (P1):** `PopoverTrigger asChild` num único `<button>`; `stopPropagation` no gatilho e no
  conteúdo; `aria-label` no conteúdo; Radix devolve o foco ao gatilho; teste de teclado (Enter/Esc).
- **Status (P2):** o popover recebe o nó de status pronto (`BadgeStatus` de Publicados), sem duplicar mapas.

## Revisão 2 (Codex: REVISE → incorporado)
- Select inclui `user_product_id, item_externo_id`; `kitVirtualItens` carrega ambos. Destino: MLB exato →
  UP (via `mlItemIdsUP`) → código pai.
- "Ver na lista" cancela `onCloseAutoFocus` (Radix) para a linha manter o foco; Esc restaura no gatilho.
- Status/estoque/preço/Clássico-Premium do componente vêm do **status ao vivo por MLB** (`statusData.itens`,
  já carregado) do `item_externo_id` — dado exato do SKU (supera a decisão de esconder números; sem
  MLB ao vivo, cai no que a linha destino tem quando ela é de MLB único, senão omite).
- Partição sem o componente (P1-3): aceito. A badge é por **produto** (semântica atual do `indiceKits`,
  usada também pelo filtro); componente Legacy multi-variação é recusado pelo ML, então o caso é raro.

## Fora de escopo
Popover nas badges de kit vinculado/variação; refazer/encerrar no popover; miniatura.
