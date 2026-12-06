# Corte do período que avança com a tela aberta (pendência do ADR-0082)

**Decisão do Diego (06/12):** opção 1 — com a tela aberta, o fim do período anda sozinho (relógio de 60 s);
quando o dia vira, a janela vira junto. Antes: a janela era resolvida na montagem (T0, `useMemo` por `periodo`)
e venda fechada depois de T0 só aparecia ao remontar ou trocar de período.

**Classificação:** crítica (KPIs financeiros, saque do Financeiro Detalhe). Revisão Fable 5.2 + Codex Sol.

## Restrição que decide o desenho

O corte não pode mudar a chave do cache a cada minuto: chave nova = carga completa (egress, ADR-0081). Hoje a
chave usa `desde` inteiro (preset tem `desde` móvel) e, fora de "termina hoje", `ate` inteiro (a janela
"anterior" de Hoje termina ontem na hora de agora).

## Desenho

1. **Chave por dias inteiros** (`chaveJanela`): `[início do dia local de desde, próxima meia-noite local do dia
   de ate − 1 ms]`, sempre em ISO. Generaliza a emenda de 06/12 do ADR-0082 (que já fazia isso só para o `ate`
   de hoje): o `queryFn` lê o filtro SÓ da chave, então o delta continua correto (filtro constante por chave), e
   o `select` (`recortarVendas`) corta a `[desde, ate]` exata da tela. As objeções antigas do comentário
   (colisão de cortes diferentes no mesmo dia; madrugada que o delta nunca traria) existiam porque o filtro
   vinha da 1ª janela; com o filtro igual à chave, deixam de valer. Custo: busca até um dia parcial a mais nas
   pontas (preset); ganho: preset, anterior de Hoje e range passam a compartilhar cache.
2. **`useJanela(periodo)`** (novo, `src/hooks/useJanela.ts`): `agora` em estado com `setInterval` de 60 s;
   `useMemo(() => resolverJanela(periodo), [periodo, agora])`. Range fica igual em valor (re-resolve sem mudar).
   Substitui o `useMemo(resolverJanela)` das telas que leem `useVendas`: Dashboard, Financeiro, Detalhe do
   líquido, Detalhe de vendas, Faturamento (abas Vendas, Geografia, Devoluções), `useVendasSku`.
   Com a chave por dia, o tick só recorta de novo (sem fetch); a venda nova aparece no próximo poll (≤ 3 min) ou
   ao focar a aba. Virada do dia: chave nova (dia novo) → uma carga completa, como abrir a tela.
3. **Quem guarda estado por `janela.desde|ate`:** selo "Novo" da aba Vendas (`aba-vendas.tsx:277`) passa a usar a
   chave do cache (`chaveVendas`) — senão a referência renasce a cada minuto e nenhuma venda nova ganha o selo.
   Financeiro Detalhe: a seleção já é podada a cada resposta (pedido que sai do recorte não fica marcado) e o
   saque já confere o recorte com a hora do clique; janela que anda com o diálogo aberto e tira um item do
   recorte fecha o diálogo sem enviar (lado seguro). Seleção não é zerada na virada do dia: a poda cobre.
4. **Fora:** Publicados, Dossiê, movimentos de estoque (não usam `useVendas` ou já reancoram). Venda na fronteira
   `janelaAnterior.ate == janela.desde` e paginação por cursor seguem em TASKS.

## Testes (RED antes)

- `chaveJanela`: preset resolvido em dois minutos do mesmo dia → mesma chave; anterior de Hoje em horas
  diferentes → mesma chave; range → dias inteiros; virada do dia → chave nova; horário de verão (meia-noite − 1 ms).
- `useVendas`: cache com venda depois do `ate` da tela fica fora do `select`; janela que avança mostra sem fetch.
- `useJanela`: avança `ate` a cada 60 s (fake timers) e troca de dia.
- Selo "Novo": venda que chega depois de um tick ainda recebe o selo.
- Provas de vermelho por mutação; `pnpm preflight`.

## Revisões do plano

- Fable r1: APROVADO COM AJUSTES. Codex r1: REVISE. Aceitos no v2 abaixo.

## v2 (após Fable r1 + Codex r1)

- `chaveJanela` pura (sem `new Date()`): `[00:00 local do dia de desde, 03:00 local do dia seguinte ao de ate − 1 ms]`.
  03:00 e não meia-noite: na volta do horário de verão a meia-noite pode se repetir (Codex reproduziu em
  `America/Goose_Bay`) e a 1ª ocorrência deixaria a hora repetida fora da busca. A sobra (≤ 3 h do dia seguinte)
  é cortada no `select`. Janela congelada mantém a chave depois da meia-noite (telas não migradas seguem certas).
- Codex r2: começo da chave às 21:00 da véspera, não 00:00 (dia que não começa à meia-noite, ex. Toronto 1919);
  conferência da chave no Confirmar; delta só com os dois períodos carregados; `useJanela` sempre chamado.
- `resolverJanela(p, agoraMs?)`; `useJanela(periodo)` → `{ janela, agora, avancar }`: tick 60 s que não avança com
  `document.hidden` e re-resolve no `visibilitychange`; range não depende do relógio. `avancar()` antes do
  `refetch` de Atualizar/Sincronizar (aba Vendas, Detalhe de vendas, Financeiro).
- Escopo + Publicados (usa `useResumoVendas`). `useVendasSku`: `janelaFixa ?? useJanela(periodo).janela` (Ads fixo).
- Financeiro Detalhe: um relógio só (o `agora` do `useJanela`); no Confirmar, a janela é resolvida de novo com a hora
  do clique e o cache lido é o da chave dela (dia virou → sem cache → recusa).
- `janelaAnterior` de Hoje: ontem no calendário local (mesma hora do relógio), não `− 24 h`.
- Selo "Novo": referência por org + período serializado + chave do cache, preservada entre ticks.
- ADR-0082: emenda (chave por dias inteiros substitui "desde inteiro"); comentário de `useVendas.ts` reescrito.
- Aceitos/fora: dado chega a cada 3 min e o corte a cada 1 min (o atual de Hoje pode ficar alguns minutos atrás
  do anterior; registrado na emenda); delta do comparativo durante carga pendente (pré-existente, igual à troca
  de período); custo do `montarVendasSku` por minuto em preset (memos em memória, sem fetch).
- Fable r2 (diff): APROVADO COM AJUSTES — `avancar()` na recusa da virada, Sincronizar avança de novo antes do
  refetch, Atualizar do Publicados, docs e testes reforçados. Aceitos.
- Codex r3 (diff, última rodada dele): REVISE — `avancar()` também invalida `['vendas']` (refetch na virada ia na chave
  velha), piso/teto na chave (dia pulado, Apia 2011), comparativo testado lado a lado. Aceitos. Registrados no ADR
  como risco aceito: relatório zerado durante a carga da virada, detalhe com relógio próprio perto da meia-noite,
  anterior de Hoje no horário de verão de outros fusos.
- Provas de vermelho: 17/17 mutações derrubam testes.
