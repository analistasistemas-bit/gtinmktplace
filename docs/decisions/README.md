# ADRs — Architecture Decision Records

Esta pasta contém o registro de decisões arquiteturais do PubliAI. Cada ADR documenta **uma decisão**, o **contexto** em que foi tomada, **alternativas consideradas**, e **consequências** (positivas e negativas).

## Por que ADRs?

Decisões técnicas têm meia-vida curta na memória das pessoas. Em 6 meses, ninguém vai lembrar por que escolhemos QStash em vez de uma fila no Postgres — mas o ADR vai. Isso evita re-debate eterno e ajuda novos colaboradores (ou seu eu do futuro) a entender o "porquê".

## Formato

Cada ADR segue este formato compacto:

```markdown
# ADR-XXXX: Título curto e direto

**Status:** Aceito | Em proposta | Substituído por ADR-YYYY | Obsoleto
**Data:** YYYY-MM-DD
**Decisores:** quem decidiu

## Contexto
Qual problema/situação? Quais forças estão em jogo?

## Decisão
O que decidimos fazer? Em uma ou duas frases diretas.

## Alternativas consideradas
- Opção A: pros / cons / por que não escolhemos
- Opção B: pros / cons / por que não escolhemos

## Consequências
- Boas: ...
- Ruins / tradeoffs aceitos: ...
- Como reverter, se for o caso
```

## Quando criar um novo ADR?

- Quando você for tomar uma decisão **não-óbvia** que afeta arquitetura, stack, ou processo
- Quando você for **substituir** uma decisão anterior (criar novo ADR e marcar o antigo como "Substituído por")
- Quando alguém da equipe perguntar "por que fizemos isso?" e você não tiver onde apontar

## Numeração

ADRs são numerados sequencialmente (0001, 0002, ...) e **nunca são renumerados**. Mesmo que um ADR seja obsoletado, ele fica aqui — só muda o status.

> **Exceção única (2026-06-27):** houve uma *colisão* de numeração — dois ADRs com `0035` e dois com `0037` (erro de criação, não um ADR settled a renomear). Para restaurar a invariante "1 número → 1 ADR", os de menor impacto de referência foram renumerados: `0035-cor-no-titulo-mono-cor` → **0044** e `0037-vendas-catalogo-match-ean` → **0045**. Isso resolve a ambiguidade e **não** é precedente para renumerar ADRs válidos.

## Lista atual

