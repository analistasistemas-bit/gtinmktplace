# ADR-0227 — Tela do lote sem realtime por família

**Status:** Aceito (17/12, main `e4c3de34e`; migration `20261217163450`; 104 edges)
**Data:** 2026-12-17
**Decisor:** Diego
**Relacionado:** [ADR-0226](0226-varredura-de-familias-presas-em-publicando.md) (famílias presas), [ADR-0034](0034-serializacao-publicacao-ml.md)
(fila serial por conta ML), [ADR-0094](0094-estoque-unico-cadastro-manual.md) (push absoluto).

## Contexto

Em 16/12/2026 e 17/12/2026, o "Atualizar estoque" de um lote com cerca de 170 famílias e 3.300 variações saturou o banco.
Cada mudança de status de família gerava um evento realtime de `familias`. A tela do lote respondia a cada evento
recarregando a consulta completa (`familias` com `variacoes`, cerca de 5 s nesse lote), o resumo e o lote.

O agrupamento de 1 s em `useLoteRealtime` (main `732ec0ce2`) não bastou:

- **Aba desatualizada.** O PWA só troca de versão quando o operador aceita "Atualizar agora". Em 17/12, uma aba com a versão
  anterior ao agrupamento disparou 240 consultas em 0,4 s.
- **Versão nova.** Ainda recarregava a consulta completa em sequência enquanto a fila andava.

As consequências:

- **Edge de publicação.** `publicar-familias` passou de 150 s e o operador viu erro com tudo já enfileirado.
- **Worker.** O worker da primeira família leu "família não encontrada" por timeout e segurou a fila serial por 6 min.

## Decisão

1. **Migration.** Uma migration tira `public.familias` da publicação `supabase_realtime`. A tela do lote escuta só `lotes`.
   - O trigger `familias_update_lote_counters` já faz UPDATE em `lotes` a cada mudança de status de família, então a tela
     segue recebendo um evento por mudança.
   - Isso também protege contra abas com versão antiga: elas assinam `familias` e `lotes` no mesmo canal, e com
     `familias` fora da publicação o canal inteiro deixa de receber eventos, inclusive os de `lotes` (o Realtime
     inscreve o canal como uma unidade). A aba antiga fica sem rajada e cai no polling que já tinha. Validar com uma
     aba antiga depois do `db push`.
2. **Evento realtime.** Recarrega só o lote e a consulta leve de status (`familias?select=status`). A consulta completa e
   o resumo são marcados como velhos, sem recarga. Recarregam uma vez quando o lote sai de trânsito, ao abrir a tela e
   nas edições do operador.
3. **Polling.** Nenhum polling na consulta completa nem no resumo. O polling usa a consulta leve. A pesada recarrega
   quando a contagem por status muda, no máximo a cada 15 a 20 s. As consultas pesadas não repetem em erro (`retry: false`).
4. **Worker de UPDATE** (`update-familia-ml` e caminho UP):
   - vale para `update-familia-ml`, a saga User Products e `publicar-split-ml`;
   - erro de leitura antes do PUT vira nova tentativa da fila, nunca "não encontrada";
   - banco com timeout de 15 s e ML com 20 s; o token do ML é lido uma vez por mensagem, antes do primeiro PUT;
   - prazo interno de 75 s checado antes de cada PUT (cada partição, cada item User Product): se nada foi escrito, nova
     tentativa; se já escreveu, `erro` "confira";
   - criar, ativar e pausar no ML contam como escrita; 429 respondido não conta (o ML recusou);
   - passado o orçamento, o worker responde na hora, sem notificação nem finalização do lote;
   - depois do PUT, a gravação de `publicado` é checada e repetida só no banco, nunca com novo PUT. Se ainda falhar, a
     varredura do ADR-0226 marca erro;
   - qualquer desfecho depois que o PUT saiu, inclusive ambíguo (timeout, rede, 5xx, releitura falhou, irmã ilegível
     no User Product), vira `publicado` ou `erro` com "confira no ML e reenvie", nunca nova tentativa da fila;
   - chamadas ao ML com timeout e prazo checado antes de cada PUT do laço de User Products.
5. **Leitura de variações em `publicar-familias`.** Passa a ser paginada; antes cortava em 1000 linhas.

## Consequências

- **Carga por ação em massa.** Fica proporcional às famílias (1 consulta leve por evento, agrupada), não às famílias ×
  consulta completa.
- **Edição sem mudança de status.** Uma edição de outro operador que não mude o status (ex.: título) e a exclusão de
  família não aparecem ao vivo na tela do lote; aparecem ao reabrir a tela (não há recarga por foco).
- **Durante a IA,** a lista da Revisão aparece com até 20 s de atraso em vez de por evento.
- **PUT no máximo uma vez por mensagem da fila** no UPDATE de família, pelas regras do item 4. O custo é que um desfecho
  ambíguo vira `erro` para o operador conferir, em vez de a fila tentar sozinha.
- **Exceção: `sincronizar-estoque`.** É push convergente: relê o saldo do banco a cada tentativa, então repetir manda o
  valor mais atual. Ali o desfecho ambíguo volta para a fila; sem isso, um saldo zerado poderia não chegar ao ML.
- Reverter = `alter publication supabase_realtime add table public.familias` e voltar o hook.
