# Galeria: pedido incerto sobrevive à recarga + cobrança pendente de imagem que saiu da lista

**Data:** 2026-12-05 · **Classificação:** CRÍTICA (cobrança de imagem) · **Origem:** revisão Codex da ADR-0215 fatia 2
(main `2a99cb20`); bugs antigos da ADR-0201/0203.

## Diagnóstico (confirmado em código + teste que falha)

**Bug B — causa raiz no cliente.** A RPC `galeria_confirmar_exibicao` já aceita `gerada|aprovada|descartada|desatualizada`
(`20261109093335_galeria_da_cor.sql:756`). O furo está em `painel-imagens.tsx`: o poll só repete a confirmação de
`todas.filter(i => !i.exibida && validadas.has(i.id))`, ou seja, de IDs que voltam no `listar`. O `listar`
(`galeria-imagens`, `PENDENTES_DE_EXIBICAO = {gerada, aprovada}`) não devolve `desatualizada` de roteiro antigo →
a imagem vista some do poll e nunca é cobrada. Também se perde ao desmontar o painel ou recarregar.

**Bug A — causa raiz no cliente.** `ids.current` e `textoCongelado` vivem só em memória e são zerados em
`abrir()`/`fechar()`. Recarregar a página, ou só clicar em Cancelar e reabrir, gera outro `pedido_id`. A edge já é
idempotente: a repetição do mesmo `pedido_id` devolve as linhas existentes sem conferir preço nem cobrar
(`galeria-gerar/index.ts:106-119`).

Testes RED: `painel-imagens.test.tsx` › "pedido incerto e cobrança pendente" (2 casos).

## Solução (sem migration, sem mudar regra de cobrança, vaga ou teto)

Um módulo pequeno `src/lib/galeria/pendencias.ts` com `sessionStorage` por `ml_item_id` (só desta aba).

### B — confirmações pendentes
1. Imagem que passou em `imagemValida` entra num conjunto "a confirmar" (memória + `sessionStorage`
   `galeria:exibir:<ml_item_id>`, só IDs).
2. Sai do conjunto quando `confirmar_exibicao` responde ok (RPC idempotente; `cobradas` 0 = já cobrada ou não cobrável)
   ou quando o `listar` traz a imagem com `exibida: true`.
3. O poll repete a confirmação de **todo o conjunto**, venha ou não no `listar`, e continua rodando enquanto ele não
   esvaziar. Ao montar, lê o que ficou guardado (recarga/navegação).
- Nunca cobra imagem não vista: só entra no conjunto o que esta aba validou. O preço continua o do pedido (a RPC).

### A — pedido incerto
1. Antes de cada envio do `galeria-gerar`, guarda `{pedido_id, cores, missoes, correcao, correcao_de, em}` em
   `galeria:pedido-incerto:<ml_item_id>` (lista; normalmente 1 item).
2. Apaga na resposta definitiva: ok, ou qualquer recusa que não seja `rede`/`ml_indisponivel`/`falha_interna`
   (inclui `preco_mudou`, que nunca reservou: a repetição é checada antes do preço). `plano_desatualizado` mantém (o
   mesmo id segue para a troca, como hoje).
3. `abrir(pedidos)`: se um pedido da lista tem as mesmas cores e posições de um registro guardado, ele vai para a
   frente com o MESMO `pedido_id` e o MESMO texto congelado (+ `correcao_de`), o diálogo abre em modo
   "Tentar de novo" com o aviso "Um envio anterior ficou sem resposta. Confirmar repete o mesmo pedido: nada é gerado
   nem cobrado duas vezes." O operador confirma o preço de novo; **nada é reenviado sozinho**.
4. Vale também sem recarga: Cancelar e reabrir o mesmo cartão repete o mesmo id.
5. `confirmar_troca` **não** é guardado: se o pedido não chegou a reservar e o plano mudou, a edge pede a troca de
   novo.
6. Fim do registro: (a) o `listar` passa a trazer uma imagem com esse `pedido_id` (reserva confirmada → não é mais
   incerto; evita que "Tentar de novo" após falha confirmada ou "Gerar outra" repitam o id velho, ADR-0215 regra 10);
   (b) expira em 15 min (a edge termina em até ~400 s; depois disso o resultado já é definitivo).
   Para (a), `galeria-imagens` passa a devolver `pedido_id` em cada imagem (1 linha, só leitura) → redeploy dessa edge.
- Pedido de lote: só o pedido da vez fica incerto (a fila para no primeiro incerto); os seguintes nunca foram enviados.
- Preço que mudou: se o pedido incerto não reservou, a edge responde `preco_mudou` → registro apagado e novo id após
  nova confirmação (comportamento atual). Se reservou, a repetição devolve as linhas ao preço congelado do pedido.
- Nunca grava o texto da correção em log; fica só no `sessionStorage` da aba (mesmo dado que a tela já mostra).

## Tarefas (TDD)
1. `pendencias.ts` + testes unitários (guardar, ler, expirar, apagar). — Sonnet
2. Painel: bug B (conjunto + poll) — **Opus** (cobrança).
3. Painel: bug A (registro, `abrir`, limpeza pelo `pedido_id` do listar) + edge `galeria-imagens` devolve `pedido_id`
   — **Opus** (cobrança/vaga).
4. Testes extras: Cancelar+reabrir repete id; `preco_mudou` apaga; "Tentar de novo" após `falhou` com o mesmo
   `pedido_id` listado não reusa; expirado não reusa; recarga com confirmação pendente confirma ao montar; imagem nunca
   validada nunca é confirmada.
5. `pnpm preflight`; revisão crítica Codex Sol (até 3 rodadas, depois Fable 5.2).
6. Produção sob OK do Diego: deploy `galeria-imagens` → `supabase functions list` → merge ff na main.
7. Docs: TASKS.md (item ADR-0215), project-status.md, nota curta no ADR-0215 §10/§11 (regra não muda).

## Riscos aceitos
- Escopo da aba (`sessionStorage`): fechar a aba com confirmação pendente E roteiro trocado ainda perde a cobrança
  (mesmo caso de hoje, agora muito mais estreito). `localStorage` cruzaria abas e contas; não vale.
- Pedido incerto que reservou e cujas linhas viraram `desatualizada` antes do `listar` mostrar: dentro dos 15 min, o
  mesmo cartão repete o id e a edge devolve as linhas antigas sem gerar (operador vê "Geração pedida" e nada novo);
  passa ao expirar.
