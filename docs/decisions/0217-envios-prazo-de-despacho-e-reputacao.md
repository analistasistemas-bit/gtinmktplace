# ADR-0217 — Envios: prazo de despacho, punição e reputação

**Status:** Proposto (2026-12-05). Design decidido pelo Diego em sessão de grilling (11 decisões abaixo); revisado pelo Codex gpt-6.2-sol high em 05/12 (ajustes aplicados, ver "Revisão Codex"); implementação pendente.
**Decisores:** Diego
**Relacionadas:** [ADR-0068](0068-notificacoes-telegram-por-destinatario-e-categoria.md) (categorias Telegram por destinatário), [ADR-0190](0190-notificacao-gerencial-de-venda-e-comandos-telegram.md) (notificação gerencial, varreduras QStash), [ADR-0037](0037-modulo-faturamento-webhooks-ml.md) (módulo Faturamento, `ml_vendas`), [ADR-0006](0006-qstash-em-vez-de-postgres-queue.md) (agendamento).
**Classificação:** CRÍTICA (migrations + notificação a todas as orgs). Revisão independente antes do merge.

## Contexto

Em 06/10–05/12/2026 a Hairfly Cosmeticos teve **38 vendas punidas por envio atrasado** (10,07% das vendas, cor da
reputação caiu para amarelo) sem que ninguém percebesse. Todas Agências ML, prazo 15:00, entrega na agência
~16:00: perderam o limite por ~1 h. O ML muda o horário de despacho por semana, sem aviso, e o PubliAI não
guardava prazo de despacho nem acompanhava a reputação.

Provado na API em 05/12 (conta da Hairfly, só leitura):
- `GET /users/{id}/shipping/schedule/{tipo}` → por dia da semana: `cutoff` (corte) e `from` (limite de entrega na
  agência; bate com "Envio previsto" do painel). Tipo errado → 404. Tipo ativo em `GET /users/{id}/shipping_preferences`.
- `GET /shipments/{id}/sla` → `status: "delayed"` + `expected_date` (prazo do envio). Sinal oficial da punição.
- `GET /shipments/{id}/delays` → `sla_delayed` com a data em que o ML marcou (~1 h após o prazo).
- `GET /shipments/{id}/history` → `dropped_off` com a hora real de entrega (fuso -04:00).
- `GET /users/{id}` → `seller_reputation.level_id` e `metrics.delayed_handling_time|claims|cancellations` (60 dias);
  `delayed_handling_time.value` = 38, igual ao painel.

## Decisão

1. **Agenda semanal:** toda segunda 07:00 (BRT), mensagem com o horário de **todo dia com `work = true`** (inclusive
   sábado, se houver) — corte e limite — e a cor da reputação. Checagem diária 07:00: se a agenda de algum dia mudou desde a mensagem da semana → alerta "horário mudou".
2. **Aviso preventivo:** 1 h antes do limite do dia, se houver venda com prazo hoje ainda não entregue na agência →
   aviso com a contagem. Sem pendente, sem mensagem. O prazo é relido antes de enviar; envio cancelado sai da conta.
3. **Punição = sinal do ML** (`sla.status = delayed`), nunca cálculo próprio. Detectada por varredura de hora em hora
   (08:00–22:00 BRT) nos envios com prazo vencido. **Reconferência até o resultado final**: um envio só sai da
   varredura quando o ML marcar `delayed` ou quando passarem 6 h da entrega na agência (o ML marca ~1 h após o
   limite; ler uma vez só perderia a punição). Envio cancelado: sai do aviso, mas se já estava atrasado fica no histórico.
4. **Telegram da punição:** uma mensagem agrupada por varredura (venda, produto, prazo, hora de entrega), sem
   retroativo — a carga inicial não notifica. **Evento gravado antes do envio** e enviado uma vez por chat
   (grupo compartilhado por vários usuários recebe 1 mensagem, não N); falha do Telegram fica registrada e é retentada.
5. **Categoria "Envios"** nova em `CATEGORIAS_NOTIFICACAO`: não é só-admin, pode ir para grupo, vale também no sino.
   Backfill: assinada por todo profile ativo de todas as orgs (desliga quem quiser).
