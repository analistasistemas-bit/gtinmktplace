# ADR-0226 — Varredura de famílias presas em `publicando`

**Status:** Aceito (no ar em 2026-12-16, main `a7fa874c0`)
**Data:** 2026-12-16
**Decisor:** Diego
**Relacionado:** [ADR-0006](0006-qstash-em-vez-de-postgres-queue.md) (QStash), [ADR-0034](0034-serializacao-publicacao-ml.md) (fila serial por
conta ML), [ADR-0201](0201-galeria-da-cor-por-ia.md) (escrita adiada), [ADR-0094](0094-estoque-unico-cadastro-manual.md) (push absoluto).

## Contexto

Em 16/12/2026, entre 13:50 e 14:03 BRT, o banco ficou sem responder (rajada de consultas da tela do lote, corrigida em
`main` `732ec0ce2`). Dois workers de UPDATE escreveram no Mercado Livre e não conseguiram gravar `familias.status =
'publicado'`; responderam 200 à QStash. As famílias ficaram em `publicando` para sempre: nenhum job as move, o "Reenviar"
só enxerga `erro` e o lote não finaliza. Foi preciso destravar à mão.

A correção óbvia (o worker devolver `retry` quando o status não grava) foi reprovada pela revisão do Codex: repetir o
UPDATE **não é idempotente**. O estoque vai em valor absoluto e uma venda entre as tentativas seria desfeita; no Legacy, se
o `ml_variation_id` também não gravou, a cor seria criada de novo. E a fila desiste após 10 tentativas.

## Decisão

Destravar sem nunca tocar o ML: uma varredura agendada marca como `erro` a família que **ninguém mais vai processar**, e o
operador decide o "Reenviar".

1. **`familias.publicando_desde`** (migration): preenchida por trigger sempre que o status passa a `publicando`, em
   qualquer fluxo (publicar, atualizar, adicionar variação, kit vinculado). Nenhum worker muda.
2. **Edge `varrer-familias-presas`**, chamada por um schedule da QStash a cada 10 min (`*/10 * * * *`, criado no
   deploy). Sem modo usuário; a assinatura é verificada **com a URL desta edge**. Marca
   a família só se **todas** valerem:
   - `status = 'publicando'` há mais de **30 min**;
   - **todas** as filas `publish-ml-<dono>` dos donos da org (membros em `profiles` + todo `familias.user_id` da
     org) não estão pausadas e têm `lag = 0` (fila inexistente, 404, = dono que nunca publicou = parada). É a org, não o dono da família, porque o kit encadeado vai na
     fila do dono da família base;
   - nenhuma dessas filas tem evento na QStash nos últimos **15 min** (filtro `fromDate`; retry registra evento a
     cada tentativa, com menos de 3 min entre elas);
   - não há linha em `ml_escritas_adiadas` para a família (ADR-0201: ela é acordada por mensagem própria);
   - não há raiz em `anuncios_externos` com `mudando_composicao` para a família (o reconciliador UP é dono dela).

   Qualquer leitura que falhe (fila, logs, tabelas) = **não marcar** (fail-closed).
3. Marca uma a uma com `status = 'publicando'` **e** o mesmo `publicando_desde` lido. Um Reenviar entre a leitura e a
   gravação renova `publicando_desde` (trigger), então rodada atrasada não derruba a tentativa nova. As exclusões não
   são relidas na gravação: com as filas paradas não há worker para criar escrita adiada ou composição, e a família em
   `publicando` não pode ser reivindicada por outro fluxo (todos exigem `pronto`/`erro`). Mensagem: *"Atualização interrompida: o processamento parou sem
   confirmar o resultado. O Mercado Livre pode ter recebido parte ou toda a alteração. Confira o anúncio antes de clicar
   em Reenviar."* Reavalia o status do lote (`talvezFinalizarLote`) e avisa a org (categoria Integração), um aviso por
   org e rodada. Falha ao marcar uma família não impede finalizar e avisar as outras; a rodada lança no fim e a QStash
   repete. Lê todas as candidatas (paginado, sem corte que deixe uma org bloqueada ocupar a rodada) e
   quebra os `.in()` das exclusões em blocos de 100 ids (limite de URL do PostgREST).

## Consequências

- Família presa vira visível e reenviável em até ~40 min, sem ação manual no banco.
- Nada é escrito no ML pela varredura. O "Reenviar" continua sob controle do operador.
- **Limite conhecido:** família de CREATE presa cujo anúncio chegou a ser criado no ML sem `ml_item_id` gravado pode
  duplicar no Reenviar; a mensagem pede conferir o anúncio antes. Mesmo risco que já existia no destravamento manual.
- Custo: 1 consulta indexada a cada 10 min; chamadas à QStash só quando há candidata (uma por dono).
- Fora de escopo: as gravações de status sem checagem nos workers continuam como estão; a varredura cobre qualquer causa
  (banco fora, CPU exceeded, fila esgotada).

## Emenda 1 — 2026-12-17 (ADR-0227)

- **Lote parado.** A varredura também reavalia lotes em `publicando` sem mudança há mais de 10 min (`talvezFinalizarLote`,
  leitura paginada). Cobre o worker que gravou o status da última família mas respondeu antes de finalizar o lote, por
  ter passado do orçamento de tempo (ADR-0227). Roda mesmo se a parte das famílias falhar.
- O "fora de escopo" acima mudou: os workers de UPDATE agora conferem e repetem a gravação de status (ADR-0227). A
  varredura continua como rede de segurança.