Veja o [README principal](../README.md#onde-encontrar-o-quê) para a tabela completa dos ADRs vigentes.
- [ADR-0187](0187-ncm-validado-na-tabela-oficial.md) — NCM validado na tabela oficial (Siscomex).
- [ADR-0190](0190-notificacao-gerencial-de-venda-e-comandos-telegram.md) — Notificação gerencial de venda, resumo diário e comandos no Telegram (proposto).
- [ADR-0191](0191-produto-unico-pai-vazio.md) — Produto único na planilha: `PAI` vazio sem filhos vira anúncio de 1 SKU (emenda ADR-0013).
- [ADR-0192](0192-posvenda-ml-acoes.md) — Pós-venda do ML: ações de escrita (revisão, reclamação, mensagem), trava anti-duplicação e leitura sincronizada (proposto).
- [ADR-0194](0194-sugestoes-de-promocao.md) — Sugestões de promoção: duas faixas por vendas e visitas, por produto, ordem por Oportunidade, dispensa por 30 dias (aceito).
- [ADR-0195](0195-confirmacao-no-canal-e-divisao-por-estoque.md) — `publicado` exige escrita real, confirmação no canal e divisão de anúncio por estoque com aprovação do operador.
- [ADR-0196](0196-alterar-preco-em-publicados-com-oferta-e-atacado.md) — Alterar preço em Publicados: base muda sem sair da promoção se ficar acima da oferta; oferta e atacado na mesma tela (proposto).
- [ADR-0197](0197-tabela-oficial-cest.md) — Tabela oficial de CEST: quando o XML não traz CEST, a entrada por nota preenche o candidato único por NCM completo e mostra os demais para escolha; a declaração segue obrigatória sem candidato.
- [ADR-0198](0198-identidade-do-produto-no-titulo.md) — Identidade do produto no título: nome comercial em `modelo`, conector não é cor, produto simples sem cor, conferência na Revisão.
- [ADR-0199](0199-tirar-familia-da-revisao.md) — Tirar uma família da Revisão: edge `excluir-familia`, só não publicada em `pronto`/`erro`, recusa se for a única linha de um anúncio vivo no ML.
- [ADR-0193](0193-relatorio-mensal-do-cliente-e-fechamento-automatico.md) — Relatório mensal do cliente (PDF de prestação de contas), fechamento automático no dia 01 e Central premium (aceito).
- [ADR-0200](0200-kit-com-variacao.md) — Kit com variação: página única no ML, estoque separado e escrita de quantidade só com anúncio pausado (aceito, em implementação).
- [ADR-0202](0202-atributos-visuais-pela-foto.md) — Atributos visuais de roupa (Tipo de manga, caimento, gola, capuz) preenchidos pela foto, só closed-set, marcados "confira" na Revisão.
- [ADR-0203](0203-galeria-imagem-inteira-do-gerador.md) — Galeria da cor: imagem inteira do gerador, planejada por IA (plano com paleta e 7 imagens), conferência de texto por visão e aviso de imagens prontas; substitui roteiro editável, fatos em tela, texto em canvas e lupa do ADR-0201.
- [ADR-0204](0204-kit-vinculado-galeria-da-base.md) — Kit vinculado leva as fotos 2 a 7 do anúncio da base: reuso de `picture_id` lidos do ML, só `publish-familia-ml`, rebaixamento para só a capa se o ML recusar foto (aceito).
- [ADR-0205](0205-kit-vinculado-capa-ia-n-unidades.md) — Kit vinculado: capa por IA com N unidades (2..6), edge `gerar-capa-kit-unidades`, verificação por visão fail-closed, aprovação humana, teto de 6 tentativas/24 h por (org, base, n) via RPC atômica (proposto, qualidade nunca medida).
- [ADR-0206](0206-kit-virtual-capa-ia-texto-recebe.md) — Kit Virtual: capa por IA da composição (edge `gerar-capa-kit-virtual`, linha de composição em `kit_variacao_imagens`, teto de 6 tentativas/24 h por (org, composição) via RPC atômica), título por IA com fallback no template e "você recebe vendendo avulso" por componente; emenda o ADR-0154 (Decisões 4 e 5) (proposto, qualidade nunca medida).
- [ADR-0207](0207-reposicao-de-estoque-e-pedido-de-compra.md) — Reposição de estoque e pedido de compra para orgs sem ERP: sugestão por SKU (velocidade, curva da família, projeção), pedido de compra com aprovação do admin e recebimento atômico com a entrada (aceito, no ar 17/11).
- [ADR-0210](0210-acesso-de-agentes-mcp.md) — Acesso de agentes: servidor MCP remoto somente leitura, conexão por chave por organização, margem e ROAS mínimo por anúncio (`publiai_*`), em três fatias (aceito, a implementar; fatia 1 pronta na branch).
- [ADR-0211](0211-obrigacao-de-cancelamento-com-fila-propria.md) — Obrigação de cancelamento com fila própria em `ml_vendas`, armada por trigger e drenada pelo `reconciliar-faturamento` com ledger + ML ao vivo; reversão = desligar `DRENAR_CANCELAMENTOS` (aceito, a implementar; código na branch).
- [ADR-0212](0212-preco-minimo-de-venda-por-organizacao.md) — Preço mínimo de venda como significado da coluna PRECO, por organização (`configuracoes.piso_planilha`): promoções, reajuste e resumo gerencial comparam o preço pago com PRECO; revisão e publicação seguem no líquido (ADR-0020)
- [ADR-0213](0213-titulo-de-cosmetico-pelo-nome-da-planilha.md) — Título de cosmético (raiz Beleza `MLB1246` sem atributo de cor) ancorado no nome da planilha com normalização determinística; fora do recorte, ADR-0099 sem mudança
- [ADR-0214](0214-pedido-de-preco-por-agente.md) — Pedido de preço preparado por agente (um MLB, fora de promoção), aprovado só por administrador no app pelo motor do Reajustar; permissão `pedir_preco` (aceito, 2026-12-05)
- [ADR-0215](0215-correcao-do-operador-na-imagem-ia.md) — Correção do operador: texto livre ao gerar de novo uma imagem por IA (galeria da cor e kits), só ajusta dentro das regras fixas; verificação e cobrança sem mudança (aceito 2026-12-05; fatia 1, kits, no ar)
- [ADR-0216](0216-modelo-como-termos-de-busca.md) — Modelo (MODEL) do anúncio vira termos de busca (buscas da categoria no ML + IA), editável na Revisão, cascata sem bloqueio; publicados só por anúncio após teste (aceito 2026-12-05)
- [ADR-0217](0217-envios-prazo-de-despacho-e-reputacao.md) — Envios: horário de despacho todo dia às 07:00, aviso 1 h antes do limite, atraso pelo sinal do ML (/sla) separado entre pode afetar e não afeta a reputação (adendo 23/12), aba Envios com badge por usuário e cartão de reputação (aceito 2026-12-05)
- [ADR-0219](0219-padrao-filtros-colunas-views-todas-telas.md) — Filtros facetados, Exibição de colunas e views salvas em todas as telas com lista filtrável; tabela genérica `telas_views` (aceito 2026-12-06)
- [ADR-0218](0218-views-salvas-e-filtros-facetados-publicados.md) — Publicados: filtros facetados multi-valor (OU dentro, E entre, é/não é), exibição de colunas (ocultar/arrastar) e views salvas por usuário + org (proposto 2026-12-05)
- [ADR-0220](0220-tamanho-unico-e-grades-de-meia.md) — Tamanho único (equivale a P/M/G, medida do M, só adulto) e 3 grades de meia de lista fechada (adulto, infantil por idade, infantil por numeração) no tipo Roupa; só cadastros novos (no ar 2026-12-06; aceite real pendente)
- [ADR-0222](0222-permissao-criar-kits-sem-admin.md) — Permissão granular `criar_kits` em `profiles.permissoes`: usuário sem ser admin cria kit (vinculado, virtual, com variação); gerenciar, encerrar, refazer, Montar mais e Vender só em kit seguem só admin (no ar 2026-12-14; aceite real pendente)
- [ADR-0223](0223-protecao-do-estoque-full.md) — Proteção do estoque Mercado Envios Full: app não escreve quantidade (nem status automático) em item Full, venda Full não baixa, logística desconhecida vira obrigação durável, kit com peça Full para inteiro (aceito, no ar 2026-12-15)
- [ADR-0224](0224-espelho-estoque-casa-cd-full.md) — Espelho do estoque casa × CD do Full: casa baixa quando o total do CD sobe, saldo do CD copiado do ML com foto diária, retirada volta à casa na entrega, reposição separa total × vendável (aceito como desenho 2026-12-16; gatilho revisto com dados reais 2026-12-19; código após o 1º envio ao CD)
- [ADR-0226](0226-varredura-de-familias-presas-em-publicando.md) — Varredura de famílias presas em `publicando`: rotina a cada 10 min marca `erro` (sem tocar o ML) quando as filas da org estão paradas há 15 min, para o operador conferir e Reenviar (aceito, no ar 2026-12-16)
- [ADR-0228](0228-catalogo-ficha-precisa-provar-gtin-e-cor.md) — Opt-in de catálogo só em ficha que traz o nosso GTIN e não diverge na cor; vínculo existente (`ALREADY_OPTED_IN`, catálogo automático) conferido pelo User Product e marcado `ficha_divergente` (aceito e no ar 2026-12-18, incidente da cor vendida sem estoque)
- [ADR-0229](0229-catalogo-copia-nova-conferida-pela-notificacao-items.md) — Cópia de catálogo nova criada pelo ML conferida pela notificação `items` (worker `conferir-item-catalogo`, limite por minuto próprio), sem varredura periódica (aceito 2026-12-19)
- [ADR-0230](0230-saldo-a-sacar-sem-corte-por-periodo.md) — "Liberado a sacar" e "A liberar" somam toda venda pendente, sem corte pela data da venda; detalhe com `?escopo=pendentes` (aceito 2026-12-22)
- [ADR-0231](0231-frete-da-devolucao-lido-na-fatura.md) — frete de venda devolvida (parcial e total) vem da fatura do ML: ida cancelada zera, tarifa de devolução vira custo; fila única de hora em hora (aceito 2026-12-28)
- [ADR-0232](0232-analise-de-devolucoes.md) — Aba Devoluções no Faturamento: análise por pedido em três grupos, na data do estorno, separada da fila do Pós-venda; custo real da devolução pela fatura do ML na fase 2 (aceito 2026-12-28)
- [ADR-0233](0233-analise-de-envio-ao-full.md) — Aba "Envio ao Full" na Reposição: quanto enviar por SKU pelo giro (30/60/90 ou até 120 dias), mínimo de 15 por produto, limitado à casa; não escreve no ML
- [ADR-0235](0235-plano-de-envio-ao-full.md) — Plano de envio ao Full: trava contra mandar a mesma peça duas vezes, separação, conferência e relatório; não baixa a casa nem despacha
- [ADR-0236](0236-peca-reservada-fora-da-venda.md) — Peça reservada para o Full sai da quantidade anunciada em todos os caminhos; despachar exige confirmação ao vivo no ML
- [ADR-0234](0234-aviso-de-estoque-divergente.md) — Aviso de estoque diferente do ML: compara por SKU a cada 6 h, avisa após 2 rodadas e o admin corrige pelo Ajustar; "Reenviar" fica para a entrega 2 (aceito, sem código)