6. **Aba própria "Envios"** em Faturamento, com 6 filtros pela situação do despacho (ver glossário): ainda com o
   vendedor — no prazo, **vence hoje** (padrão), atrasado não despachado; já entregue — no prazo, fora do horário
   (mesmo dia do limite, depois da hora), fora do dia (dia posterior). Selo "Punida" vem do sinal do ML.
7. **Badge pulsante por usuário** no item Faturamento do menu e na aba Envios: número de punições novas desde a
   última abertura da aba **por aquele usuário**; some ao abrir a aba, e as novas aparecem destacadas no topo.
8. **Histórico:** janela de 60 dias (a da reputação do ML), com carga inicial de 60 dias na ativação; badges começam
   zerados. Contador "Punidas nos últimos 60 dias".
9. **Cartão de reputação** no topo da aba: 5 barras com a cor atual + atrasos, reclamações e cancelamentos (número e
   %) com o **período que a API devolver** (60 ou 365 dias). Mudança de cor → alerta no Telegram (mesma varredura horária). Sem "faltam X% para o verde":
   limites oficiais por cor não confirmados.
10. **Escopo:** todas as orgs com ML conectado, sem módulo. Tipos `xd_drop_off` (Agências) e `drop_off` (Correios).
    **Coleta (`cross_docking`) adiada**: lá `from` é o início da janela de coleta, não o limite — entra depois de
    provada. Full (`fulfillment`) fora — o despacho é do ML.
11. **Contagem por venda**, como o painel e a métrica do ML: carrinho com 2 vendas num pacote atrasado conta 2.

## Fora de escopo

- Status do pedido de exclusão ("Em revisão/Excluída") — não confirmado na API.
- Limites de cor da reputação e projeção de volta ao verde.
- Shopee e outros canais.
- Coleta (`cross_docking`) até provar a semântica da agenda.
- Feriados: não há prova de que `work` ignore feriado; observar, não bloqueia.

## Consequências

- Novo estado por envio (prazo, entrega, situação, punida, data da punição) e por usuário (última visualização da aba).
- Novas edges/varreduras QStash: agenda (diária 07:00), aviso preventivo e varredura horária de punição/reputação.
- Custo de API: 1 leitura de agenda + 1 de reputação por org por dia/varredura, e 1 `/sla` por envio com prazo vencido
  até o resultado final (reconferência horária, no máx. ~6 h após a entrega). Concorrência limitada por org e
  backoff em 429; conta desconectada pausa as varreduras e a tela mostra a última sincronização.
- A régua de cada filtro é o prazo do envio dado pelo ML; mudança de agenda não reclassifica envios já com prazo.

## Revisão Codex (05/12, gpt-6.2-sol high)

Veredito: REPROVAR na forma atual — ler o `/sla` uma única vez perderia a punição (o ML marca ~1 h depois).
Aplicado: reconferência até o resultado final (D3), sábado na agenda (D1), cancelamento (D2/D3), evento gravado
antes do envio e 1 mensagem por chat (D4), período da reputação vindo da API (D9), Coleta adiada (D10).
Não aplicado: renomear "Punida" para "Atraso registrado pelo ML" — `delayed_handling_time.value` (38) bate com o
painel de reputação da Hairfly, a equivalência está provada nessa conta.

### Revisão Codex do código (rodada 1)

REPROVADA com 3 bloqueantes e 2 importantes. Todos foram aplicados na mesma branch.

1. **Cancelado no upsert em lote.** A linha do cancelado agora traz todas as colunas e preserva punição e datas.
2. **Telegram.** O lote de punidas tem membros fixos: `notificacao_chave` é gravada antes do envio. Um retry reusa a chave, e a reserva por chat não duplica. Falha confirmada de um chat (429) depois da reserva é comportamento comum do `notificarCategoria` e fica fora deste ADR.
3. **Tempo da varredura.** Lote de 100 por rodada, concorrência 6 e orçamento de 60 s; grava o que leu. Os candidatos vêm em 2 faixas (urgentes: vendas de 3 dias e envios ainda com o vendedor; demais: carga histórica), com 30 vagas reservadas para as demais. Cursor/posse por org fica para quando uma org passar disso.
4. **Prazo e histórico.** O preventivo usa uma janela de 75 min, para avisar o limite das 15:15 na rodada das 14:00. Sem a data da punição (`/delays` falhou), a venda só é histórica se o prazo venceu mais de 24 h antes da ativação. Nesse caso, `delayed` é relido por até 48 h.
5. **Badge × aba.** A lista é paginada. Badge e lista usam a mesma janela de 60 dias. "Visto" só é gravado depois que a lista carrega, e o cursor é por `(user_id, org_id)`.

