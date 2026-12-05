# Plano — Envios: prazo de despacho, punição e reputação (ADR-0217)

Classificação: **CRÍTICA** (migration + notificação a todas as orgs). Revisão independente antes do merge.

## Premissas provadas (05/12, Hairfly, só leitura)

- `/shipments/{id}/sla`: despachado → `on_time|delayed` + `expected_date`; ainda com vendedor → `on_time` + prazo
  (provisório 23:59:59 quando `pending/buffered`, por isso relido a cada varredura); cancelado → **404**.
- `/shipments/{id}/delays` → `sla_delayed.date` (quando o ML marcou). `/history` → `dropped_off`/`picked_up` (hora real).
- `/users/{id}/shipping/schedule/{tipo}` e `/users/{id}/shipping_preferences`; `/users/{id}` → `seller_reputation`.
- Volume: ~5.200 envios/60 dias somando orgs → carga inicial em lotes (100 envios por org por varredura).

## Dados (migration `envios_despacho`)

- `envios_despacho` (1 linha por envio): `org_id, shipping_id` (único), `logistica, prazo, sla_status, entregue_em,
  punido_em, detectada_em, historico, cancelado, final, verificado_em`. RLS select por `current_org_id()`; escrita
  service role.
- `envios_conta` (1 por org): `agenda, agenda_semana, agenda_tipo, reputacao, reputacao_nivel, ativado_em,
  sincronizado_em, erro`. RLS select por org.
- `envios_visto` (1 por usuário): `user_id, org_id, visto_em`. RPC `envios_marcar_visto()` devolve o `visto_em`
  anterior (para destacar as novas) e grava `now()`.
- RPC `envios_listar(p_desde)` (security invoker, 1 linha por venda) e `envios_badge()` (punidas não históricas
  detectadas depois do `visto_em` do usuário, contadas por venda).
- RPC `envios_candidatos(p_org, p_limite)` (service role): envios de `ml_vendas` (60 d, `xd_drop_off|drop_off`) sem
  linha ou não finais; não finais antes da carga histórica.
- Categoria `envios` nas duas constraints + backfill em todo profile ativo.

## Lógica pura (`_shared/envios/` + espelho `src/lib/envios.ts`, TDD)

- `situacaoDespacho(envio, agora)` → `sem_prazo | no_prazo | vence_hoje | atrasado_nao_despachado |
  entregue_no_prazo | fora_do_horario | fora_do_dia | cancelado` (dia em BRT).
- `final(envio, agora)`: cancelado; ou entregue e (`delayed` com `punido_em`, ou 6 h após entrega e prazo).
- `historico`: `punido_em < ativado_em` da conta.
- `diffAgenda(semana, atual, hojeBRT)` → dias (de hoje em diante) com corte/limite/tipo diferentes.
- Mensagens: agenda da semana, horário mudou, aviso preventivo, punições agrupadas, cor mudou (`blocos`).

## Edge `envios-despacho` (fan-out ADR-0173)

- Sem `orgId` → publica 1 job por org com ML conectado (`batchJSON`, dedupe por janela).
- `{orgId, tipo:'agenda'}` (07:00 BRT): tipo ativo → agenda; segunda ou primeira vez → mensagem da semana (chave
  `envios_agenda:{segunda}`); demais dias → `diffAgenda` → alerta (chave por dia + hash). Lê reputação também.
- `{orgId, tipo:'varredura'}` (hora em hora 08–22 BRT): reputação (alerta de cor) → candidatos (`/sla`,
  `/history` se despachado sem hora, `/delays` se `delayed`), concorrência 4 → upsert → punições novas não
  notificadas → 1 mensagem agrupada (chave = ids ordenados) → aviso preventivo para prazos de hoje entre 0 e 60 min
  (chave `envios_preventivo:{dia}:{HH:MM}`).
- Notificação sempre por `notificarCategoria(..., { chave })`: sino 1× por usuário, Telegram 1× por chat.
- Schedules QStash: `0 10 * * *` (agenda) e `0 11-23,0,1 * * *` (varredura). `verify_jwt=false`.

## UI (system work: herda tokens e idioma do Faturamento)

- Aba `envios` em `Faturamento.tsx` (ícone `Truck`), badge pulsante `animate-ping` com punidas não vistas;
  `BadgeFaturamento` do menu soma as punidas (mesmo idioma de Pós-venda + Perguntas).
- Topo: cartão de reputação (5 barras na ordem do ML, a cor atual acesa, métricas com `tabular-nums`) + faixa
  "Hoje: levar à agência até HH:MM (vendas até HH:MM saem hoje)" e a semana numa linha.
- Filtros: duas caixas de `Contador` (idioma de `lista-reclamacoes`): **Ainda com vocês** (No prazo, Vence hoje
  [padrão], Atrasado não despachado) e **Entregues na agência** (No prazo, Fora do horário, Fora do dia), mais
  contador "Punidas em 60 dias".
- Lista por venda: thumb + título (`useProdutosPedidos`), venda (link ML), prazo, entregue, `StatusPill` da
  situação, selo "Punida". Punidas novas destacadas no topo.
- Estados: carregando (`CarregandoMarca`), sem conexão/Full, sincronizando (envios sem prazo ainda), erro com
  "Tentar de novo", filtro vazio.

## Ordem e validação

1. Migration → `npm run db:check`. 2. Lógica pura com testes (RED→GREEN). 3. Edge + testes de orquestração.
4. UI + testes de componente. 5. `pnpm preflight`, revisão independente (Codex Sol high, diff completo).
6. Merge só sob "atualizar" do Diego: `db push`, deploy da edge, schedules, conferir 1ª varredura na Hairfly.
