# ADR-0229 — Cópia de catálogo nova conferida pela notificação `items` do ML

**Status:** Aceito (revisões Codex r1–r3 e Fable 5.2 r4–r5, 2026-12-19)
**Data:** 2026-12-19
**Relacionados:** ADR-0228 (ficha precisa provar GTIN e cor), ADR-0037 (webhooks do ML), ADR-0021 (catálogo)

## Contexto

O ADR-0228 confere a ficha de catálogo sempre que o app roda o `vincular-catalogo` de uma família: depois de
publicar, de atualizar e nas novas tentativas. Uma cópia de catálogo (`catalog_listing:true`) que o próprio
Mercado Livre cria num anúncio em que o app não mexe passa sem conferência até a próxima atualização. Pode
levar semanas, e nesse tempo a cópia vende o estoque da variação com a ficha de outra cor (incidente de
17/12/2026).

O dono recusou varredura periódica ("que isso nunca aconteça sem varredura diária"). O ML avisa por
notificação quando um anúncio do vendedor é criado ou alterado (tópico `items`), e a cópia é um anúncio novo do
próprio vendedor.

## Decisão

1. **Assinar o tópico `items`** no DevCenter do app (ação manual do dono; vale para todas as orgs).
2. **`ml-webhook` ganha a rota `items`** → worker `conferir-item-catalogo`, com o `org_id` já resolvido.
   - O parser aceita `/items/MLB…` (o id do anúncio tem prefixo; os outros tópicos são numéricos).
   - **Contador por minuto próprio** (`throttle:ml-webhook-items:…`, 300/min): os avisos gerados pelos nossos
     envios de estoque e preço nunca consomem o limite de pedidos, perguntas e devoluções. Sem Redis, `items`
     é descartado (nunca abre a fila sem teto). Aviso descartado não grava linha de dedup, e a cópia volta no
     próximo aviso (ela muda a cada venda ou envio de estoque).
   - **Dedup por MLB + conta + org** (`/items/MLB…@conta@org`): aviso forjado com outra conta não ocupa a
     chave do legítimo, e a conta reconectada em outra org não herda a linha antiga. A linha fica "viva"
     até o worker marcar `processado_em` num desfecho definitivo; duplicado de linha com mais de 10 min e
     não processada reenfileira e renova `recebido_em` (reserva: os avisos seguintes esperam outra janela). Falha na fila ou retries
     esgotados nunca silenciam a cópia. Falha ao publicar na fila apaga a linha e responde 500 (o reenvio
     do ML ou o próximo aviso passam de novo).
   - Entrega na fila com `flowControl` próprio (paralelismo 2): a rajada de `items` nunca ocupa a
     capacidade de pedidos, perguntas e devoluções.
   - Sem consulta a tabelas de anúncio no webhook (o índice de `familias.ml_item_id` começa por `user_id`;
     uma consulta por aviso de estoque pesaria no disco).
3. **Worker `conferir-item-catalogo` confere SÓ a cópia avisada** (revisão Codex r1: enfileirar o
   `vincular-catalogo` da família podia fazer opt-in de outra cor a partir de um aviso):
   - lê a cópia; só segue se for de catálogo e do próprio vendedor. Cópia encerrada → nada a fazer. Sem
     ficha ou relação: se o próprio item avisado é anúncio nosso (UP que nasce de catálogo), quem confere é
     o `vincular-catalogo`; senão tenta nas retries da fila e depois encerra sem alerta. Várias relações →
     encerra. 404/403 e "sem variação local" também ganham as retries da fila antes de encerrar;
   - acha a linha dona pela relação, dentro da org: UP pelo item filho (`anuncios_externos_itens`) e a
     variação dele; Legacy (inclusive partição) pela `variacoes.ml_variation_id` (item plano: o sentinela).
     Reingest herda `ml_variation_id` em famílias novas: vale a da família de `publicado_em` mais recente
     (regra da galeria). Ambíguo ou ausente → encerra sem escrever;
   - `conferirFicha` (ADR-0228) contra os atributos do anúncio principal + cor/GTIN da variação;
   - divergente → alerta com chave (ADR-0173, exatamente uma vez por cópia+ficha: uma 2ª cópia errada da
     mesma cor ganha o próprio alerta) e grava `ficha_divergente`;
   - **nunca faz opt-in nem escreve no ML**. Falha de leitura (conexão estrita, token, item, ficha,
     atributos; resposta 200 sem a lista de atributos também conta como falha) → 502 e o QStash tenta de
     novo. Na última tentativa da fila, cópia confirmada se reagenda (até 4 rodadas de 30 min, com a reserva
     do webhook estendida pela espera); esgotou, alerta "confira à mão" (chave por cópia). Falha antes de
     ler a cópia (token, ML fora) não reagenda nem alerta por anúncio: um alerta por org por dia, e o aviso
     fica pendente para o próximo aviso do mesmo MLB.

## Consequências

- Uma chamada à edge e um upsert por aviso de anúncio (inclusive os dos nossos envios de estoque); trabalho
  na fila e leitura no ML só no primeiro aviso de cada MLB.
- Quando a assinatura começar, cada MLB existente passa uma vez pelo worker (rajada única, só leitura).
- A cópia que o app cria no opt-in também gera aviso: roda uma conferência a mais, idempotente, sem alerta
  repetido (chave do alerta + dedupe do ADR-0228).
- Pré-existente e fora do escopo: `resolverIdentidade` no receptor trata erro de leitura como "vendedor
  desconhecido" (vale para todos os tópicos).
- A mesma cópia pode gerar um alerta deste worker e outro do `vincular-catalogo` (dedupes diferentes):
  no máximo um aviso repetido, aceito.
- Cada aviso de `items` admitido conta na cota diária de mensagens do QStash.
- A conferir nos logs do QStash após assinar: se mensagem aguardando retry ocupa vaga do `flowControl`
  (paralelismo 2); se ocupar, subir o paralelismo.
- Riscos aceitos (revisão Fable r4): o contador por minuto conta antes do dedup, então num envio em massa
  de estoque o aviso de criação de uma cópia pode ser o descartado; cópia conferida "ok" não é reconferida
  se o ML religar a outra ficha depois (até o app mexer na família); aviso forjado com `user_id` público
  custa até 300 leituras por minuto com o token da vítima (mesma classe dos outros tópicos).
- `ml_webhook_eventos` passa a guardar uma linha por MLB (a tabela não tem limpeza; volume da ordem do número
  de anúncios).
- Risco aceito: o ML não documenta com detalhe se avisa a criação da cópia de catálogo; confirmar pelos logs
  no primeiro caso real. Aviso descartado pelo limite por minuto só volta no próximo aviso da mesma cópia; cópia que nunca mais
  muda fica sem conferência até o app mexer na família (ADR-0228).