### Revisão Codex do código (rodada 2)

REPROVADA com 2 bloqueantes e 3 importantes. Todos aplicados:

1. Falha de um envio (timeout, 5xx) não derruba a rodada. Esse envio só ganha `verificado_em`, em uma gravação separada com colunas uniformes, e é relido na próxima rodada.
2. O lote de punidas é fixado por `update ... where notificacao_chave is null`, atômico por linha. Um job concorrente nunca pega a mesma venda, e cada job envia só as linhas que fixou.
3. Envio com `/sla` falhando vai para o fim da fila, por causa do `verificado_em`. Assim ele não monopoliza as vagas urgentes.
4. Punição sem data só entra no Telegram depois que a releitura confirmar (`punido_em`) ou quando o envio sai da varredura. O palpite do histórico sem data usa 2 h de folga.
5. Abrir a aba relê a lista (`refetchOnMount: 'always'`). O cursor do visto avança só até a última punição que a tela mostrou (`envios_marcar_visto(p_ate)`), nunca até `now()`.

### Revisão Codex do código (rodada 3)

Sem bloqueantes, com 5 importantes. Todos foram aplicados:

1. Falha no `/history` ou no `/delays` não descarta mais o `/sla` lido.
2. A reserva do lote passa a reconferir `delayed`, não histórico e não notificado.
3. Envio que já saiu do vendedor (status shipped/delivered/not_delivered/cancelled) não ocupa a fila urgente.
4. Punição que era palpite de histórico e a releitura mostrou ser nova ganha `detectada_em` de agora e volta ao badge.
5. O cursor do visto nunca retrocede: `greatest`, para o caso de 2 abas.

A 4ª revisão vai para o Fable 5.2, pela regra de revisores.

### Revisão Fable 5.2 (rodada 4)

Sem bloqueantes, com 1 achado importante: na 1ª visita sem punição, o cursor `-infinity` virava `NaN` no front e escondia a 1ª punição real. A correção aplica `nullif(v_antes, '-infinity')` na RPC, além de uma proteção no front, coberta por teste.

## Adendo 2026-12-08 — auditoria contra o painel do ML e carga dos 60 dias

Auditoria venda a venda contra "Envios incorretos" do ML (Avil, 60 dias): a reputação bate (249 / 4,89%), a lista não (PubliAI 150 punidas, ML 249, 71 iguais).

1. **Carga lenta.** A reserva de 30 vagas, com ~70 urgentes por rodada, levaria ~5 dias para cobrir os 60 dias. Lote **100 → 300** e reserva **30 → 200** (`io.ts`). A primeira rodada em produção (envios-despacho v3) recuou a fronteira de 08/11 para 06/11 em 17 s, sem erro.
2. **Venda não lida contava como "Entregue no prazo".** Já enviada, sem `sla_status`, `prazo` e `entregue_em` → agora `sem_prazo` ("aguardando a leitura do prazo") em `situacaoDespacho`.
3. **Aberto: `delayed` ≠ punição na reputação.** 79 vendas `delayed` aparecem no ML como "Não afetada" (57 sem pedido de exclusão, 22 com exclusão aprovada). Contar só o que afeta a reputação exige confirmar se a API expõe esse sinal; decisão própria.
4. **Aberto: coleta.** 63 das 249 punições são `cross_docking` (fora da aba, item "Coleta" acima). Motivo no ML: "O pacote foi entregue em uma Agência Mercado Livre".
5. **Aba:** punidas novas ficam num bloco próprio com título; a lista do filtro mostra só o filtro (antes misturava e parecia que o filtro falhava).

## Adendo 2026-12-23: atraso que pode afetar × atraso que não afeta a reputação

**Substitui o item 3 da Decisão** (punição = `sla.status = delayed`) e fecha o item 3 do adendo de 08/12. Aprovado pelo Diego em 23/12.

