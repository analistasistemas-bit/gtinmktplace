# ADR-0229 — Cópia de catálogo nova conferida pela notificação `items` do ML

**Status:** Proposto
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
   - O parser aceita `/items/MLB…` (o id do anúncio tem prefixo, os outros tópicos são numéricos).
   - **Limite por minuto separado** (`throttle:ml-webhook-items:…`): os avisos gerados pelos nossos próprios
     envios de estoque e preço nunca consomem o limite que protege pedidos, perguntas e devoluções.
   - A deduplicação existente (`ml_webhook_eventos`, único por tópico+recurso; duplicado de `items` é
     ignorado) faz cada MLB passar **uma vez só**. A cópia nova é um recurso novo, então o primeiro aviso dela
     sempre passa. Sem consulta a tabelas de anúncio no webhook: o índice de `familias.ml_item_id` começa por
     `user_id`, e uma consulta por aviso de estoque pesaria no disco.
3. **Worker `conferir-item-catalogo`** (só leitura no ML):
   - lê o item; se não for cópia de catálogo, encerra;
   - para cada `item_relations[].id`, acha a família pelo anúncio principal (UP:
     `anuncios_externos_itens.item_externo_id`; Legacy: `familias.ml_item_id` da org);
   - enfileira o `vincular-catalogo` dessa família com atraso curto. A conferência e o alerta são os do
     ADR-0228; nada é decidido aqui.
   - Falha de leitura ou de token → 502 (o QStash tenta de novo). Item de outro vendedor ou sem família → 200
     e encerra.

## Consequências

- Uma chamada à edge e um upsert por aviso de anúncio (inclusive os dos nossos envios de estoque); trabalho
  na fila e leitura no ML só no primeiro aviso de cada MLB.
- Quando a assinatura começar, cada MLB existente passa uma vez pelo worker (rajada única, só leitura).
- A cópia que o app cria no opt-in também gera aviso: roda uma conferência a mais, idempotente, sem alerta
  repetido (dedupe do ADR-0228).
- `ml_webhook_eventos` passa a guardar uma linha por MLB (a tabela não tem limpeza; volume da ordem do número
  de anúncios).
- Risco aceito: o ML não documenta com detalhe se avisa a criação da cópia de catálogo; confirmar pelos logs
  no primeiro caso real. Aviso descartado pelo limite por minuto (rajada > limite) não é recuperado.