**Problema.** Em 22/12 a aba mostrou 18 vendas "punidas" onde o painel do ML mostra 9 envios atrasados, 1 com efeito na
reputação. `delayed` marca todo atraso. `/sla`, `/delays`, `/shipments` e `/orders` não trazem campo que diga se afetou.

**Regra medida** contra o painel do ML, pelo `/history` do envio:

| Situação do envio `delayed` | Resultado no ML |
|---|---|
| Etiqueta impressa até o prazo e entrega no mesmo dia (BRT) | não afetou em 64 de 65 vendas (13 com exclusão aprovada) e em 75 de 75 envios |
| Impressa depois do prazo, mesmo dia | varia: 174 vendas afetaram, 88 não |
| Entregue em outro dia | costuma afetar, com exceções |

**Decisão**
1. `envios_despacho.sem_impacto`: `true` = não afeta (1ª linha da tabela); `false` = pode afetar; `null` = ainda sem classificação
   (`/history` não lido, ou pacote ainda com o vendedor no dia do prazo).
2. A palavra "Punida" sai da tela e do Telegram. Selos: "Atrasada · pode afetar" e "Atrasada · não afeta".
3. Badge e bloco de novidades: `delayed` com `sem_impacto` diferente de `true`. Telegram: só `false`; o `null` espera a releitura e
   é avisado 48 h depois do prazo, para uma falha contínua do `/history` não esconder o atraso.
4. O número oficial continua sendo `delayed_handling_time.value` (cartão de reputação, "Atrasos que afetaram"). A classificação é estimativa.
5. A tela mostra vendas e envios lado a lado: o histórico de envios do ML conta envios.
6. Atrasos já gravados voltam à fila de `envios_candidatos` até serem classificados; não geram aviso novo.

**Deploy.** Migration, edge e front em sequência, depois de a varredura da hora (minuto 0) e suas retentativas terminarem: com a migration e a edge antiga,
um atraso novo ainda seria avisado pela regra anterior. Antes, conferir que não há lote reservado sem envio.

**Revisão Codex (23/12, gpt-6.2-sol high, rodada 1): REPROVADO.** Aplicado: espera de 48 h no lugar de `final`; histórico vazio ou
parcial não classifica errado. Rodada 2: REPROVADO. Aplicado: trigger
`envios_despacho_preserva` ("não afeta" é definitivo, a classificação não volta a `null`, vale a entrega mais antiga); entrega sem evento de
impressão fica indefinida; aviso após 48 h mesmo sem `punido_em`; lote pendente reconferido antes do reenvio.
Rodada 3: REPROVADO por 1 ponto, aplicado: envio que já saiu do vendedor sem entrega no histórico fica indefinido.
Rodada 4 (Fable 5.2): APROVADO, desde que não haja `delayed` não histórico sem `notificado_em` antes do deploy (medido 23/12: zero).
O trigger também desfaz correção manual de `true` para `false`; reclassificar em massa exige desligá-lo.

**Limite conhecido.** Exclusão aprovada pelo ML não chega pela API: um atraso perdoado depois continua como "pode afetar".

## Adendo 2026-12-23 (2): mensagem diária no lugar da semanal

**Substitui o item 1 da Decisão** (mensagem de segunda + alerta "horário mudou"). Aprovado pelo Diego em 23/12.

**Problema.** `GET /users/{id}/shipping/schedule/{tipo}` só acerta hoje e amanhã. Medido nas mensagens de 07, 14 e 21/12 contra o
prazo real dos envios: na leitura de segunda, segunda e terça batem, e de quarta em diante vem um valor provisório. Em 21/12 uma
loja recebeu "Qua · levar até 14:30" e o certo era 15:30; em outra, 14:45 contra 13:45. A correção só saía na véspera.

**Decisão**
1. Todo dia às 07:00 (BRT): horário de hoje e do próximo despacho. O próximo sai "(a confirmar)" quando não é amanhã.
2. Sem despacho hoje nem amanhã, não há mensagem, salvo se o horário de hoje mudou.
3. Se o horário de hoje difere da leitura anterior, a própria mensagem destaca o valor antigo. O alerta separado deixa de existir.
4. A cor da reputação segue só na mensagem de segunda.
5. `envios_conta.agenda_semana` fica sem uso; a coluna permanece para não exigir migration.

**Limite conhecido.** A faixa da semana na aba Envios continua mostrando os dias provisórios sem marcação.
