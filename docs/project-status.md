# PubliAI — Status atual

> Documento vivo. Este e o retrato curto do estado atual do projeto. Historico detalhado fica em `project-history.md`.

**Ultima atualizacao:** 2026-12-30

## Estoque: aviso de diferença com o Mercado Livre (ADR-0234): no ar desde 2026-12-30, aceite real pendente

- **Regra:** o PubliAI compara o saldo com o anúncio às 02:45, 08:45, 14:45 e 20:45 (Brasília). Diferença em duas conferências gera um aviso e o selo "Diferente do ML" em Estoque. Não corrige sozinho: o admin usa Ajustar.
- **Reenvio de segurança:** produto com diferença aberta não é reenviado pela `reconciliar-estoque`; venda, entrada e Ajustar seguem indo ao ML.
- **Fora:** Full, kits, anúncio moderado, inativo ou encerrado, lote na Revisão, anúncio sem vínculo e código repetido em dois produtos.
- **Deploy:** main `593148d02` e `8b11c440b`, migration `estoque_divergencias`, 7 edges (lista em `docs/TASKS.md`), agendamento `conferir-estoque-ml` no QStash.
- **Próximo:** entrega 2, "Reenviar o saldo do PubliAI", com desenho próprio.

## Promoções: aba "Por produto" (ADR-0170, emenda 2026-12-29 (2)): no ar desde 2026-12-29, aceite real pendente

- **Regra:** para um produto, mostra as campanhas ativas e futuras em que participa e os convites a partir de R$ 19, da última leitura do ML.
- **Filtros e parte do ML (emenda 2026-12-30):** agrupada por campanha, com foto e atalho por variação; Resultado e Situação filtram a loja toda sem busca. "ML banca" aparece como estimativa e nunca soma no lucro garantido nem no semáforo.
- **MLBU e kit em Pack (emendas 2026-12-30):** a busca das promoções acha pelo código MLBU; kit que declara o conteúdo ao ML (4 caixas de 12 = 48) usa o cadastro do kit.
- **Inativos (emenda 3):** convite de anúncio fora do ar no ML não aparece na aba nem no detalhe da campanha, com aviso da quantidade; participante inativo fica, com selo.
- **Ações:** a aba não envia nada; Aderir e Sair abrem o detalhe da campanha filtrado pelo anúncio.
- **Deploy:** só frontend; sem edge e sem migration.

## Promoções: leituras em fila única (ADR-0170, emenda 2026-12-29): no ar desde 2026-12-29

- **Regra:** uma leitura de campanha por vez, em todas as lojas, 60 anúncios por mensagem e até 3 tentativas. Falha que esgota as tentativas solta a reserva e aparece no card.
- **Medido:** campanha de 615 anúncios lida inteira; rodada de ~17 min, contra 30 da reserva. Se crescer, carregar só o cadastro do lote.
- **Deploy:** main `aed2fe0fb`, 10 edges (`sincronizar-promocoes` v67); sem migration.

## Estampa escrita no nome preenche a variação (ADR-0004, adendo 2026-12-28): no ar desde 2026-12-28, aceite real pendente

- **Regra:** `Est. Carnaval-2` → `Carnaval-2`; `Est.22` → `Estampa 22`. Vem antes da busca por cor e da leitura da foto; vale para lote novo e variação sem cor.
- **Deploy:** 6 edges (`process-familia`, `regenerar-copy-familia`, `update-familia-ml`, `gerar-texto-kit`, `preview-kit-virtual`, `reconciliar-convergencia-up`); sem migration.

## Faturamento: aba Devoluções e frete da fatura (ADR-0231 e ADR-0232): no ar desde 2026-12-28, aceite real pendente

- **Aba Devoluções:** valor estornado, pedidos, taxa e perda (produto que não voltou + frete e tarifa), por data do estorno, em três grupos. É análise; a fila de ação segue no Pós-venda.
- **Frete da fatura:** em venda devolvida, o frete de ida cancelado e a tarifa de devolução vêm da fatura do ML. O lucro de meses fechados muda conforme a leitura avança.
- **Leitura:** uma rodada por hora, para todas as lojas, até o limite do ML. Sem a fatura, a tela mostra "Perda conhecida".
- **Deploy:** main `4c0b7fe98` e `19908a295`, migration `frete_devolucao_fatura`, 11 edges (lista em `docs/TASKS.md`).

## Reposição: plano de envio ao Full (ADR-0235 e ADR-0236): entregas 1 e 2 no ar desde 2026-12-30, aceite real pendente

Plano salvo, aviso "já tem plano", separação, conferência e relatório. A entrega 2 (ADR-0236) tira a peça reservada da quantidade anunciada e libera o despacho, que só passa com o Mercado Livre confirmando. Falta o teste real em 1 produto.

- **Deploy da entrega 2:** main `28768c389`, migration `20261230122833`, 30 edges que usam `_shared/estoque/reserva-full.ts`.
- **Limite:** a casa ainda não baixa quando o Full recebe (ADR-0224).

## Reposição: aba "Envio ao Full" (ADR-0233): no ar desde 2026-12-28, aceite real pendente

- **Regra:** ideal por produto = maior entre 15 e giro × dias (30, 60, 90 ou até 120), dividido pelo giro da variação; enviar nunca passa da casa. Produto já no Full, em kit ou não lido no ML fica sem sugestão.
- **Fora desta versão:** saldo dentro do Full (ADR-0224) e a sugestão de reposição do próprio ML.
- **Deploy:** main `b1d937c99`, edge `reposicao` v7; sem migration.

## Financeiro: saldo a sacar sem corte por período (ADR-0230): no ar desde 2026-12-22, aceite real pendente

- **Regra:** "Liberado a sacar" e "A liberar" somam toda venda não sacada, de qualquer data; o card abre a mesma lista no Detalhe do líquido. Os demais números seguem por período. Não é o saldo do Mercado Pago.
- **Reconciliação:** venda antiga ainda a liberar que a varredura de 2.000 pagamentos não alcança é lida por pedido (até 300 por rodada).
- **Deploy:** migration `vendas_pendentes_saque`; 7 edges (lista em `docs/TASKS.md`).

## Publicar cores novas pendentes pela Revisão (ADR-0129 adendo 2026-12-17): no ar desde 2026-12-17, aceite real pendente

- Família UPDATE já atualizada com cor nova que veio sem foto: depois de subir a foto na Revisão, o admin clica "Publicar N cores novas". Não precisa subir a planilha de novo.
- Edge `publicar-cores-pendentes` (v1): lote manual clonado da família publicada mais recente, só as cores escolhidas, preço base vivo das irmãs; cores já no ar não são tocadas.
- Aceite pendente: 1ª rodada real (produto de 4 cores novas da planilha de 17/12).

## Proteção do estoque Mercado Envios Full (ADR-0223, branch 1): no ar desde 2026-12-15, aceite real pendente

- **Regra:** item Full (`logistic_type = fulfillment`, lido no GET) nunca recebe quantidade nem status automático do app; venda Full não baixa o saldo da casa; logística ilegível vira obrigação durável; kit com peça Full para inteiro; remover e encerrar recusam item Full. Pausar e reativar manual seguem permitidos.
- **Deploy:** main `475792903`, sem migration; 63 edges redeployadas e conferidas em 15/12 (lista em `docs/TASKS.md`). Revisão: Codex gpt-6.2-sol high (3 rodadas + consultoria) e Fable 5.2 (2 rodadas). Vigiar os logs `stock_nao_lido`, `saga_sem_folga_create`, `itens_full_up_divergente` e `kit_entrada_oferta_falhou`.
- **Fora desta branch:** espelho casa × CD (reposição e inventário fiscal enxergam só o estoque da casa); kit com variação travado por Full na etapa `encerrar` sem caminho de destravar.

## Permissão "Criar kits" sem ser admin (ADR-0222): no ar desde 2026-12-14, aceite real pendente

- **Usuários:** coluna "Criar kits" (interruptor por membro, só admin altera). Grava `profiles.permissoes` (`criar_kits`) pela edge `usuarios`.
- **Escopo:** só criar kit (vinculado, virtual, com variação) em Publicados e na Revisão. Gerenciar, encerrar, refazer, "Montar mais" e "Vender só em kit" seguem só admin.
- **Junto:** kit virtual encerrado não é mais reaproveitado pela mesma chave; `foto_ml_picture_id` validado antes da URL do ML.
- **Deploy:** migration `permissoes_perfil`; 82 edges (todas as que importam `_shared/auth.ts`/`auth-org.ts`). Pendência: corridas antigas do kit virtual (encerrar × publicar em voo; retomada dupla).

## Títulos: código REF fora, tipo preferido e título por faixa: no ar desde 2026-12-11

- **Cor com REF (ADR-0004, adendo):** "REF.0384-0234 OURO" vira cor "Ouro 0384-0234" na variação.
- **Título (ADR-0099, emenda):** código do fornecedor nunca entra no título; mono-cor leva só a cor. Nome RENDA + descrição PASSAMANARIA → "Passamanaria … Renda".
- **Faixa de preço (ADR-0048, emenda):** título da família + palavra por faixa (Artesanato, Costura, Decoração, Acabamento, depois "Opção N"); sem IA.
- **Revisão:** aviso de metragem divergente (ADR-0198). Limite conhecido: aviso de título repetido só aparece com a família expandida e só dentro do lote (melhoria futura em TASKS).
- **Deploy:** process-familia, regenerar-copy-familia, gerar-texto-kit, publicar-split-ml; sem migration.

## Galeria IA: baixar as imagens no computador: no ar desde 2026-12-11

- **O que faz:** ícone de download em cada imagem e "Baixar todas (N)" em `.zip`; em "Todas as cores", uma pasta por cor. Arquivo original do gerador (`.jpg`), nome `produto_cor_posicao`. Para usar fora do anúncio (redes sociais).
- **Regra:** só baixa imagem já exibida (cobrada) ou validada na tela; a URL assinada é renovada no clique (a da tela vence em 10 min). Só front, sem edge nem migration.

## Galeria IA: "Aplicar todas" (ADR-0201 (p)): no ar desde 2026-12-10, aceite real pendente (1ª rodada real mede o teto)

- **O que faz:** em "Todas as cores", um botão prepara as cores que faltam, mostra uma prévia única e envia um pedido só (`confirmar_lote` na edge `galeria-aplicar`). O servidor confirma cor a cor; falha de uma não para as outras e a lista mostra o motivo por cor. Fechar a aba depois do envio não interrompe.
- **Limites:** só Substituir; só anúncio User Products sem variações (Legacy segue cor a cor); até 12 anúncios (MLBs) por rodada, número a medir na 1ª rodada real.
- **Pendência conhecida (leve, só tela):** a leitura do `estado` não pagina os itens; acima de ~1000 linhas o detalhe por MLB pode vir cortado.
- **Deploy:** só a edge `galeria-aplicar`, antes do front; sem migration.

## Galeria IA: limite do ML na troca e visão de "Todas as cores" (ADR-0201 (n) e (o)): no ar desde 2026-12-10, aceite real pendente

- **Troca de fotos:** 429 do Mercado Livre no PUT não encerra mais a aplicação; tenta de novo a cada minuto até o prazo (30 min), sem reenviar fotos.
- **Tela:** aviso das imagens que esperam aprovação; em "Todas as cores", lista do que falta aplicar por cor, com botão para a cor.
- **Pendência conhecida (antiga, rara):** troca sem resposta cujo prazo vence, ou que recebe 400, ao ser refeita encerra sem reconciliar.

## Tamanho único e grades de meia (ADR-0220): no ar desde 2026-12-06, aceite real pendente

- **Roupa:** grade "Tamanho único" (só adulto); no ML equivale a P, M e G com a medida do M. Antes o operador usava "M" como contorno.
- **Meias:** 3 grades de lista fechada (adulto 34-38…44-46; infantil por idade 2 a 4…10 a 12 anos; infantil por numeração 16-19…32-35), publicadas em `SOCKS` sem guia de tamanhos.
- **Só cadastros novos:** família já publicada não é convertida.

## Vendas: venda recente não some mais do poll (emenda do ADR-0082, 2026-12-06)

- Corrigido bug antigo em todas as telas de vendas (Faturamento, Dashboard, Financeiro, Vendas SKU): uma venda fechada depois do horário em que a tela abriu podia sumir até a próxima carga completa. Agora entra no cache no tick seguinte e aparece ao reabrir a tela ou trocar de período.
- Com a tela aberta o corte agora anda sozinho (a cada minuto; parado com a aba escondida) e o dia vira junto: a venda nova aparece em até ~4 min sem reabrir a tela (poll de 3 min + relógio de 1 min), e Atualizar ou Sincronizar mostram na hora. O comparativo só aparece com os dois períodos carregados, e o "vs. ontem" de Hoje usa o dia de ontem no calendário. O cache das vendas passou a ser por dia inteiro, então o Publicados deixa de baixar as vendas de 30 dias inteiras a cada abertura.

## Filtros, colunas e views em todas as telas (ADR-0219): F0 a F9 no ar (2026-12-06)

- **F0 (generalização, sem mudança visível):** tabela `telas_views` (coluna `tela`) no lugar de `publicados_views`; componentes e hooks genéricos (`useViewsDaTela`, `useExibicao`, `useUrlViva`, `faceta.ts`, `colunas.ts`, `views.ts`). No ar em 06/12; `publicados_views` apagada pela migration-portão.
- **F1 (Vendas SKU):** filtros facetados (Família, Fornecedor, Origem), atalhos, curva ABC, ordenação e busca na URL (voltam no reload e do dossiê); Exibição de colunas e views salvas (`tela = vendas-sku`). O Faturamento passou a ter um escritor único de URL (aba, sub-aba, canal e a aba SKU); escrita atrasada não muda de rota.
- **F2 (Estoque):** Situação e Fornecedor facetados, ordenação e busca na URL; Exibição das colunas da lista (a antiga coluna "Situação" virou "Disponibilidade"); views salvas (`tela = estoque`). "Não publicado" e "Fiscal pendente" ficam suspensos (na URL, fora do filtro) enquanto canais ou regime não carregam.
- **F4 (Promoção Detalhe):** aba (Todos/Convidados/Participando), Semáforo e Produto PAI facetados, busca na URL; Exibição das colunas da tabela; views salvas (`tela = promocao-detalhe`, sem o PAI). Anúncio marcado que o filtro esconde continua selecionado, com aviso por ação na barra, e abre desmarcado na confirmação (incluir é explícito). A confirmação recusa o envio se a URL, a seleção ou os dados do sync mudaram desde a abertura. Trocar o PAI não limpa mais a seleção. Trocar de campanha remonta a tela.
- **F5 (Faturamento › Vendas):** Origem e Envio facetados (é/não é, contagem), busca na URL, Exibição das colunas e views salvas (`tela = faturamento-vendas`). KPIs, tabela e relatório mostram o recorte filtrado ("N de M pedidos"); o card de status de envio vira atalho e conta ignorando o próprio filtro de envio. A Origem agora filtra no navegador, por order, com o mesmo resultado do filtro antigo do servidor. Corrigido: trocar o período não marca mais todos os pedidos como "Novo".
- **F6 (Reposição › Sugestões):** Urgência e Fornecedor facetados (é/não é, contagem por produto), busca e switches na URL, Exibição das colunas e views salvas (`tela = reposicao`). Switch novo "Mostrar em dia": desligado, a tela abre como antes ("o que pedir hoje"). Os cards continuam com os totais e alternam entre si; "Com sugestão de compra" aparece como chip removível. Os links do resumo do Telegram e o selo do Estoque continuam abrindo o filtro e o produto certos.
- **F7 (Pulse › Radar):** Situação e Foco facetados (é/não é, contagem), busca na URL, Exibição das colunas e views salvas (`tela = pulse-radar`). Os cards continuam como atalho; trocar para Sonar ou Alertas e voltar não perde mais o filtro; "Ver no Radar" dos alertas mantém a situação e a busca. Esconder "Sua posição" mantém a fila; "Reprecificar" só aparece com "Sobra hoje" visível.
- **F8 (Ads):** ranking de famílias com Faixa facetada (os cards viram atalho), Exibição das 4 métricas (o selo do semáforo fica junto do nome) e views (`ads-familias`); campanhas com Status de vários valores e a Visão Resultado/Eficiência salva na view (`ads-campanhas`). Trocar o período não apaga mais os filtros; "Ver famílias acima" e "Ver desempenho" continuam levando ao ranking certo.
- **F9 (Revisão):** as abas viram filtros Tipo e Situação (vários valores, "é / não é", contagem) e ficam na URL com a busca e o filtro de cores novas ("Só com cores novas", "Prontas para publicar", "Precisam de imagem"; 18/12). Publicar envia só as famílias marcadas que estão na tela; as marcadas que o filtro esconde aparecem no diálogo desmarcadas e só vão se incluídas. Se a lista mudar com o diálogo aberto, ele fecha sem enviar.
- **F3 (Financeiro › Detalhe do líquido):** Liberação vira filtro de vários valores ("é / não é", contagem), com a busca e a view na URL; Exibição das colunas e views salvas (`tela = financeiro-detalhe`). Filtrar ou buscar não recarrega mais as vendas. Registrar e Desfazer saque sempre confirmam: o diálogo lista todos os pedidos do envio, as marcadas que o filtro esconde (ou que mudaram desde a marcação) só vão se incluídas, e só as vendas que a ação alcança são enviadas. Se a lista mudar com o diálogo aberto, ele fecha sem enviar. Trocar de período limpa a seleção.
- **Padrão completo** nas telas previstas. Fora: Admin e Pulse Sonar.

## Publicados: filtros facetados, colunas e views salvas (ADR-0218): no ar desde 2026-12-05

- **Filtros:** os 5 filtros aceitam vários valores (OU dentro, E entre filtros), com "é / não é" e contagem por opção.
- **Exibição:** ocultar e arrastar colunas; 5 colunas opcionais (Código, Fornecedor, Tipo, Tipo de anúncio, Variações).
- **Views salvas:** pessoais por usuário e org; abas Padrão + views, "modificada", Salvar / Salvar como nova / Descartar, favorita que abre ao entrar.

## Envios: prazo de despacho e reputação (ADR-0217): no ar desde 2026-12-05

- **Aba Envios em Faturamento:**
  - mostra o limite de hoje para levar à agência e a agenda da semana;
  - cartão de reputação com as cores do ML;
  - 6 filtros de situação do despacho, abrindo em "Vence hoje";
  - aviso de atrasadas ainda não despachadas;
  - selos "Atrasada · pode afetar" e "Atrasada · não afeta" a reputação, com vendas e envios lado a lado (23/12);
  - badge pulsante dos atrasos que podem afetar, por usuário, que some ao abrir a aba.
- **Telegram (categoria Envios, para todos), via edge `envios-despacho`:**
  - todo dia às 07:00, horário de hoje e do próximo despacho (o ML só acerta hoje e amanhã; adendo 23/12 do ADR-0217);
  - aviso 1 h antes do limite;
  - atrasos que podem afetar a reputação, agrupados de hora em hora;
  - mudança de cor da reputação.
- **Escopo e carga inicial:**
  - vale para todas as orgs com ML, só nos envios por Agências e Correios (Full e Coleta ficam fora);
  - carga inicial de 60 dias: atrasos anteriores à ativação ficam na aba como histórico, sem Telegram e sem badge.
- Pendente: aceite na Hairfly (mensagem diária e 1º atraso novo no Telegram) e Coleta (`cross_docking`).

## Modelo do anúncio como termos de busca (ADR-0216): no ar desde 2026-12-05

- Família CREATE nova ganha o `MODEL` com 3–5 termos (buscas da categoria no ML + IA; cascata até o título sem marca), editável na Revisão ("Modelo · termos de busca", chips clicáveis). Coluna `familias.modelo_busca`.
- Publicados, UPDATE e kits não mudam (MODEL é PARENT_PK). Categorias de cosmético com MODEL oculto ficam de fora.
- Pendente: aceite num lote real (Avil e Zaven) e o teste controlado em 1 anúncio publicado antes de qualquer "Atualizar modelo".

## Correção do operador na galeria da cor (ADR-0215, fatia 2): no ar desde 2026-12-05

No "Gerar outra" de uma imagem da galeria (inclusive a aprovada), o operador escreve o que corrigir (até 300
caracteres), com a confirmação de preço de sempre. O texto fica preso ao pedido, vai ao gerador como sugestão dentro
das regras fixas e aparece no cartão ("Gerada com a correção: …"). Tetos e cobrança sem mudança. Aceite em
2026-12-06 numa imagem real (capa, pedido de mudar a cor da tampa: atendido; correção gravada; 1 cobrança de R$ 0,50).

Correção de 2 falhas antigas da galeria (2026-12-05, branch `worktree-galeria-pedido-incerto-cobranca`): envio sem
resposta sobrevive à recarga (reabrir repete o mesmo pedido, com confirmação do operador) e imagem exibida cuja
confirmação de cobrança falhou termina confirmada mesmo depois de trocar o roteiro (fila de confirmação por anúncio na
aba). Sem migration; `galeria-imagens` passa a devolver `pedido_id`. Plano:
`docs/superpowers/plans/2026-12-05-galeria-pedido-incerto-e-cobranca.md`.

## Correção do operador na imagem por IA dos kits (ADR-0215, fatia 1): no ar desde 2026-12-05

No "Gerar de novo" da foto da combinação, da capa do kit virtual e da capa com N unidades, o operador escreve o que
corrigir (até 300 caracteres). O texto só ajusta dentro das regras fixas, vale para a próxima geração e fica guardado
com a imagem ("Gerada com a correção: …"). Verificação e cobrança sem mudança. Falta o aceite pela tela; a galeria da
cor é a fatia 2.

## Promoções: visão Todos e selo de preço (ADR-0174, emenda 2026-12-04): no ar desde 2026-12-05

Detalhe da campanha abre em Todos (convidados e participantes juntos, com selo por linha e Aderir/Sair na mesma
seleção); Convidados e Participando seguem como filtros. Cabeçalho da campanha e blocos de "Em promoção" mostram
"Preço livre na adesão" ou "Preço do ML". Só front (main `38ac8462`); falta conferir numa campanha real com os dois grupos.

## Preço mínimo de venda por organização (ADR-0212): no ar desde 2026-12-03

Parâmetro `configuracoes.piso_planilha` (só o admin da plataforma altera, no card da aba Configurações da Central). Em `preco_venda`, a
coluna PRECO é o menor preço que o comprador paga: promoções ("até onde ir", semáforo), reajuste/operações em massa e o
resumo do Telegram comparam com ela; revisão e publicação seguem no líquido. Ligado em uma organização; as demais em `liquido`.
Desde 2026-12-04 (main `5b1c5d23`), kit criado no PubliAI tem mínimo = N × `PRECO` da peça (ou Σ das peças no kit com
variação), nos dois modos; antes valia o preço de venda do kit.

## Kit Virtual: título até 120 caracteres (emenda ADR-0154): no ar desde 2026-12-01

IA, template e tela do Kit Virtual vão até 120 caracteres (teto próprio do kit no ML, não o da categoria); o servidor
recusa acima disso. Validado com kit real. Kit vinculado e com variação seguem em 60.

## Reajuste em anúncio com par de catálogo (ADR-0196, emenda 2026-11-30): no ar desde 2026-12-01

Publicados altera o preço de anúncio de catálogo e de anúncio com par de catálogo: o par vira duas linhas da mesma
operação, com o mesmo preço. Validado em campo em 01/12 (os dois lados em R$ 43,90 no ML). Kit Virtual e Legacy com
variações seguem fora; Reverter com par não testado em campo.

## Cancelamento e estoque (ADR-0211 + emenda 7 do ADR-0121): no ar e ligado desde 2026-11-24

- **Fila própria de cancelamento (ADR-0211):** trigger `ml_vendas_cancelamento_fila` arma a obrigação quando a venda vira `cancelled` (qualquer caminho, inclusive o `backfill-faturamento`, que antes gravava o cancelamento sem estorno nem aviso); a etapa nova do `reconciliar-faturamento` decide pelo ledger + leitura ao vivo do ML. `DRENAR_CANCELAMENTOS=1` ligado às 08:43 BRT após ensaio em 3 orgs de teste (arquivadas). Migration `20261124091308`; `reconciliar-faturamento` v132, `sync-venda` v142. 1º caso real (Avil, entregue → cancelado) concluiu `avisado`. Reversão = desligar a flag; **nunca remover o trigger**.
- **Regra de reposição (emenda 7 do ADR-0121):** `ready_to_ship` só repõe com substatus ausente ou `ready_to_print`/`printed`/`invoice_pending`; coleta/despacho (`picked_up`, `in_hub`, `dropped_off`, `in_packing_list`) ou desconhecido só avisa. Vale para webhook, reconciliação e fila.
- **Reposição de envio nunca impresso (emendas 8 e 9 do ADR-0121, 24/11):** cancelado com `date_first_printed` nulo no histórico do ML volta ao estoque; pelo claim, em segundos; sem claim, na hora cheia. 6 casos reais conferidos até 25/11 10:27 (Avil, Zaven e Hairfly; 1 a 11 s; app = ML). Travas: entrada/ajuste ou planilha depois da venda, pedido já avisado.
- **Acervo:** ~388 cancelados antigos com baixa sem estorno. Avil, DSA, Hairfly e Daludi dispensados pelo Diego (relatório semanal de estoque); Zaven: 2 estornados com conferência física, 6 entregues aguardam devolução.
- **Também em 23/11:** `reposicao_sem_item` (somente-estoque recusa cor presa em `criado` com item no ML — causa da divergência do SKU Avil 02749572, que vendeu 4 unidades sem estoque) e alerta no sino/Telegram quando o push de estoque descarta SKU UP publicado (`sincronizar-estoque` v83, emenda ao ADR-0134).
- **Decisão de produto:** "pausar SKU ao zerar" descartado — em User Products o ML já pausa e esconde do seletor o SKU zerado (teste real em 23/11).

## Acesso de agentes (ADR-0210, fatia 1): no ar em piloto na Zaven desde 2026-11-22

Servidor MCP somente leitura (`agentes`) e tela de conexões em produção (`main` `12d00860`); guia em `docs/reference/acesso-de-agentes.md`. Módulo `agentes` ligado só na Zaven, desligado por padrão nas demais. Aceite por chamadas reais feito em 22/11; chave pela tela e 5 clientes aceitos em 23/11. Em 25/11 (`f595b45a`, `agentes` v8): filtro por vendedor (medido na amostra da Emenda 2), busca por palavras com cor e tamanho, e alarme de recusas no Telegram. Em 25–26/11 (Emenda 5; `agentes` v10, `ads-campanhas` v35, `main` `4ff1a212`): margem e ROAS mínimo pelo preço que o comprador paga (`/sale_price`), também na aba Campanhas do `/ads`, e `status` do anúncio na resposta. Em 27/11 (Emenda 6; `agentes` v11, `agente-conexoes` v4, `main` `00d01014`): permissões por chave (`margens`, `catalogo`), filtros `abaixo_de_pct` e `sem_numero` no catálogo e `publiai_comparar_precos`; aceite completo em 29/11 (recorte, sem número, permissões e comparação). Em 29/11 (Emenda 7; `agentes` v12, `agente-conexoes` v5, `main` `0d37ef32`): `publiai_meu_dia`, `publiai_vendas` e permissão `vendas` (desmarcada por padrão, revalidada a cada chamada); paridade com o Telegram conferida em produção; aceite pela edge real e no Claude Desktop em 30/11. Roteiro para ligar outra loja na ADR-0210. Em 30/11–01/12 (Emenda 8; `agentes` v15, `agente-conexoes` v6, `main` `b68c89b3`): Ads somente leitura (`publiai_ads_periodo`, `publiai_ads_abaixo_do_minimo`, `publiai_ads_anuncio`) e permissão `ads` desmarcada por padrão; paridade exata com o ML ao vivo; aceite da varredura no Claude Desktop em 01/12. Fatias 2 (autorização OAuth) e 3 (chave de plataforma) não iniciadas.

## Alíquota com vigência (ADR-0208): schema no ar, código na branch

Migration `20261117141732_aliquotas_vigencia.sql` aplicada. A venda passa a usar a alíquota vigente na data; uma mudança em Configurações não reescreve vendas anteriores. Precificação (publicar, calculadora, kits, promoções) continua na alíquota atual. Implementado na branch `worktree-imposto-vigencia` (`8f94d0c0`, `bd98e952`, `02e219c2`, `c07c5650`). Ainda não está na `main` e as edges não foram redeployadas: até o deploy, Central, relatório mensal e Telegram seguem no código anterior.

## Reposição e pedido de compra (ADR-0207): no ar desde 17/11/2026

Em produção (main fdb30add + polimento visual). 3 migrations aplicadas; edges `reposicao` e `reposicao-diaria` no ar (e `entrada-estoque`, `importar-nota-compra`, `usuarios` atualizadas, 49 redeploys pela categoria nova); resumo diário agendado às 08:30 BRT (`scd_4p1BMbhgML2WiFa8eTb3Fq6CXC6b`). Módulo `reposicao` ligado na loja piloto (Zaven), prazo 15 e cobertura 30 dias. Números validados com dados reais (cálculo conferido contra o ledger; tela igual ao cálculo) e validação visual em navegador (desktop/mobile, claro/escuro). ADR ACEITO. Ajustes pós-teste (17/11, main 5379a634): "i" da faixa, foto da cor/estampa, autocura da foto da lista (Safari) e **Fora de linha** marcado no Estoque (produto ou cor; ação `fora_de_linha` na edge `reposicao`, v3; sem migration; emenda 23–24 do ADR; a Reposição só obedece e o menu "Não repor ▾" saiu). Pendências: 1º pedido real com o Diego; conferir na Zaven o celular do "Fora de linha" e a foto da Regata no Safari; antes de ligar DSA/Daludi Shop, medir CPU do `GET`, validade/lote e sazonalidade. Deploy: `docs/how-to/deploy-e-migrations.md`; rotina: `docs/runbooks/reposicao-diaria.md`; tutorial: `docs/tutorials/fazer-pedido-de-compra-pela-reposicao.md`.

## Galeria da cor por IA (ADR-0201): implementada, aguardando validação real

Código completo e revisado na branch `worktree-imagens-anuncio-ia` (Tasks 0–15, lupa pela caixa do produto e retenção do Storage). **Não está no ar:** nenhuma migration aplicada, nenhuma edge implantada, nenhum agendamento criado. A lupa segue travada (`MISSOES_LUPA_PENDENTE`) até o portão com 10 referências reais. Próximo passo: o Diego executa o checklist de `docs/superpowers/specs/2026-11-08-galeria-da-cor-entrega.md` (migrations, segredo `HF_CREDENTIALS`, deploy, agendamento, medições e validação real em Legacy e UP). Referências: `docs/reference/edge-functions.md` e `docs/reference/modelo-de-dados.md`, seções da galeria.

## Kit com variação: antes de ligar o módulo (histórico: tudo executado em 2026-11-08)

1. **Migrations.** `supabase db push` com 13 migrations novas do kit (`20261107190209` a `20261108094500`). Pode exigir
   `--include-all`: `20261107190209` e `20261107192458` são anteriores a migrations da main já aplicadas
   (`20261107192533` CEST e `20261107201608` modelo de texto). Validar com `npm run db:check`. Fazer o merge da main (sem
   force-push) antes, para não reordenar.
2. **Edges.** Deploy de **todas** as edges abaixo, depois de `db push` e antes de ligar qualquer módulo; conferir a versão
   ativa e o hash de cada bundle por `supabase functions download` (prova por hash). Mudança em `_shared/` exige redeploy dos
   dependentes transitivos. Manifesto estimado por fechamento estático de imports relativos contra a main mesclada
   (`cfaae298`); refazer na hora do deploy.
   - Novas (6): `kit-transferencia`, `kit-reposicao`, `criar-kit-variacao`, `gerenciar-kit-variacao`, `gerar-texto-kit`, `gerar-foto-kit`.
   - Alteradas diretamente (25 no total, incluindo as novas): `adicionar-variacoes-familia`, `atualizar-status-publicado`, `criar-kit-variacao`, `criar-kit-vinculado`, `criar-kit-virtual`, `gerar-foto-kit`, `gerar-texto-kit`, `gerenciar-kit-variacao`, `ingest-lote`, `kit-reposicao`, `kit-transferencia`, `operacoes-massa`, `process-familia`, `publicar-familias`, `publicar-split-ml`, `publish-familia-ml`, `reconciliar-convergencia-up`, `reconciliar-estoque`, `reconciliar-faturamento`, `remover-publicado`, `reprocessar-familia`, `sincronizar-estoque`, `sync-venda`, `update-familia-ml`, `usuarios`.
   - Dependentes transitivos de `_shared/` alterado (50): `acompanhar-migracao-pxv`, `ads-campanhas`, `ads-metricas`, `ajustar-estoque`, `analisar-viabilidade`, `atributos-familia`, `atualizar-fiscal-familia`, `atualizar-marca-familia`, `backfill-faturamento`, `cadastrar-produto`, `calcular-tarifa-ml`, `coletar-ads-ml`, `coletar-trafego-ml`, `confirmar-publicacao-ml`, `definir-categoria-familia`, `desfazer-nota-compra`, `encerrar-kit-virtual`, `entrada-estoque`, `extensao`, `fechar-mes-plataforma`, `importar-nota-compra`, `inventario`, `materializar-metricas`, `metricas-vendas`, `migrar-preco-por-variacao`, `ml-webhook`, `monitorar-moderados`, `notificar-carrinho`, `notificar-liberacao`, `platform-admin`, `posvenda-acao`, `posvenda-detalhe`, `preview-kit-virtual`, `publicar-anuncio`, `pulse-coletar`, `pulse-sonar-vendas`, `regenerar-copy-familia`, `renovar-tokens-ml`, `resumo-diario`, `retentar-catalogo`, `sincronizar-fiscal-ml`, `sincronizar-marca-ml`, `sincronizar-promocoes`, `status-publicados`, `sync-devolucao`, `sync-mensagem`, `sync-pergunta`, `tabela-frete-ml`, `telegram-bot`, `vincular-catalogo`.
   - Ordem relevante: `publicar-familias` antes ou junto de `publish-familia-ml`; `kit-transferencia` junto com a migration
     `20261108052338` (a assinatura de `kit_saga_finalizar` mudou); `usuarios` entra no manifesto (`set_modulos_org_seguro`).
3. **Portão 4b (concorrência).** Rodar em Postgres local, com todas as migrations, `supabase/tests/*concorrencia*.sh`
   integralmente verdes (`kit_variacao_rpc_concorrencia.sh`, `kit_variacao_guards_concorrencia.sh`,
   `kit_politica_operador_concorrencia.sh`, `platform_imagem_ia_concorrencia.sh`; os demais `*concorrencia*.sh` do diretório
   também). Docker estava parado quando as tasks fecharam: o portão **não foi rodado**. Sem ele, o módulo não liga.
4. **Piloto.** Ligar `kit_variacao` só na DSA ou na Daludi e criar o primeiro kit real com Diego, com **1 combinação**.
   Conferir a **invariante 2** (total de peças de cada componente = individual + Σ saldo do kit × peças + trânsito) por SQL
   **antes e depois**, e validar a tela real (a validação visual foi feita só em harness com dados injetados).
5. **Medir no piloto.** (a) se a cópia de catálogo é indexada pela busca do ML (fora da garantia de pausa pós-CREATE até
   medir); (b) o tempo do seletor de combinação no ML. `imagem_ia` só depois, com o modelo de imagem da org conferido.

**Pendências de decisão do Diego:** (a) org em produção com `ai_model_imagem = gemini-2.5-flash-image`: trocar para o padrão
`nano-banana-2.1`? (escrita em produção); (b) preço da imagem IA (`image_unit_cents` nasce em R$ 0) e painel de consumo no admin;
(c) token de bot do Telegram que apareceu na saída de um subagente (não foi a arquivo): girar?

## Snapshot

- **Kit com variação (ADR-0200) — NO AR DESDE 2026-11-08 (main `3ee59923`; melhorias até `f9a462d5`), PILOTO OK NA ZAVEN (única org com `kit_variacao`/`imagem_ia` ligados).** Cores combinadas × tamanho numa família User Products, com saldo próprio do kit, escrita de quantidade só com o anúncio pausado (saga `kit-transferencia`), política por SKU, reposição "Vender só em kit", texto por IA, foto por IA (módulo `imagem_ia`) e cobrança por imagem na fatura. Entregues em 08/11 depois do piloto: estoque por cor e "máx N" por célula; texto automático a partir da descrição da base (`gerar-texto-kit`); preço editável na etapa Conferir; acompanhamento da montagem em Publicados com aviso de fim no app e Telegram e fim do alarme falso (carência de 3 min); Encerrar kit (saga `encerrar`, teste real na Zaven em ~14 s); foto por IA com ficha, verificação automática e até 3 tentativas (a aprovação humana no Ampliar continua a trava: na conferência de 12 fotos aprovadas, 3 fiéis, 7 em dúvida, 2 não fiéis). **Pendências:** inspetor da foto cobra etiqueta não visível; Telegram com falha no aviso com chave não é reenviado; "Atualizar anúncio" num kit reescreve CORES DISPONÍVEIS; `src/lib/database.types.ts` sem as colunas novas. Ver `docs/TASKS.md`.

- **Anexo nas mensagens pós-venda do ML (emendas ADR-0067 e ADR-0192) — em produção desde 2026-11-07 (main `3236f39a`; `responder-mensagem` v42, `posvenda-anexo` v7, migration `20261107163534`); primeiro envio real pelo app pendente.** Foto ou PDF até 5 MB junto com o texto; anexos enviados e recebidos no histórico, sem storage próprio; envio protegido por trava por pack em `ml_posvenda_acoes`, com "Conferir no Mercado Livre" e "Já conferi, liberar envio". Contrato do ML medido em pedido real. Ver `docs/TASKS.md`.

- **Alterar preço com oferta e atacado (ADR-0196, Fatia 1) — em produção desde 2026-11-07 (main `47fe66f5`; `operacoes-massa` v42, `publish-familia-ml` v156, `update-familia-ml` v156, `reconciliar-convergencia-up` v84); 1ª operação real pendente.** Fatia 2 suspensa; Fatias 3 e 4 não feitas. Ver `docs/TASKS.md`.

- **Central premium, relatório mensal do cliente e fechamento automático (ADR-0193) — EM PRODUÇÃO (2026-11-02/03, 5 fatias, main `ae4072cf`).** PDF "Relatório mensal do cliente" (3 páginas, só com demonstrativo fechado) com cascata até o Lucro após Ads, ABC por família, Ads da conta e Pix BR Code de valor exato; aba Resultados interativa sobre o mesmo contrato (`monthly_report` na edge `platform-admin`, cache `platform_org_month_metrics` v2); dados de recebimento (`platform_payment_profile`) e vencimento (`due_day`, padrão 5); fechamento automático dia 01 às 06h BRT (edge `fechar-mes-plataforma`, schedule QStash `scd_6DQnEroeusFMAa8hdA5215nfZgZk`, secret `PLATFORM_SYSTEM_ACTOR_ID`) com aviso Telegram de plataforma `fechamento_mensal`; demais abas redesenhadas. Emenda ADR-0155: devolução abatida sozinha na cobrança (Out/2026: 17 pendências → 0). 4 migrations (`20261102221455`, `20261102234250`, `20261103004908`, `20261103014103`). **Pendente (Diego):** preencher "Dados de recebimento", assinar "Aviso no Telegram" e decidir fechar setembro/outubro (nenhuma org tem mês fechado; o automático reporta "mês anterior aberto" até lá); itens "precisa aprovação" do diagnóstico Codex (`docs/superpowers/specs/2026-11-03-central-abas-diagnostico-codex.md`) não implementados. Ver `docs/TASKS.md`.
- **Extensão PubliAI 0.5.0 — "modo busca completo", fatias 1 e 2 (emendas ADR-0189 de 2026-11-02, 2026-11-03 e 2026-11-03-b) — edge `extensao` v24 em produção (03/11); 0.5.0 publicada na Web Store em 03/11; 0.5.2 (fatia 2.1: marca, cidade, reputação, participação e frete cotado; substitui a 0.5.1, publicada sem a URL do Supabase) com edge `extensao` v27 em produção desde 04/11, ZIP aguardando envio.** Busca do ML: Mini-bloco em cada card com dados do próprio card na hora e, numa única requisição por página (até 50 catálogos, ~3–6 s), vendedor da oferta exata com medalha e UF, tipo e comissão na sua conta, giro mínimo, nº de vendedores e idade do catálogo; painel com "Catálogos e vendedores" (medalha, UF, tipo, faixa de vendedores). Sem banco de mercado (D-1) e sem cache Redis de produto/oferta/perfil: cache no navegador; Redis só cota por página, reserva global (1.000 chamadas ML/min) e MGET de comissão (4–9 comandos por busca). Falhas viram parcial terminal com "Tentar novamente". Medições: `docs/spikes/2026-11-02-extensao-busca-medicoes.md` (§6 lote por página). Prova visual: harness `extensao/qa/`. Pendente: fatia 3 (simulação sem vínculo, 0.6.0).
- **Redesenho do /ads (emenda ADR-0179, 2026-10-30) — edge `ads-metricas` v1 ACTIVE desde 2026-10-31; front na branch `worktree-ads-redesign-plano`, NÃO mergeado.** Período único e comparação compartilhados pelas abas Desempenho e Campanhas (na URL); linha "Resultado após Ads" na primeira dobra; 10 KPIs no padrão Mercado Ads; gráfico Vendas atribuídas × Outras vendas + ROAS; Campanhas por período com detalhe da campanha, tabela de anúncios patrocinados e competitividade; famílias com ACOS direto × equilíbrio observado; integridade visível. Isolamento entre organizações: `queryClient.clear()` ao entrar/sair do suporte e org no fim da chave de `useVendas`/`useCustos`/`useConfiguracoes`/`useDevolucoes`/`useCatalogoVendasSku`. Spike 058; plano `docs/superpowers/plans/2026-10-30-ads-redesign-premium.md`; QA `docs/superpowers/plans/2026-10-30-ads-redesenho-qa.md`. **Pendente:** Diego conferir investimento e receita contra o painel do Mercado Ads no mesmo intervalo (diferença ≤ 1 %); merge na main. **Dívida fora do escopo (não corrigida):** fallback silencioso de alíquotas 8/16 fora do /ads em `aba-vendas.tsx:187`, `aba-geografia.tsx:63`, `useSkuDossie.ts:133`, `Dashboard.tsx:161,178`, `DetalheFinanceiro.tsx:271,282`, `DetalheVendas.tsx:313`; `useResumoVendas.ts:51` com imposto 0 durante o carregamento; `sonar-dre`/`pulse` herdam 8/16 sem checar confirmação (ADR-0055).
- **Pós-venda do ML dentro do PubliAI (ADR-0192) — EM PRODUÇÃO (2026-10-28)** — aba **Pós-venda** no Faturamento com 3 sub-abas igual ao ML (Reclamações, Devoluções, Mensagens) e cards Urgentes/Em andamento; revisar devolução (OK ou com problema + fotos), responder/reembolsar/autorizar devolução/pedir mediação nas reclamações, sempre com confirmação; trava anti-duplicação e idempotência em `ml_posvenda_acoes` (o app nunca reenvia ação de resultado incerto); mensagens com "lida" sincronizada com o ML. Edges novas `posvenda-detalhe`, `posvenda-acao`, `posvenda-anexo`, `marcar-mensagens-lidas-ml`. Fora da v1: comprovação de envio (100% Mercado Envios). Spec/plano em `docs/superpowers/`. Primeira ação real feita pelo Diego pendente.
- **Extensão PubliAI 0.3.0 (emenda ADR-0189 de 2026-10-24) — implementada na branch `worktree-extensao-login-cabecalho`, NÃO em produção.** Login por e-mail/senha no painel (sessão própria no SW, independente do app), chave "Extensão ativa" e ícone/menu no cabeçalho do ML. Exige a edge `extensao` com protocolo 2 antes do app e da extensão; pendentes: prova real, deploy, merge, zip e envio na Web Store (declarações de privacidade primeiro). A 0.2.x continua funcionando contra a edge nova (sem `protocolo`).
- **Extensão PubliAI para Chrome (ADR-0189) — 4 fatias ENTREGUES (2026-10-23)** — edge `extensao` v12 e `pulse-adicionar` v18 em produção; main `bb6bbc0e`. Side panel no ML com: minha margem (Clássico/Premium) e vínculo manual de SKU; "Quanto vende · Observado"; qualidade do anúncio com destaque das fotos < 1.200 px e "Baixar fotos (ZIP)" (Clips fora); vendedor; catálogo (vencedor, posição, preço para ganhar quando a org participa, ofertas e distribuição); busca (resumo, filtros e ordenação no painel, selo de margem simulada nos cards casados); radar do Pulse (só leitura + "Adicionar ao radar" manual). Uso e erros de leitura na aba "Extensão" da Central. Estimativa de vendas reprovada (mediana 90,9%), desligada. Módulo `extensao` ligado só na DSA. Chrome Web Store: item `kclmlfceoamdkagokbmhglbgdbdcjgep` em revisão (não listado); `VITE_EXTENSAO_ID`/`VITE_EXTENSAO_URL` no Render. Pendente: aprovação do Google → testar a conexão com a versão da loja e remover a versão carregada.
- **Auditoria fiscal (Codex, 19–20/10/2026) — TODA CORRIGIDA EM PRODUÇÃO (main `c2cf1ef8`).** 130/130 SKUs Zaven com `can_invoice=true` no ML. Emendas no ADR-0135: push fiscal em split/somente-estoque/edição (C1–C3), recuperação durável do push via `fiscal_sincronizado_em` + reconciliação 6/6h (C4), semáforo agregado por produto e clone sem prontidão (A1), regime nunca presumido + reenvio ao mudar a empresa (A3), domínio CSOSN/CST e FCI (A4), EAN só GTIN válido (A5), trigger `familias_proteger_fiscal` e `can_write_current_org()` em `empresa_fiscal` (A6/A7), kit virtual exige componentes prontos (A8), reingest preserva FCI/EX TIPI (M1), `gross_weight` dentro de `tax_information` (M2), avisos na tela (M3). Fora: CEST×NCM, anúncio externo sem família na Publicados, `net_weight`.
- **NCM validado na tabela oficial (ADR-0187) — EM PRODUÇÃO (2026-10-19, main `147ac788`)** — `ncm_oficial` (10.516 códigos Siscomex) + `ncm_consultar`; form fiscal mostra a descrição e trava Salvar; edges, planilha (aborta o lote) e envio fiscal ao ML recusam NCM inexistente/vencido; FK `NOT VALID` ativa.
- **Entrada por nota de compra (XML), EM PRODUÇÃO (2026-10-16, main 4c2ca2a1, ADR-0181 Plano 1)** — importa NF-e de compra no `/estoque` (edges `importar-nota-compra`/`desfazer-nota-compra`, 4 tabelas + bucket `notas-compra`, migrations já em produção), distribuição na grade, custo de aquisição, desfazer/cancelar. Etapa Produtos da importação redesenhada e retomada por `refNota` em produção desde 2026-10-17 (emenda ADR-0181; edges `cadastrar-produto` v29 e `adicionar-variacoes-familia` v19). Plano 2a em produção; Plano 2b-1 (compras) em produção; Plano 2b-2 (inventário) em produção desde 2026-10-17.
- **Nota do Faturador com a cor do SKU (emenda ADR-0181 D-5, 2026-11-05, main `0ff8783e`)** — `title` fiscal montado por SKU; `title` → xProd verificado em nota real. `sincronizar-fiscal-ml` v25.
- **Nota de compra: etapa fiscal toda preenchida (emenda ADR-0181 D-10, 2026-11-03)** — produto novo chega com NCM, origem, FCI, CSOSN (500 com ST, padrão da empresa sem ST), CEST e descrição; exceção de ICMS exige escolha manual, e CEST ausente e compra de outra UF exigem confirmação.
- **Pacote do contador, parte vendas (ADR-0181 Plano 2a) — EM PRODUÇÃO desde 2026-10-16 (main `8694964e`; edge `baixar-notas-venda` v1)** — card em `/estoque` baixa `pacote-AAAA-MM.zip` (XMLs fiscais do mês do ML + relatório xlsx e PDF, ordem crescente de data, aba/página Conferência). Edge nova `baixar-notas-venda` só repassa o zip; navegador valida, lê e monta. Sem gravar XML. "Vendas sem nota" pendente (depende do XML da primeira venda faturada). Ver `docs/TASKS.md`.
- **Pacote do contador, parte compras (ADR-0181 Plano 2b-1) — EM PRODUÇÃO desde 2026-10-16 (main `ff67a7e6`; edge `baixar-notas-venda` v2)** — o mesmo `pacote-AAAA-MM.zip` passa a levar `relatorio-compras.xlsx`/`.pdf` (uma linha por item, com CSOSN/CST) e os XMLs das notas de compra importadas (competência = data de emissão; desfeitas/canceladas em pastas próprias, fora dos totais). Vendas indisponíveis (ML fora) viram pacote PARCIAL, exceto em sessão de suporte. Sem migration. Inventário (Plano 2b-2) na linha abaixo. Ver `docs/TASKS.md`.
- **Pacote do contador, inventário (ADR-0181 Plano 2b-2) — EM PRODUÇÃO desde 2026-10-17 (main `b4250469`; 3 migrations aplicadas; edge `inventario` v1; validado em runtime em org de teste descartável)** — custo médio ponderado móvel por SKU, "Inventário de hoje" no card, foto automática de 31/12 (`pg_cron` `inventario-foto-31-12`; tabelas `inventarios`/`inventarios_itens`/`inventario_corte_backfill`, `estoque_movimentos.ordem`), contagem e confirmação pela edge `inventario`, relatório xlsx/PDF no `pacote-AAAA-12.zip`. Deploy: 3 migrations (`supabase db push`) + edge `inventario`. Ver `docs/TASKS.md`.
- **Pacote do contador, devoluções (adendo ADR-0181) — EM PRODUÇÃO desde 2026-12-09 (migration `20261209015726`; 54 edges redeployadas)** — o `pacote-AAAA-MM.zip` ganha a aba/página Devoluções: lista de trabalho para o contador emitir a NF-e de devolução (chave e itens fiscais da nota original, quantidade devolvida, chegada; nota original cancelada em bloco próprio, sem chave). A etapa horária `retornos` do `reconciliar-faturamento` lê o envio de retorno e a nota só para linhas pendentes (índices parciais) e grava só na transição. Ver `docs/TASKS.md`.
- **Cupom do vendedor na venda, EM PRODUÇÃO (2026-10-05, ADR-0180)** — o cupom bancado pelo vendedor (MP `coupon_fee`, invisível no `/orders` do ML) sai da venda, do líquido e da base do imposto em todos os menus (Faturamento, Financeiro, Dashboard, Publicados, Vendas SKU, dossiê, cockpit, vitrine). Migration `20261005143525_cupom_vendedor`; backfill da Avil (73 orders, R$ 230,00). Billing da plataforma segue no `total_amount`. Ver `docs/TASKS.md`.
- **I2 Painel de Ads com margem real, EM PILOTO (2026-10-05, ADR-0179)** — em produção: migration `20261005013741_ads_painel`, `coletar-ads-ml` v12 (série diária do anunciante) e `usuarios` v45 (menu `ads`). Tela `/ads`, módulo `ads` e dossiê D2 entram com o merge da branch `worktree-i2-painel-ads`; o módulo nasce desligado em todas as orgs. Semáforo do ACOS de equilíbrio ligado em 05/10 pelo Diego (spike 055; ACOS do Ads 1,5–7 % otimista por canceladas). Emenda ao ADR-0172: gasto fora dos grupos vira aviso, não bloqueio. Falta a Task 8 (Diego: ligar na Avil, total ≤ 1 % do Mercado Ads, 2 semanas, ≥ 1 decisão). Ver `docs/TASKS.md`.
- **Multiget do ML via `/items/bulk` EM PRODUÇÃO (2026-10-04, ADR-0177)** — o ML desliga `GET /items?ids=` em 25/10/2026; as 14 chamadas restantes passam pelo adaptador `_shared/ml/multiget.ts` (envelope antigo preservado), implantado em 5 fatias com manifesto de hash (28 edges iguais à `main`). Pendente: atualizar o Graphify a partir da raiz.

- Fase atual: Evolucao SaaS, Fase 1 concluida ate `E4`; **`E7` multi-tenancy + `E6` orquestracao multicanal EM PRODUCAO (2026-07-05/06)**
- Epicos validados em producao: `E1`, `E1b`, `E2`, `E3`, `E4`, `E7`, `E6`, `E6b` (Blocos A e B)
- **`E6b` Bloco A (estoque único cross-canal) EM PRODUÇÃO (2026-07-29)** — ver seção dedicada abaixo. **Bloco B (cadastro manual de produto + entrada de mercadoria pela UI, gated por módulo) EM PRODUÇÃO (2026-07-29)**, **redesenho da tela `/estoque` EM PRODUÇÃO (2026-08-02)** — nenhuma org enxerga o módulo até o super-admin ligar em `/admin` (`modulos_habilitados` nasce vazio). Spec: `docs/superpowers/specs/2026-07-28-cadastro-manual-e-estoque-design.md` (Bloco B), `docs/superpowers/specs/2026-08-01-estoque-redesign-design.md` (redesenho). ADR: [0094](decisions/0094-estoque-unico-cadastro-manual.md). **Descartado na mesma sessão de design:** módulo de emissão de NF-e (commodity, passivo fiscal, manutenção perpétua da reforma tributária — racional na seção 11 da spec) — **reconsiderado no ADR-0114 (2026-08-12) e superado pelo ADR-0135 (2026-08-25/26, ver entrada em "Entregas de agosto de 2026" abaixo): o PubliAI não emite a nota, só cadastra e empurra dados para o Faturador grátis do próprio ML**
- Depois do E6b: `E5` Shopee (o worker genérico `publicar-anuncio` do E6 espera só o conector)
- **Agosto de 2026 (04 a 11/08), fora de épico numerado:** consolidação da apuração financeira e do
  módulo de estoque — **7 ADRs aceitos (0106 a 0112), todos em produção**. Um por linha na seção
  "Entregas de agosto de 2026" abaixo. Detalhe operacional em `TASKS.md` (seções por data)

### E6 — Orquestracao multicanal EM PRODUCAO (2026-07-06)

Fan-out por (familia, canal) (ADR-0061). O caminho ML que fatura fica **intocado** (dentro de
`if(incluiML)` em `publicar-familias`, byte-a-byte); canais ≠ ML entram pelo worker generico
**`publicar-anuncio`** (QStash, verify_jwt=false) — resolve conexao por org (E7), monta o
`AnuncioCanonico` (builder `montarAnuncioCanonico` extraido do publish-familia-ml, behavior-preserving),
publica via `ChannelConnector`, persiste em `anuncios_externos`. Estado por canal em
`anuncios_externos.status` (`pendente|publicando|publicado|erro`, check-constraint + `qstash_message_id`);
o roteador claima atomicamente, o worker so verifica `status='publicando'` (retry do QStash re-executa).
Fila serial por (canal, org). Isolamento D-E6.2: um job (familia,canal) nunca toca `familias.status` nem
outro canal. `status-publicados`/`remover-publicado` parametrizados por canal; UI (seletor de canais na
Revisao, chip em Publicados) aparece so com >1 canal — **com 1 canal a tela e identica ao pre-E6**.
Conector **fake** prova a infra ponta a ponta sem 2º canal real (D-E6.5). Validado: gate local (db reset
E7+E6, suite de isolamento 39 PASS, 1203 testes, tsc/lint/build/deno check); migration + 36 edges em
producao; `status-publicados` por canal ao vivo (66 anuncios, canal=mercado_livre); frontend no Render
validado com browser (Publicados/Revisao/Financeiro identicos, sem seletor/chip, zero erro de console);
isolamento E7 re-provado contra prod pos-E6 (39 PASS). **Diferido (D-E6.7):** "ML + Shopee simultaneos"
fecha com o E5; a regressao de publicacao ML REAL (criar 1 anuncio de teste) fica para o fluxo controlado
do Diego — a extracao e coberta por testes CREATE + caracterizacao + status-publicados ao vivo.

### E7 — Multi-tenancy por `org_id` (SaaS multi-empresa) EM PRODUCAO (2026-07-05)

Isolamento total por organizacao (ADR-0027). Rollout autonomo validado ponta a ponta:
migracao *expand→migrate→contract* em 6 migrations (org `organizations` + `org_id` aditivo
nas 12 tabelas → backfill Avil → NOT NULL + uniques por org → **swap de RLS** de
`is_membro_operacao()` para `org_id = current_org_id()` → `marketplace_connections` (credencial
por org, RPCs Vault, cutover do token por conexao) → config/telegram/marca/cache/MP e numeracao
de lote por org). Frontend org-aware + pagina `/organizacoes` (super-admin). Ensaiado do zero em
Supabase local (`db reset`) antes de producao; **suite executavel de isolamento cross-tenant**
(`scripts/verificar-isolamento-tenant.ts`) provou 39 assercoes PASS **contra producao** (2 orgs
sinteticas, zero visibilidade cruzada, calibrada com vazamento injetado). `get_advisors` sem
achado de RLS; 36 edge functions redeployadas (token cutover validado ao vivo via
`status-publicados`); frontend deployado no Render e validado com browser (Dashboard/Publicados/
Financeiro/Organizacoes, zero regressao para a Avil, zero erro de console). Backup logico pre-rollout
guardado. Pendencia diferida (Task 17, apos ~1 semana estavel): `drop table ml_credentials` + RPCs
antigas + docs de referencia completas (modelo-de-dados, edge-functions, arquitetura) + Graphify.
- Trilho de UX (preparacao para SaaS comercial): repaginacao visual premium + Tarefa 2/Onda 1 (workflow operacional) concluidas e em producao (2026-06-21)
- Marketplace ativo em producao: Mercado Livre
- Split de produto em N anuncios em producao (ADR-0048, 2026-06-29): produto com >100 cores publica em N anuncios ML (limites do ML: 100 variacoes + 99999 de estoque somado por anuncio). Worker isolado `publicar-split-ml`, particao alfabetica por cor com ancoragem (cor publicada nao migra de anuncio), titulo distinto por IA, cap de estoque no conector. Relatorio e Publicados mostram os N anuncios. Validado em producao: `02835002` (120 cores) em 2 anuncios (`MLB6914358210` 100 cores + `MLB4828349403` 18 cores). Tambem nesta entrega: cor nova com foto+estoque entra MARCADA por padrao no UPDATE (opt-out, ADR-0016 adendo). Follow-up: catalogo (opt-in) por-particao cobre so a particao 0.
- Multiusuario com permissao de menu em producao (ADR-0047, 2026-06-29): operacao compartilhada (RLS via `is_membro_operacao()`, sem `org_id` ainda), tabela `profiles`, edge `usuarios` (admin-only) e tela Usuarios (convite por e-mail + checklist de menu + toggle Admin). E-mail transacional saiu do servico interno do Supabase para SMTP proprio via Resend (`publiai@daludi.com.br`); convite/reset validados (entrega + link `/#/definir-senha`). Antecipa parte do `E7`; isolamento real por empresa continua no E7.
- Modulo Financeiro impecavel (ADR-0040, 2026-06-23) EM PRODUCAO (validado 2026-07-02): caixa (liberado/a liberar), lucro+margem, breakdown de taxas, evolucao temporal, comparativo de periodo, periodo personalizado, export CSV e notificacao Telegram de liberacao. Migration aplicada, edge `notificar-liberacao` deployada e schedule QStash diario ativo.
- Marca manual de saque no Financeiro (ADR-0053, 2026-07-02) EM PRODUCAO: terceiro estado `sacado` no `Financeiro > Detalhe do liquido`, marcado pelo operador via selecao (checkbox) + acoes `Registrar saque`/`Desfazer saque` e filtro `Sacados`. Campos `sacado_em`/`sacado_por` em `ml_vendas`, escrita so via RPCs `security definer` estreitas (elegibilidade tambem no UPDATE). Migration `20260702162832_ml_vendas_saque` aplicada, front deployado (Render). Sem tabela nova, sem historico de saque (YAGNI).
- Modulo Faturamento (ADR-0037, 2026-06-22) EM PRODUCAO (validado 2026-07-02): menu Faturamento (Vendas + Devolucoes + Perguntas c/ IA), webhooks ML (`ml-webhook` + topicos orders_v2/questions/claims/shipments no DevCenter) e schedule QStash horario para `reconciliar-faturamento` ativos.
- Lote #49 barbante (ADR-0051, 2026-07-01) resolvido em producao (validado 2026-07-02): 3 familias reprocessadas apos deploy do fix de tipo/categoria.
- **Financeiro do Mercado Pago pela conexao OAuth do ML (ADR-0093, EM PRODUCAO 2026-07-26):** o ADR-0031 afirmava que a API do MP exigia token proprio, distinto do OAuth do ML — afirmacao sem spike registrado. Testado na conta real (AVILBV): o access_token da conexao `mercado_livre` responde 200 em `/users/me` e `/v1/payments/search`, com visao completa da conta. Logo nao ha "conexao do Mercado Pago": o financeiro passa a usar a conexao que cada org ja tem, com refresh automatico. Morreram o fallback global `MP_ACCESS_TOKEN`/`MP_FALLBACK_ORG_ID` (que estava a um `if` de vazar a conta da Avil entre tenants), a RPC `get_mp_token`, a coluna `configuracoes.mp_access_token_secret_id` e o caminho morto do MP ao vivo (edge `resumo-financeiro`, que seguia deployada v14 sem call site, `src/lib/financeiro.ts`, `useResumoFinanceiro`). Dois bugs financeiros silenciosos corrigidos junto: (a) `upsertVenda` regravava a linha inteira, entao falha de leitura do MP apagava `estorno`/`money_release_date` ja corretos (guard `preservarDadosMP`); (b) o try/catch interno engolia o erro e o `sync-devolucao` respondia 200, matando o retry do QStash num worker que existe para capturar estorno que chega semanas depois (agora `Map | null` + 502). Performance: workers de evento buscam os pagamentos por id em vez de varrer 120 dias — de ate 40 requisicoes ao MP por pedido para 1-2. Validado 3x em producao com sync real (QStash DELIVERED 200) e 1:1 na tela com browser-use: todos os numeros identicos antes/depois. Revisao adversarial em 4 rodadas (plano reprovado 2x); score final independente 92/100.
- Liquido economico correto em producao (ADR-0042, 2026-06-25): o `net_received_amount` do MP era inconsistente (cross-docking desconta frete cheio e ignora comissao; pack desconta comissao e ignora frete), gerando markup falso. Liquido passa a ser `bruto - comissao - frete real` de fontes autoritativas (`sale_fee` + `senders[].cost`), com rateio de pack net-independente. Faturamento e Financeiro batem (fonte unica `ml_vendas`). DB reconciliado (46 pedidos), 4 edges + front deployados, validado com browser-use. O caminho do MP ao vivo (`lib/financeiro.ts`, `useResumoFinanceiro`, edge `resumo-financeiro`) ficou OBSOLETO nesse momento, mas so foi removido em 2026-07-26 pelo ADR-0093 — ate la seguiu no repo (e a edge seguiu deployada, ACTIVE v14) como codigo morto sem call site no frontend (a tela usa `ml_vendas`).
- Re-ancora de preco no piso dos MercadoLideres (ADR-0065, 2026-07-08) EM PRODUCAO: no CREATE, quando o preco competitivo (`menor_preco × (1 − desconto%)`) da prejuizo (liquido Classico < custo), a base do preco troca para o preco do MercadoLider com mais vendas entre as ofertas (desempate: menor preco entre os empatados) — nunca sobe acima desse concorrente real, nunca faz gross-up, 🔴 continua 🔴 quando mesmo a ancora da prejuizo. Decisao familia-level (pior caso), sinalizada por `familias.preco_reancorado_lider` + selo "COMPETITIVO · ancora lider" na Revisao. Gated por toggle `reancora_lider_ativa` por org (default false, reversivel sem deploy).
- Fix fiscal no Financeiro > Detalhe do liquido (ADR-0066, 2026-07-09) EM PRODUCAO: "Liquido" nessa tela deixa de descontar imposto (soma o imposto de volta antes de exibir, bate 1:1 com o banner "Liquido total" e com o valor recebido no Mercado Pago); "Markup" continua liquido de imposto, igual as demais telas. Escopo restrito a essa tela (Faturamento → Vendas e Publicados nao mudam). Follow-up no mesmo par de dias: fix do markup do Faturamento que divergia do Dashboard/Publicados/Financeiro (commit `b5ecbc4`, 2026-07-09).
- **Menus multi-marketplace** (spec 2026-07-14, EM PRODUCAO 2026-07-15): UI pronta para os 5 marketplaces do roadmap (Mercado Livre ativo; Shopee/Magalu/Amazon/Casas Bahia vitrine "em breve"). Registry unico no frontend (`src/lib/canais.ts`) + habilitacao por org no banco (`organizations.canais_habilitados`, migration `20260715014055_menus_multicanal`); canal ativo global (`?canal=` + sessao) com `CanalTabs`/`CanalBadge` em Dashboard/Publicados/Faturamento/Financeiro; menu e tela `/canais` (OAuth do ML migrado de Configuracoes); Revisao com seletor registry-driven + pre-validacao de titulo por canal; editor de canais por org no `/admin` (edge `usuarios`, action `set_canais_org`); chips de liquido por canal no Dashboard (mesmo rateio de frete do headline, ADR-0042). Com 1 canal, **nenhum numero de nenhuma tela muda** — so aparecem as tabs e a vitrine. Validado local (browser contra prod + banco `db reset`) e aprovado pelo Diego; migration + edge `usuarios` em producao; deploy do frontend confirmado `live` no Render (commit `6c15257`). Achado no proprio deploy: 1o redeploy da `usuarios` usou por engano `--no-verify-jwt` (destrancava o endpoint admin-only) — corrigido no ato, confirmado `401` sem token. Follow-ups nao-bloqueantes (ficam para o E5): `canal` no `select` de `buscarVendas`; titulo do dialog de publicacao ainda fixo em "Mercado Livre"; sub-abas do Faturamento sem parametro canal.
- **Notificacao in-app** (ADR-0085, EM PRODUCAO 2026-07-21): espelho no app de todo alerta que ja sai por Telegram — nova tabela `notificacoes` escrita pelo mesmo ponto unico `notificarCategoria` (`_shared/notificacoes/config.ts`), zero mudanca nos 8 call-sites existentes (`vincular-catalogo`, `monitorar-moderados`, `notificar-liberacao`, `reconciliar-faturamento`, `sync-devolucao`, `sync-mensagem`, `sync-pergunta`, `sync-venda`). Sino no topbar (`useNotificacoes`, `staleTime` 60s, sem realtime) com badge de nao lidas; RPC `marcar_notificacoes_lidas`. RLS `select own`; escrita so via service role (best-effort, nao derruba o envio por Telegram). Migration `20260721094323_notificacoes_in_app` aplicada, as 8 edge functions redeployadas e frontend confirmado `live` no Render.
- **Preco por variacao + split por faixa** (ADR-0078, 2026-07-17) EM PRODUCAO: o ML passou a rejeitar publicacao de familias com preco divergente entre variacoes (`Found different prices in variations`) — incidente real em producao (PAI 02841240/02841290). Fase 1 (badge "preco alterado" + escolha "Atualizar tudo x Somente estoque" no UPDATE) e Fase 2 (motor de split por faixa de preco + UI) entregues via subagent-driven-development. Backend: `particionarPorPreco`/`decidirSplit` roteiam familia com preco divergente pro worker `publicar-split-ml` (reescrito pra particionar por faixa de preco, ancoragem preservada — cor ja publicada nunca migra de anuncio em silencio); guards LOUD de uniformidade em `publish-familia-ml`/`update-familia-ml` bloqueiam preco divergente sem split (nunca silencioso). UI: editar preco de 1 cor abre prompt "aplicar as demais?" (Sim replica classico, Nao cria divergencia de proposito); `ConfigGruposPreco` substitui o bloqueio antigo por config de desconto/atacado por faixa (grava `false`/`[]` explicito, nunca `null`); badge "preco alterado" passou a ser por variacao; aviso LOUD no dialogo de publicacao quando a selecao exigiria dividir um anuncio ja publicado. Validado com dados reais em producao: as 2 familias do incidente reincluidas e republicadas de fato (PAI 02841240 -> 3 anuncios, PAI 02841290 -> 2 anuncios, ancoragem preservada, sem erro) e UI validada pelo Diego (dev server, passo a passo guiado). Follow-up corrigido no mesmo dia: `update-familia-ml` tinha o mesmo bug de "limpar atacado bloqueado sem preco-base conhecido" ja corrigido no `publicar-split-ml` — mesmo padrao aplicado, revisado, mergeado e deployado. **Errata (2026-09-16):** a config de desconto por faixa citada acima saiu do produto — ver ADR-0162; atacado por faixa segue exatamente como descrito.
- **CREATE divergente em categoria User Products vai para a saga UP** (emenda ADR-0160, 2026-11-09; divida no 9 resolvida): familia nova com cores a precos diferentes em categoria `user_products` (ex.: MLB277368) caia no split e falhava com "Categoria ... exige item plano (User Products)". `publicar-familias` agora le o cache `ml_formato_publicacao` no CREATE e roteia para `publish` (saga UP, preco por cor); `publicar-split-ml` reenfileira no `publish` por pre-check do cache ou ao receber `FORMATO_INCOMPATIVEL` (semeia o cache, sem retry). Estado misto e >100 cores em categoria UP dao erro explicito. Pendente: deploy de `publicar-familias` e `publicar-split-ml`.
- **Publicacao em User Products com N itens por familia (multi-cor)** (ADR-0088, 2026-07-22/23) EM PRODUCAO: categorias do ML que exigem "item plano" (ADR-0084/0087) e tem >1 cor nao aceitam o array `variations` — cada cor vira um item tecnico separado, linkado por `family_id`/`family_name`, que o ML agrega numa unica pagina com seletor de cor. **Fase 1** (2026-07-22): saga `user-products/publicar-grupo.ts` (reserva por `(anuncio_externo_id, sku)`, busca de item orfao real via `GET /users/{seller}/items/search?sku=`, criar-pausado -> confirmar -> ativar, funcao total `agregarEstado` dos 10 casos da ADR) + integracao em `publish-familia-ml`; 3 consumidores adaptados (`metricas-vendas`, `monitorar-moderados`, `status-publicados`); guarda minima em `remover-publicado`. Validado com familia real de 9 cores (PAI `03103331`, `MLB419782`) — 9 itens ML criados, mesmo `family_id`, confirmados na pagina real do produto. **Fase 2** (2026-07-23): vinculacao de catalogo (ADR-0021) por item; UPDATE por item filho + mini-saga de mudanca de composicao (`atualizar-composicao.ts`/`atualizar-familia-up.ts`) para adicionar/retirar cor de familia ja publicada (grava `skus_esperados`+`mudando_composicao=true` ANTES de mutar remoto, confirma sempre por `GET`); fix do gate de publicabilidade do frontend (`casadaNoMl`), achado travando qualquer UPDATE de familia UP na tela de Revisao. Todas as fases passaram por revisao adversarial (Codex, multiplas rodadas) antes do deploy. Validado end-to-end em producao real (Playwright): adicionar cor de teste -> bateu um caso real de `family_id` divergente, isolado corretamente pela mini-saga (9 cores reais intocadas) -> remover cor de teste com sucesso. **5 pendencias resolvidas e deployadas em producao (2026-07-24):** reconciliador de convergencia automatizado (`reconciliar-convergencia-up`, schedule QStash `*/15 * * * *` + claim atomico), reconciliador de backfill (`reconciliar-user-products`, itens planos pre-ADR-0088), sincronizacao de descricao no UPDATE UP recalculando lista de cores (`descricao_status`/`descricao_erro`), guarda completa de remocao UP (pausar N filhos + confirmar GET antes de deletar), fix de realtime na tela de Revisao. Cada item de backend aprovado pelo Codex apos 3-4 rodadas de revisao adversarial; suite inteira (241 arquivos/2017 testes) verde, `deno check`/lint limpos; migrations aplicadas + 12 functions redeployadas (blast radius recalculado via `deno info`, versoes confirmadas +1). **Achado a parte, tambem corrigido:** `reconciliar-faturamento` (ADR-0037) nunca teve schedule QStash desde a criacao (~1 mes rodando zero vezes) — schedule `0 * * * *` criado junto. Ver `docs/decisions/0088-publicacao-user-products-multi-item.md` e `docs/TASKS.md`.
- **UPDATE de familia migrada pelo ML para User Products** (ADR-0104, EM PRODUCAO 2026-08-04/05): o ML migra categorias para UP **sozinho e gradualmente**, em anuncios ja publicados. Duas lacunas fechadas antes de a migracao alcancar as familias multi-cor. **(1) Bug latente ja existente:** no caminho UP, `somente estoque` **mudava a composicao do anuncio** — a composicao vinha da planilha, entao cor ausente virava "retirada" e o item era **pausado no ML** numa reposicao pura; o Legacy nunca fez isso (`montarVariacoesUpdate` mapeia sobre as variacoes VIVAS do `GET`, `novo ?? a.available_quantity`, preservando a cor omitida) e isso contradizia o texto do ADR-0089 ("nao pausa nada automaticamente no ML"); guard dentro de `atualizarComposicao` (`somenteEstoque` -> `paraRetirar`/`paraAdicionar` vazios, sem reescrever `skus_esperados`, sem ligar `mudando_composicao`), cobrindo qualquer caller futuro. Composicao virou exclusiva de "Atualizar tudo". **(2) A ponte que faltava:** o roteamento UP do UPDATE lia estado LOCAL (linhas em `anuncios_externos_itens`), que uma familia migrada nunca teve -> caia no Legacy -> o conector lancava 400 "Reponha manualmente no painel", por familia, em cada lote; agora o conector detecta pelo `GET` ao vivo (`variations: []` + `family_name`) e devolve **`MIGRADO_PARA_UP`** tipado (simetrico ao `FORMATO_INCOMPATIVEL` do CREATE, ADR-0088 §3; **zero `GET` extra** — reusa o que ja fazia), e `update-familia-ml` roda `adotar-familia-migrada.ts`: busca cada SKU **ja publicado** por `seller_custom_field`, valida por multiget (seller, `family_id`, `user_product_id`, nao-Legacy, status conhecido) e exige **todos sob um unico `family_id`** — qualquer desvio aborta a adocao INTEIRA com as contagens observadas (400 definitivo). **So leitura remota** (o contrato `PortasAdocao` nao expoe escrita no ML); a gravacao e a RPC `adotar_familia_migrada_up` (raiz + N filhos + `variacoes.ml_variation_id` nulado + `familias.ml_item_id` re-apontado por regra deterministica, 1 transacao). Efeito colateral bem-vindo: "cor nova em item plano" (fora de escopo do ADR-0084) passa a funcionar. **A forma exata da migracao era hipotese validada em RUNTIME**, nao em desenho — e a hipotese estava ERRADA; ver ADR-0105 abaixo. **Limite conhecido (ADR-0104 §2):** a adocao captura as cores DA PLANILHA do lote; irmaos fora dela ficam sem linha filha e suas vendas nao sao atribuidas a familia ate um lote futuro incluir a cor (unico ponto em que o UP fica atras do Legacy). 29 testes novos (principais em RED-GREEN), 2498 testes verdes, `supabase db lint` sem erros de schema, migration aplicada + 15 functions redeployadas (blast radius via `deno info`, +1 confirmado, `verify_jwt` preservado).
- **Re-vinculo de familia DISSOLVIDA pelo ML em User Products** (ADR-0105, EM PRODUCAO 2026-08-06): a primeira migracao real chegou (lote #45, `PAI 02186551`, anuncio fechado em 21/07) e **a forma nao e a que o ADR-0104 supos**. O ML **nao converte** o item: ele **fecha** o anuncio Legacy (`status: closed`, `sub_status: []` VAZIO, sem `family_id`/`family_name`/`user_product_id`/`parent_item_id`) e cria N itens novos sob um `family_id`, **todos sem `seller_custom_field`** — e **nenhum ponteiro** liga o velho ao novo. Consequencia dupla no codigo de entao: o guard de anuncio morto disparava ANTES de qualquer deteccao de UP (o operador via "republique o produto") e, mesmo se nao disparasse, a busca por SKU do ADR-0104 acharia **0 de 17** irmaos. **Correcao:** `status` terminal **sem** `sub_status` de remocao passa a virar `MIGRADO_PARA_UP` carregando titulo, categoria e o mapa `SKU -> COR` lido das variacoes do item morto (`deleted`/`forbidden` continuam falhando na hora, sem gastar busca); `_shared/ml/descobrir-familia-up.ts` localiza a familia por `?q=<titulo>` (fail-closed: um unico `family_id` entre candidatos do mesmo seller/categoria, sem `variations`; paginacao nao coberta aborta) e a enumera pela fonte autoritativa `?family_id=`; o casamento e por **`COLOR.value_name`**, com os DOIS lados vindo de dados autorais do ML — `variacoes.cor` do nosso banco **nunca** entra (o ML nao normaliza: `'Rosa Bebe - 510'` ao lado de `'Cru 100'`). A adocao do ADR-0104 e **reusada inteira** (tudo-ou-nada, validacoes, RPC): so a porta `buscarPorSku` muda. A RPC passou a receber `p_ml_item_id_antigo` e re-aponta **todas** as familias do `codigo_pai` que apontavam para o item dissolvido (ha uma familia por lote) — **e o `ml_permalink` junto com o `ml_item_id`** (§5.1, achado em producao: todo link "ver anuncio" da UI sai desses campos, entao re-apontar so o id levava o operador ao anuncio finalizado; migration com backfill generico e idempotente). `atualizarEstoque` (push rapido) ganhou o guard de anuncio morto que nunca teve. **Validado ponta a ponta em producao:** 17 filhos sob o `family_id` unico, `skus_esperados` de 17, `ml_variation_id` nulado nas duas familias, estoque conferido 1:1 contra a API do ML nos 17 SKUs. **Limites conhecidos:** o push rapido de estoque **nao** re-vincula sozinho (exige uma passada de UPDATE, §6); familia **dividida** (split, ADR-0048) **nao** e re-vinculada — o conector e compartilhado, entao `publicar-split-ml` recebe o mesmo sinal mas nao sabe adotar, e devolve a mensagem original do guard mais a ressalva (`mensagemDissolvidoSemRevinculo`, §7); nao sabemos a forma que o ML da a um produto dividido ao dissolve-lo, e este ADR decidiu nao supor (3 familias divididas em producao hoje). Ver `docs/decisions/0105-revinculo-de-familia-dissolvida-pelo-ml-em-user-products.md`.
- **Atualizacao rapida de estoque** (ADR-0089, EM PRODUCAO 2026-07-24): atalho de 1-clique em
  `Progresso.tsx` que publica automaticamente o estoque de familias `UPDATE` sem nenhuma
  pendencia (nunca `CREATE`, nunca cor nova mesmo completa, preco sempre ignorado via
  `somenteEstoqueGlobal`) — elimina a selecao manual familia a familia na Revisao pra reposicoes
  puras de estoque. `/relatorio/{loteId}` ganhou secao de variacoes/familias que zeraram estoque
  na rodada. 100% frontend (zero migration/edge nova), 24 testes novos (`src/lib/estoque-rapido.ts`).
  Plano revisado adversarialmente pelo Fable 5 antes de codar (achou e evitou 1 furo real: cor
  nova completa nao podia entrar no atalho) e revisado com `/code-review-fable5` depois de pronto
  (88/100, 2 achados medios corrigidos no mesmo dia). Merge direto pra `main` (`3906a2a`), sem PR.
- **E6b Bloco A — Estoque unico cross-canal** (ADR-0094, EM PRODUCAO 2026-07-29): ate aqui o
  estoque so fluia numa direcao (PubliAI -> ML na publicacao) — venda no ML nao baixava o saldo
  local, risco de oversell assim que um produto vive em mais de um canal. Ledger imutavel e
  idempotente `estoque_movimentos` (migration `20260729084329_e6b_estoque_movimentos.sql`) +
  3 RPCs `security definer` (`baixar_estoque`/`estornar_estoque`/`registrar_entrada`,
  service_role-only) + trigger que bloqueia escrita direta em `variacoes.estoque`. Toda venda paga
  (`pedido.status === 'paid'`, nao o gancho one-shot `novaPaga`) baixa o estoque atomicamente e
  enfileira push **absoluto** (nunca delta) na fila serial `estoque-{orgId}` para todos os canais
  publicados exceto o de origem; cancelamento pre-despacho repoe (D-7); devolucao **nao e tocada**.
  Reconciliacao diaria (`reconciliar-estoque`, schedule QStash `30 12 * * *`,
  `scd_5WETvRdUHQr7pzKqgv4Pg4QrFNgA`) e rede de seguranca do push, nao do webhook — so re-empurra
  produto com movimento no ledger. 2 edge functions novas (`sincronizar-estoque` v1,
  `reconciliar-estoque` v1, ambas `verify_jwt=false`) + `sync-venda` redeployada v50. Suite de
  testes 2181 -> 2215. Frontend (secao "Movimentos de estoque" no expandir de Publicados)
  mergeado e no ar (deploy `823843e9` no Render); suite `verificar-isolamento-tenant.ts` rodada
  contra producao com 54 assercoes passando.
- **E6b Bloco B — Cadastro manual + entrada de mercadoria** (ADR-0094, EM PRODUCAO 2026-07-29): modulo pago `estoque` ligado por org pelo super-admin
  (`organizations.modulos_habilitados` + action `set_modulos_org` no `/admin`), edges
  `cadastrar-produto` e `entrada-estoque` (`verify_jwt=true`, gate de modulo com 403), tela
  `/estoque` (saldo por produto, entrada, ledger, canais publicados), formulario de cadastro
  multi-variacao com fotos, `lotes.origem` + chip Planilha/Cadastro manual no LoteCard.
  Migration `20260729124711_e6b_origem_lote_e_modulos.sql` aplicada em producao (todos os lotes
  historicos ficaram `origem='planilha'`; as 2 orgs com `modulos_habilitados` vazio = impacto
  zero). 6 edge functions deployadas: `cadastrar-produto` v1 e `entrada-estoque` v1 (ambas
  `verify_jwt=true`), `usuarios` v22, `publish-familia-ml` v82, `update-familia-ml` v69,
  `publicar-split-ml` v47. Frontend `live` no Render (deploy `2d94b4e9`), CI verde. Suite
  2215 -> 2255. Corrigido de quebra um defeito **pre-existente que valia tambem para planilha**:
  `talvezFinalizarLote` fechava o lote como `concluido` com familia ainda `pendente` (as TRES
  copias viraram uma em `_shared/lote/finalizar.ts`).
  **Ordem de deploy usada (obrigatoria):** `db push` -> `functions deploy` -> merge na main. O
  frontend chama `modulos_habilitados_da_org` dentro do MenuGuard e o Render auto-deploya no
  push, entao inverter a ordem deixaria toda org na tela de carregando.
  **E2E manual concluido 2026-07-29** (via Playwright CLI, org DSA ao vivo): cadastro, IA rodando,
  D-1.1 (mesmo lote), 409 de duplicata e ledger todos confirmados; parado antes do publish real no
  ML (decisao do Diego). Achou e corrigiu **4 bugs de UI** (2 rodadas, deploy `7efb89a`): dialog de
  cadastro cortado por classe Tailwind sem prefixo `sm:` + `min-w-0` faltando no grid + largura
  insuficiente pra tabela de 10 colunas (`sm:max-w-4xl` -> `sm:max-w-5xl`); e GTIN/dimensoes/
  descricao capturados no cadastro mas ausentes da tela `/estoque` (adicionados). Suite 2255 -> 2256.
  Ver `docs/TASKS.md` para o detalhe tecnico completo.
- **Redesenho da tela `/estoque` EM PRODUCAO (2026-08-02, PR #56):** o `sm:max-w-5xl` acima
  aliviou o corte da tabela de variacoes, mas nao eliminou a causa — `<table>` aninhada dentro
  de `<TableCell>` continuava forcando scroll horizontal estrutural em telas estreitas, tanto no
  cadastro quanto na listagem (e em `/publicados`, que compartilha `MovimentosEstoque`). Listagem
  e cadastro viraram cards (nenhuma `<table>` no caminho); busca passou a achar GTIN/fornecedor;
  filtro "nao publicado" corrigido para derivar de `familias.ml_item_id` (fonte canonica) em vez
  de so `anuncios_externos` (espelho que pode ficar furado sem erro). Duas rodadas de revisao
  (12 tasks TDD + `code-review-fable5` independente) corrigiram 1 bug financeiro real herdado
  desta mesma tela: parsing de milhar pt-BR (`"1.234"` gravava `R$ 1,23`) em campo de
  preco/custo — `parseNumeroPtBr` em `src/lib/formato.ts`, o mesmo bug segue aberto em
  `src/components/variacao-card.tsx` (`/publicados`), fora do escopo desta entrega. 10/10
  checagens reais de scroll horizontal via Playwright. Ver `docs/TASKS.md`.

## Entregas de agosto de 2026 (04 a 11/08) — todas em produção

Sem épico numerado: correções e decisões que consolidaram a apuração financeira e tornaram o
módulo de estoque operável. Ordem cronológica.

- **Produto gravado na organização errada — corrigido e blindado (2026-08-04).** Não foi vazamento
  de leitura por RLS: uma **gravação SQL administrativa direta** criou na DSA uma segunda árvore de
  lote/família/variações baseada num produto da Avil, contornando o fluxo oficial e o ledger. A
  árvore indevida foi removida com assertions transacionais e readback cruzado (a família legítima
  da Avil preservada), o PAT usado na intervenção foi rotacionado e revogado, e a migration
  `20260804113000_guard_manual_product_direct_writes.sql` passou a tornar `lotes.org_id`/`origem`
  imutáveis, validar a cadeia de `org_id`, recusar cadastro manual sem código de 8 dígitos e
  bloquear escrita de estoque fora das RPCs auditadas (que pertencem ao role `estoque_rpc_executor`,
  `NOLOGIN`, sem `BYPASSRLS`).
- **Viabilidade usava preço padrão em vez da promoção vigente (2026-08-04).** Reproduzido com o GTIN
  `4005800220012`: a API interna mostrava R$ 65,61 enquanto o ML vendia por R$ 45,19.
  `_shared/ml/concorrencia.ts` consumia o campo legado `price` de `/products/{id}/items`; cada
  oferta passa a consultar `/items/{id}/sale_price?context=channel_marketplace`, com o preço
  anterior como fallback e cache de GTIN versionado para `v2`.
- **Devolução conta no período em que o dinheiro saiu** (ADR-0106, 2026-08-06). O filtro usava
  `aberto_em` (abertura do claim): o claim 5552400113 abriu em 31/07 e só foi reembolsado em 03/08,
  então contava em julho e agosto — o mês que perdeu o dinheiro — não via nada. Passa a usar
  `claim.resolution.date_created`, na coluna nova `ml_devolucoes.fechado_em` (migration
  `20260806151323`, com backfill a partir do `raw` já guardado), conferida contra
  `ml_vendas.raw->payments[].date_last_modified` em 5 devoluções reais (Δ de 2 a 64 segundos).
  Junto: devolução **fechada** deixou de ser contada como aberta no card "Precisa de atenção" — o ML
  continua devolvendo `available_actions` em claim já finalizado e reembolsado. O critério de
  "concluída" (`type = 'returns'` **e** `return_status_money = 'refunded'`) não mudou.
- **Catálogo do ML: item plano destravado, e um anúncio cancelado por moderação (2026-08-06).**
  Item plano nunca vinculava ao catálogo (pendente eterno); a causa real do 400 do opt-in passou a
  ser registrada em `catalog_erro`, e `CATALOG_PRODUCT_ID_NULL`/`PRODUCT_INACTIVE` e kit legítimo
  passaram a ser aceitos. **Incidente na mesma frente:** mirar a ficha de outro domínio levou o ML a
  re-moderar e **cancelar o anúncio do Aquaphor por propriedade intelectual** — o guard agora nunca
  mira ficha de outro domínio. Reforça a regra: nenhuma escrita direta em anúncio publicado fora do
  fluxo do app, nem em diagnóstico.
- **Perguntas e Dashboard (2026-08-06).** Resposta dada no ML volta para o app por **webhook**, não
  só na reconciliação; a notificação do Telegram passou a linkar a caixa de perguntas (não o
  anúncio) e a mostrar quem perguntou; o rótulo do comparativo "Hoje" virou "vs. ontem até agora"; e
  o cabeçalho de seção da descrição ganhou linha em branco no envio ao ML (saía "tudo junto").
- **`ORIGEM` obrigatória e explícita na planilha** (ADR-0107, 2026-08-07). Parâmetro fiscal nunca
  defaulta em silêncio: vazio ou typo **aborta o lote**. Case-insensitive no caminho todo, com
  espelho no cliente; as 9 famílias com origem errada foram corrigidas e a query de export ajustada
  para os próximos lotes.
- **Com variação duplicada, vence o custo mais recente** (ADR-0108, 2026-08-07). O desempate era
  pelo **maior** custo desde 2026-06-23 (sem ADR), então uma redução de custo nunca aparecia
  enquanto a linha antiga existisse. Caso real: COLA EM BASTÃO (`02841037`) existia em 3 famílias
  com **todas as chaves idênticas**, exibindo R$ 34,24 no lugar de R$ 31,71. Passa a vencer a linha
  mais recente por `atualizado_em`. Varredura na org: **309 códigos** com custo inflado, todos com
  markup subestimado.
- **Custo congelado no instante da venda** (ADR-0109, 2026-08-07). O markup de uma venda passada
  mudava sozinho — 307 dos 1164 itens vendidos exibiam custo diferente do que vigorava na data da
  própria venda. O custo passa a ser copiado para a satélite `venda_item_custo` no primeiro sync
  (insert-once, `unique nulls not distinct`), com trigger `BEFORE UPDATE` que faz qualquer alteração
  de `custo_unitario` **falhar**. Satélite e não coluna porque `_shared/faturamento/io.ts` **apaga e
  reinsere** os itens a cada sync do pedido. O congelamento mora dentro de `upsertVenda`, com o
  resolver como campo **obrigatório** de `opts` — o TypeScript quebra a compilação de qualquer um
  dos 4 callers que esqueça. Backfill pelo lote mais recente anterior à venda (`fonte = 'backfill'`,
  aproximação assumida). **Comissão e frete continuam dinâmicos.** O imposto da venda deixa de ser reescrito por uma alíquota nova: a leitura usa a vigência da data (ADR-0208).
- **Faturamento — paginação, alíquota exibida e Viabilidade acionável (2026-08-08).** Perguntas e
  Mensagens ganharam abas de status e busca paginada (paginação clampada, erro tratado); o
  percentual do imposto passou a aparecer ao lado do valor no detalhe do pedido (só no desktop) e vem
  do **resolver**, não do imposto arredondado; e a tela de Viabilidade ganhou botão **Cadastrar** na
  linha, com o cadastro pré-preenchido pela descrição do catálogo do ML — a foto fica de fora e o
  preço **não** é pré-preenchido (causaria gross-up duplo). A Viabilidade vira porta de entrada do
  pipeline.
- **Ajustar/zerar estoque pelo PubliAI** (ADR-0110, 2026-08-11). Não existia como reduzir saldo fora
  de uma venda, e o operador zerava a cor direto no ML — onde não funciona: o push é absoluto e
  `reconciliar-estoque` (`30 12 * * *`) restaura o número local em até 24h (confirmado com três
  anúncios Helanca Light voltando a vender). Motivo `ajuste` no ledger (migration `20260811201026`),
  RPC `ajustar_estoque` e edge `ajustar-estoque` **admin-only**, com `ref` por item
  (`ajuste:{ref}:{codigo}` — ref compartilhada faria o "Zerar tudo" aplicar só a primeira cor
  devolvendo sucesso). **Só reduz ou zera:** aumentar continua sendo Entrada, que exige custo e
  alimenta markup/preço. Vira regra operacional: **nunca editar estoque direto no canal**.
  - **Falha de segurança encontrada e fechada no próprio deploy (migration `20260811203500`).** O
    `revoke`/`grant` rodava **depois** do `alter owner`, então o executor não era grantor válido e
    ambos viraram **no-op com WARNING, não erro** (o `db push` não abre transação). A função ficou
    com `EXECUTE` para `PUBLIC`, `anon` e `authenticated`; como é `security definer` e recebe
    `p_org` por parâmetro, qualquer usuário autenticado poderia zerar estoque de **qualquer
    organização** via PostgREST. Verificado após o fix: `POST /rest/v1/rpc/ajustar_estoque` com JWT
    de usuário devolve `42501 permission denied`.
  - **Propagação ao ML provada ponta a ponta**, e com uma lição: a primeira tentativa deu
    `DELIVERED 200` no QStash sem o ML mudar — o anúncio estava moderado/forbidden e recusou o PUT
    com 400. `sincronizar-estoque` devolve 200 mesmo em falha definitiva, então **fila entregue não
    é prova de canal atualizado**. Repetido no `MLB5040504553` (saudável): 0 → 11 no ML.
- **Repor estoque reativa o anúncio pausado** (ADR-0111, 2026-08-11). O ML só desfaz sozinho a pausa
  que **ele mesmo** aplicou por falta de estoque; pausa do vendedor fica de pé mesmo com o saldo já
  no canal. Um push de **reposição** com saldo > 0 passa a ler o status ao vivo depois do push e
  devolver `pausado` → `ativo`. A intenção vem do **sinal da quantidade** no ledger (entrada e
  estorno reativam; venda e ajuste não), a reconciliação diária **não** reativa (senão um anúncio
  pausado à mão voltaria ao ar sem reposição), e `moderado`/`encerrado`/`inativo`/`indisponivel` são
  intocados. Idempotente por leitura. 10 testes novos, RED confirmado.
- **Alíquota interna por UF da empresa** (ADR-0112, 2026-08-11). A AVIL é de PE e paga **1%** ao
  vender para cliente do próprio estado; com só as alíquotas por origem (8%/16%), toda venda
  intraestadual saía com imposto 8×/16× maior, derrubando líquido, lucro e markup.
  `configuracoes.uf_empresa` + `aliquota_interna_pct` (migration `20260812004735`, nullable, sem
  default, CHECK de coerência), com **trava LOUD de meia-configuração** e `AliquotaResolver`
  recebendo a UF em parâmetro **obrigatório** (opcional deixaria um call site esquecido devolvendo a
  alíquota por origem em silêncio, num caminho financeiro). Recálculo retroativo sai de graça —
  imposto e markup são derivados na leitura, não persistidos; só **1 pedido em 1389** está sem
  `ml_vendas.uf`. Validado no pedido `2000017819569754` (entrega em PE): imposto R$ 0,85 e markup
  +40%, contra R$ 6,78 e +26% com o parâmetro desligado. Ligado na org **Avil** (72 pedidos
  históricos em PE); DSA segue sem o parâmetro. **Escopo: só apuração pós-venda** — preço sugerido e
  gross-up continuam na origem, porque o anúncio tem preço único para o país.
- **Venda não baixava estoque de produto cadastrado por outro membro da org (2026-08-11).**
  12 unidades do NIVEA (org DSA) venderam em 10 pedidos pagos e o saldo continuou 12.
  `carregarCatalogo` filtrava `familias`/`variacoes` por **`user_id`** — o `criado_por` da conexão
  do canal, resíduo pré-multi-tenancy —, então o produto ficava fora do catálogo com
  `is_publiai = false` e sem código; e `selecionarBaixas` descartava item sem código **em silêncio**
  (o motivo `venda_sku_nao_encontrado` já existia no ledger e tinha **0 linhas em todo o banco** — a
  tabela vazia era o sintoma). Agora filtra por `org_id` (com fallback para `user_id` só sem conexão
  para resolver a org), venda paga sem SKU vira movimento informativo mais notificação, e o
  `seller_custom_field` entra como último recurso — **sem** promover o item a `is_publiai`. Alcance
  medido: Avil **0 de 297** famílias, DSA **2 de 6**. Os 10 pedidos foram re-enfileirados e a baixa
  rodou de verdade (12 → 0, o ML pausou o anúncio sozinho): nenhum ajuste manual, histórico com a
  causa certa. 8 functions redeployadas.
- **Cor, foto e código do item vendido (2026-08-11).** Três correções do mesmo padrão — chave
  disputada por valores diferentes é **anulada** em vez de chutar: a coluna "Cor" estava vazia em
  184 de 1350 itens (item plano vende sem variação, e o ML só manda `variation_attributes` quando há
  variação — corrigido na **leitura**, sem re-sync); a miniatura mostrava a foto de outra cor (mapa
  por anúncio era first-wins); e o filho User Products gravava código/EAN de outra cor. O SKU do
  filho UP sobrepõe o chute da família nos três casos.
- **MLB do anúncio de catálogo entra no catálogo do faturamento** (ADR-0021, 2026-08-11).
  `carregarCatalogo` só conhecia `familias.ml_item_id`, mas o vínculo de catálogo cria um anúncio
  **separado** (`variacoes.catalog_listing_id`): a venda dele só era reconhecida pelo fallback de
  GTIN, e produto sem EAN ficaria sem código — logo, sem baixa de estoque. Sem dado errado hoje
  (nenhum SKU vinculado está sem GTIN: 288 na Avil, 4 na DSA).
- **Estoque — lista de movimentos e tela (2026-08-05 a 2026-08-11).** Ledger paginado com filtros
  (tipo, período, SKU) — antes mostrava só as vendas recentes, não as entradas; layout de operação
  revisado; botão "Ajustar" deixou de vazar para fora da tela (a coluna media `6.5rem` e os dois
  botões pediam `w-full` cada um); e o produto pai passou a exibir a foto do anúncio no ML quando
  não tem capa própria — na AVIL só **1 de 147** famílias tem `capa_storage_path`, mas **140 de
  147** têm `ml_picture_id`.

## Pulse v1 — radar de concorrência (ADR-0119, 2026-08-16) — EM PRODUÇÃO (org DSA)

Fora de épico numerado. Menu "Pulse" org-gated (mesmo padrão do módulo Estoque): coletor
server-side dual-mode (`pulse-coletar`, QStash schedule ou botão "Atualizar agora" escopado à org),
adicionar manualmente por link de catálogo/GTIN (`pulse-adicionar`), 4 tabelas novas
(`pulse_produtos`/`pulse_ofertas`/`pulse_vendedores`/`pulse_alertas`, migration
`20260816125057_pulse_v1.sql`) e UI (radar, detalhe com margem estimada + simulador de preço,
alertas com sino na categoria `pulse`, reprecificar que grava o preço e leva à Revisão — nenhuma
escrita nova no ML). Suíte verde 365 arquivos / 3218 testes, `pnpm lint` 0 erros. **Em produção desde 2026-08-16:**
migration aplicada, as 2 edge functions deployadas e os 2 schedules QStash criados (tier completo
`0 9 * * *`, tier quente `0 */6 * * *`). Módulo habilitado só na org **DSA**; a Avil ainda não vê o
menu, mas **já é coletada** — o histórico dela acumula desde o dia 1, como planejado. Primeira
coleta real: 222 produtos no radar, 267 vendedores, 31 com price-to-win, 0 ofertas da própria loja.
Code review em `.code-review-fable5/code-review-v1.md` (91/100, 3 achados corrigidos — o principal:
a lista de ofertas do catálogo inclui o nosso próprio anúncio e precisa ser filtrada por
`conta_externa_id`, senão o radar alerta contra si mesmo). Ver
`docs/decisions/0119-pulse-inteligencia-de-mercado-dirigida.md` (inclui errata: vendas por anúncio
de terceiro é 403 sempre na API do ML, ficou para o v2 via extensão) e `docs/TASKS.md`.

**Segunda revisão (2026-08-17, `.code-review-fable5/code-review-pulse-modulo-2026-08-17.md`,
72/100):** revisão integral
do módulo depois das Erratas 3–6. Nenhum achado crítico; 1 ALTA e 4 MÉDIA corrigidos e em produção.
O achado principal era uma contradição entre as próprias erratas do ADR — a Errata 6 mandava ler a
comissão "no preço praticado" mas usava o preço base do multiget, que a Errata 4 já havia
desqualificado; com promoção ativa a sobra exibida superestimava, e o rótulo "estimativa" não
disparava porque ancorava no campo errado. Resolvido pela **Errata 7**: consulta no preço efetivo,
coluna `comissao_preco` registrando o preço da leitura, e a âncora do rótulo corrigida nos dois
dialogs. Um achado do relatório foi **refutado** por medição — o PostgREST devolve `numeric` como
número JSON, não string, então não havia comparação lexicográfica de preço; o que sobrou foi um
comentário errado no código, corrigido. Suíte 367 arquivos / 3292 testes.

### Concorrentes relevantes no Pulse e na Viabilidade (spec `2026-08-20-concorrentes-relevantes-pulse-viabilidade-design.md`, ADR-0130) — EM PRODUÇÃO (org DSA, 2026-08-21)

Motivado pelo GTIN `7891025111825` (Aptamil Premium 1 800 g): 90 ofertas observadas, menor R$ 36,00
de um vendedor sem força comercial, alimentando Pulse e Viabilidade (comissão, imposto, frete,
líquido, semáforo). Nova camada de qualificação — mercado observado (tudo, sempre preservado para
auditoria) vs. mercado relevante (≥10 transações, visitas 30d ≠ 0 medido, reputação fora de
`1_red`/`2_orange`) — via classificador único compartilhado
(`_shared/concorrencia/qualificacao.ts`) consumido pelo Pulse **e** pela Viabilidade, sem cópia da
regra. Só o mercado relevante alimenta menor concorrente, posição, alertas (`gravarAlertasRelevantes`)
e o cálculo financeiro; o menor observado nunca é fallback. Viabilidade reaproveita snapshot do Pulse
(≤24h, mesma org/produto) ou busca reputação/visitas sob demanda com pool compartilhado de
concorrência 6 e dedupe por chave (retry-safe após rejeição). Sem relevante, a UI mostra
"Sem concorrente relevante" e travessão nos campos financeiros — nunca R$ 0,00. Cenário de
referência (Aptamil): R$ 36,00 observado, R$ 70,19 relevante, 28/90 ofertas relevantes.

Estado: 7 tarefas do plano concluídas e revisadas na branch `codex/brainstorm-pulse-qualificado`
(worktree `.worktrees/codex-brainstorm-pulse-qualificado`). Revisão final adversarial (diff completo
desde o merge-base com main) e QA visual em runtime real concluídas sem achado bloqueante — 1 fix de
hardening aplicado (`viabilidade-linha.tsx` tolera payload de mercado sem `observado` durante skew de
deploy). ADR própria: [ADR-0130](decisions/0130-concorrentes-relevantes-pulse-viabilidade.md).
`code-review-fable5` pré-deploy achou e corrigiu um segundo real: `full_relevantes` do Pulse era
hard-coded `false` — `_shared/pulse/parse.ts` nunca lia `shipping.logistic_type`, campo que o parser
da Viabilidade já lia do mesmo endpoint; migration adicional
`20260821151141_pulse_ofertas_full_logistica.sql` + parser/diff/margem corrigidos. Suíte focada
700/700, `tsc -b --force`, `deno check`/`check:functions`, `pnpm lint` (0 erros) e `git diff --check`
verdes.

**Deploy (2026-08-21):** migrations `20260821110914`/`20260821151141` aplicadas (`supabase db push`,
`db:check` alinhado), `pulse-coletar` (v21) e `analisar-viabilidade` (v53) deployadas com versão
conferida, branch mergeada fast-forward na `main` (CI verde `frontend`+`backend-lint`), branch e
worktree removidos, `main` local sincronizada.

**Validação em produção (2026-08-21, org DSA):** coleta Pulse real disparada via QStash publish
(`{"tier":"completo"}`) pós-deploy; `pulse_produtos.ultimo_snapshot_em` do Aptamil
(`MLB10512495`) atualizou ~40s depois. Query read-only na mesma qualificação
(`qualificarOferta`) contra os dados reais confirmou: **90 ofertas observadas, menor observado
R$ 36,00 (exato), menor relevante R$ 70,19 (exato)** — os dois números que motivaram a feature.
26/90 relevantes (spec original media 28/90 em 2026-08-20; drift de 1 dia em transações/visitas
reais de vendedores, não uma divergência de lógica — todos os snapshots de vendedor são do mesmo
dia da coleta). `full_ml` confirmado populando dado real (3 de 90 ofertas com FULL), provando o
fix do `code-review-fable5` em produção. Chamada autenticada ao `analisar-viabilidade` como
usuário real da org DSA não foi feita (sem credencial de login disponível para a sessão) — a
validação via SQL read-only sobre o mesmo snapshot fresco (<24h) que `resolverMercadoRelevante`
reaproveitaria é equivalente para o que importa (o número financeiro correto chega à Viabilidade),
mas não é literalmente clicar na tela. Ver
`docs/superpowers/plans/2026-08-20-concorrentes-relevantes-pulse-viabilidade.md`.

### Entregas pós 11/08 (até 24/08) — em produção, salvo onde indicado

- **Pulse — frete na margem via shipping_options/free (ADR-0119 Errata 11, 2026-08-22).** `pulse-coletar/processar.ts` passo 5b: coleta frete com `buscarFreteVendedor` paralelo à comissão, grava `ptw_custos.frete`; passo 5 não sobrescreve mais com null do PTW esparso. Teste `frete=0` válido. Docs: Errata 11 ADR-0119, `docs/how-to/usar-o-pulse.md`.
- **Sonar — busca por EAN: análise completa pela busca (ADR-0140, 2026-08-28).** A consulta por EAN deixou de ter caminho e view próprios: o código de barras vira termo de busca e percorre o mesmo pipeline da consulta por descrição (veredito, insights, pódio, vendas, visitas, filtros, simulador de margem). Escolha "grátis / com vendidos" removida — toda consulta por EAN é paga (~US$ 0,10, cache 7 dias). Medido: a busca via Apify devolve 20 dos 24 anúncios do EAN, contra 1 pelo lookup de catálogo, e alcança anúncios fora do catálogo. Revoga ADR-0136 D-6. Cruzamento com o catálogo da org mantido, com o Radar afirmado só no positivo (ids de catálogo agora vêm parciais da amostra). Edge `pulse-sonar-ean` removida em 2026-09-07 — a escotilha do D-4 foi encerrada, ver adendo no ADR.
- **[superado pelo ADR-0140] Sonar — busca por EAN/GTIN (ADR-0127 Errata 1, 2026-08-22).** Edge nova `pulse-sonar-ean` + parsers `_shared/pulse/sonar-ean.ts` (validação EAN, interseção por `item_id` restringindo "vendidos" da Apify ao produto do EAN). UI em `PulseSonar.tsx` (escolha grátis/com vendidos, `autoFocus` para leitor físico). Deploy `pulse-sonar-ean` versão 1 ativa em produção. Fix pós-Fable: falha transitória ML não vira tombstone "EAN sem ficha" cacheado — devolve 502 explícito.
- **Apify — fallback multi-conta por saldo (ADR-0122 adendo 2026-08-22).** `_shared/apify/client.ts` tenta até 5 tokens (`APIFY_TOKEN` a `_5`; o `_5` entrou em 2026-10-03) em ordem, checa saldo mensal (`GET /v2/users/me/limits`), pula se < US$ 0,15. Fallback reativo em HTTP 402, 401, 403 com `console.warn`. 5 contas Apify (todas FREE, US$ 5/mês), tokens confirmados válidos com saldo e `APIFY_TOKEN_2` a `_5` em produção; o `_5` exigiu redeploy de `pulse-sonar-vendas` porque a lista de variáveis fica no código.
- **Revisão — resync pós-IA no cadastro manual (lote #21, 2026-08-22).** Fix em `familia-expanded.tsx`: campo não-sujo ressincroniza com servidor quando `titulo`/`descricao`/`preco_publicacao` mudam; blur só salva campo realmente digitado. Remediação pendente: família `00000044` (Eucerin Aquaphor) ficou com texto do catálogo — "Regenerar" restaura copy da IA antes de publicar.
- **Sugestão de categoria pela ficha de catálogo, pré-publicação (ADR-0131, 2026-08-22).** Migration `20260822201053_sugestao_categoria_catalogo.sql` (3 colunas aditivas em `familias`: `catalogo_categoria_sugerida_id`/`_nome`/`_vendedores`); funções puras em `_shared/ml/catalogo.ts` (`montarEsperadoPrePublicacao`, `deveSugerirCategoriaPorFicha`, `buscarCategoriaFicha`); `buscarDominioCategoria` em `_shared/ml/domain-discovery.ts` (`settings.catalog_domain`, cache Redis 30d); `process-familia/sugestao-catalogo.ts` calcula e persiste **só no fluxo CREATE**, best-effort; `vincular-catalogo` cita a categoria sugerida no alerta Telegram de `ficha_divergente`; card `SugestaoCatalogo` em `card-categoria.tsx`, renderizado direto da row, com dedupe contra a sugestão do concorrente. Estende o padrão não-vinculante do ADR-0057 — **nunca aplicada automaticamente** (ADR-0054 Fase 2). Motivador: lote 21, Eucerin Aquaphor 55ml publicado em Bebês enquanto a única ficha do GTIN vive em `MLB-BODY_SKIN_CARE_PRODUCTS`. Follow-up `d309619c`: timeout de rede em `buscarDominioCategoria`/`buscarNomeCategoria` e log de erro no select do `vincular-catalogo`.
- **Security scan `supabase/functions` (CLAUDE-SECURITY-20260822-113640): 6 de 9 achados corrigidos (2026-08-23).** F5 (token Telegram em texto puro) aplicado em produção — migration `20260822131053` revoga SELECT de `telegram_bot_token` para `authenticated`. F1/F3 registrados como risco aceito. F2 (IDOR cross-org storage), F4 (SSRF confinado), F6 (XLSX bomb), F7/F8/F9 (bypass entitlement Pulse) corrigidos no código.
- **ADR-0141: Análise PubliAI — JoomPulse no Radar e no Sonar (2026-08-28).** **Desenho fechado, não implementado.** Revisão da D-3 da ADR-0132 concluída em entrevista: 27 decisões. **Liberado para implementação** — a revisão adversarial ([Spike 040](spikes/040-revisao-adversarial-adr-0141.md), 2026-08-28) levantou o bloqueio jurídico B-1, e Diego confirmou no mesmo dia ter a autorização necessária para usar a licença. Radar ganha a coluna "Análise PubliAI" no lugar da "Referência do ML" (problema já documentado na Errata 10 do ADR-0119), com prévia do ganhador do buy-box em 1 consulta por página e painel + 1 frase de IA. Sonar ganha botão que gera relatório de 7 seções — 6 de mercado na hora, DRE sob demanda pedindo custo/origem/peso/dimensões. **Apify permanece** (nem toda org terá JoomPulse). Três camadas com fronteira rígida: MCP traz dado, código do PubliAI calcula todo valor financeiro, IA só redige e é proibida de citar número que não recebeu. DRE **estende** `calcularSimulacaoML()`, sem motor novo. Nicho = `item_id` da amostra do Sonar (ADR-0127). Relatório salvo por produto/dia; custo de IA registrado sem teto. **Pendências do Spike 040 que sobrevivem à liberação:** (a) ~~D-9~~ **resolvida por Diego em 2026-08-28**: preço médio em reais **só no modo EAN**; no modo termo, percentual / equivalente por unidade — a saída que a ADR-0138 já adotara. A D-10 passou a testar anúncios **elegíveis**, não o tamanho do nicho; (b) ~~comissão e frete convertem falha em zero~~ **decidido (D-28, opção A de Diego)**: os helpers atuais não mudam de contrato (servem a publicação) e a DRE usa uma variante com proveniência, recusando o cálculo fora de `official`. **Medido antes de decidir ([Spike 042](spikes/042-zero-silencioso-quantas-vezes-aconteceu.md)): o zero silencioso nunca ocorreu** — 0 comissões zero em 229 linhas do Pulse e em 2.282 vendas pagas; os 94 fretes zero são de produtos de R$ 12,50 a R$ 15,80, abaixo do limite de R$ 79. Risco latente, não incidente; (c) `calcularSensibilidade()` extrapola comissão linearmente e preserva taxa fixa e frete, errando ao cruzar os degraus de R$ 79 e R$ 150 (os 5 cenários exigem 5 cotações); (d) a cobertura do universo do **Sonar** nunca foi medida (os 82% são do Radar) e a consulta em lote da D-4 não foi testada no tamanho real — o Radar não pagina, 229 catálogos contra limite de 100 do CubeJS. **Cobertura medida ([Spike 039](spikes/039-joompulse-cobertura-medida.md), 2026-08-28):** catálogos 90%, anúncios de concorrentes 82%, anúncios próprios ≈4% — a JoomPulse cobre bem o mercado estabelecido e mal o vendedor novo. A coluna do Radar se sustenta (~67% das linhas com prévia útil), mas a D-4 foi emendada: identificar o ganhador do buy-box por `buyBoxShopId` × `seller_id` da org, **nunca pelo anúncio**. E 89% dos anúncios de concorrentes retornam venda igual a zero — o zero é a regra, não a exceção.
- **ADR-0132: Análise Avançada com JoomPulse (2026-08-23; spike parcial em 2026-08-28).** **Não implementado — D-3 superseded pela ADR-0141; o resto em vigor.** [Spike 038](spikes/038-joompulse-parcial-correlacao-e-semantica.md) rodou contra o MCP real e fechou as questões #1–#3: **não existe GTIN na JoomPulse** (as chaves são `id`/`ml_item_id` e `productId`/`catalog_product_id`, ambas já persistidas — nenhum mecanismo novo de correlação é preciso); allowlist do v1 é uma única ferramenta (`query_cubejs_meli`, que recebe JSON CubeJS cru, então o Gateway monta a query); estimativas com janela móvel sobre snapshot D-1. **Achado que trava a D-3:** `orderCount1m` concentra no ganhador do buy-box e os outros 14–17 concorrentes do catálogo devolvem `0` — que significa "não atribuído", não "não vendeu". O v1 possível é *demanda do catálogo + quem detém o buy-box + estimativa do ganhador*, não "vendas do rival"; decisão volta ao Diego conforme D-17. Questões #4–#15 (OAuth, credenciais, cache, quotas, ciclo de vida) seguem bloqueando, mais a nova #16 (a parceria cobre uso server-to-server desta superfície?). Cobertura real não medida. Direção arquitetural aprovada; questões "A definir" (D-5, D-9, D-10, D-11). Gateway próprio no Render como único cliente MCP/OAuth; módulo `analise_avancada` desligado por padrão; enriquece Radar (vendas/renda rival) e Viabilidade (demanda ao lado do semáforo). Sem fallback inventado, sem contaminação de margem/piso/semáforo/reprecificação. Credenciais ficam só no Gateway. Cache segregado por org+credencial. Chave canônica de correlação e TTLs A definir.
- **Viabilidade — mercado relevante e tabela de frete (2026-08-20/22).** Mercado relevante integrado (edge `buscar-mercado-relevante`); tabela compacta de frete Mercado Envios movida para fim da página; tolera payload sem observado durante skew de deploy.
- **ADR-0135: Cadastro fiscal e emissão via Faturador do Mercado Livre (2026-08-25/26) — EM PRODUÇÃO.** Mergeado e deployado: as 3 edges do épico estão `ACTIVE` (`sincronizar-fiscal-ml` v4, `atualizar-fiscal-familia` v2, `sugerir-ncm` v2 — deploy em 2026-09-08, conferido por `supabase functions list` em 15/09/2026). Supersede parcialmente o ADR-0114: o PubliAI não transmite NF-e — quem emite é o Faturador grátis do próprio ML — e passa a cadastrar empresa (`empresa_fiscal`) e produto (colunas fiscais em `familias`), empurrar por SKU via a porta `DadosFiscaisCanal` (adaptador único ML) e mostrar a prontidão real (`can_invoice`) como semáforo em Publicados. `organizations.tipo_pessoa` com constraint no banco impede PF de ligar o módulo `fiscal`. 3 edges novas (`sincronizar-fiscal-ml`, `atualizar-fiscal-familia`, `sugerir-ncm`); `usuarios`, `cadastrar-produto`, `ingest-lote`, `publish-familia-ml`, `update-familia-ml` e `monitorar-moderados` afetadas por `_shared/fiscal/*` — nenhum schedule QStash novo. Migrations aplicadas em produção (schema aditivo); dialog de cadastro em 3 etapas + fila "fiscal pendente" no `/estoque` (D-9); NCM sugerido por IA, só grava com confirmação ativa. V1 Simples Nacional apenas. **Limitação conhecida:** anúncio externo sem família ainda não aparece com o aviso "sem cadastro fiscal" em Publicados (gap pré-existente da tela, não desta entrega — ver `modelo-de-dados.md#fiscal-adr-0135`). Deploy das edges e validação em runtime real ficam para depois do merge — checklist em `docs/how-to/deploy-e-migrations.md`.

## Vitrine (ADR-0176, 2026-10-02) — backend em produção

Tela `/vitrine` (visitas, pedidos, conversão, lista "Onde agir"). Migration `20261002214830_vitrine` (RPC `vitrine_resumo`) e edge `usuarios` v43 já em produção; frontend aguarda merge. Limites calibrados com a Avil. Melhorias de 2026-10-03 (título, variação e link do ML por anúncio; dicas ⓘ): migration `20261003232750_vitrine_identificacao` e `coletar-trafego-ml`/`coletar-ads-ml` v6 em produção; frontend aguarda merge. Ver [ADR-0176](decisions/0176-vitrine-visitas-conversao.md).

## Entregas de setembro de 2026 (até 24/09) — em produção

- **ADR-0151: Kit vinculado — criar anúncios de kit (N unidades) a partir de produto existente (2026-09-03) — EM PRODUÇÃO.** Extensão do módulo Estoque (ADR-0094): tela Estoque ganha "Criar kit vinculado" (admin-only) que gera família(s) nova(s) — `SALE_FORMAT=Kit`/`UNITS_PER_PACK=N` — com estoque 100% derivado da família-base (`floor(estoque_base/N)`, colunas `kit_base_codigo_pai`/`kit_multiplicador`, nunca uma coluna própria). Kit não passa por `process-familia`; nasce direto em `'pronto'` num lote técnico dedicado que publica só depois do CREATE da base confirmar. Baixa/estorno de venda e push cross-canal resolvem sempre para a base. Guards de banco: SKU de kit sem escrita direta, cor nova bloqueada com kit vivo, remoção da base bloqueada com kit vivo. Restrito na v1 a produto sem variação de cor. 11 tasks do plano de execução (`docs/superpowers/plans/2026-09-02-kit-vinculado-plan.md`), 19 Edge Functions deployadas em produção (fechamento do grafo de imports).

- **ADR-0153: PubliAI virou PWA instalável, com leitura offline na sessão viva (2026-09-05) — EM PRODUÇÃO.** O manifest e os ícones já existiam; faltava o service worker, sem o qual o Chrome não oferece instalar e não há nada offline. Agora instala no Android e no iPhone (Safari → Adicionar à Tela de Início) e abre sem conexão, servindo o shell do precache (147 arquivos). O service worker **nunca** intercepta cross-origin: `runtimeCaching` vazio, nenhuma resposta do Supabase em cache — resposta autenticada carrega dado de um `org_id`, e cache que não entende RLS pode servir para a conta errada (há teste travando contra isso). No levantamento apareceu um risco que já existia sem relação com PWA: `query-client.ts` não definia `networkMode`, e o padrão do react-query v5 pausa a mutation sem rede e a dispara sozinha ao reconectar — 47 mutations em 18 arquivos, incluindo pausar/reativar anúncio, reprecificar e movimentar estoque. Corrigido com `mutations.networkMode: 'always'` antes de qualquer service worker. Offline vale só para a sessão viva: nenhum dado de organização em disco. Atualização de versão por aviso, nunca automática. Offline deixou de virar falta de permissão (mostra "Sem conexão" em vez de "Sem acesso", e falha ao carregar módulos não esconde mais os menus pagos). Revisado pelo Fable sem bloqueios, com 6 correções aplicadas depois. Web Push levantado e registrado no backlog, fora do escopo.
- **ADR-0154: Kit Virtual do Mercado Livre (2026-09-06) — EM PRODUÇÃO,** mergeado na `main` (`a3439b8c`, CI verde) com schema aplicado, 42 Edge Functions deployadas e validação feita publicando kits reais. Recurso do ML (produção desde out/2025) que agrupa 2 a 6 produtos **distintos** já publicados, referenciados por `user_product_id`, com estoque e preço calculados pelo próprio ML. Entidade própria (`kits_virtuais`/`kits_virtuais_componentes`), fora do pipeline de produto por construção — o kit não é `familias` nem `anuncios_externos`. Preço sempre por desconto automático (nunca reprecificado pelo app); título por template (o ML expande sozinho) e descrição por IA uma vez no preview; foto própria obrigatória, subida ao ML no upload do diálogo (não no publicar); margem exibida como estimativa, nunca bloqueante nem um `0%`/`—` silencioso; imposto por origem sobre a parcela rateada de cada componente; "Refazer kit" encerra e recria (composição imutável no ML); componente de kit publicado bloqueado de remoção/republicação (guard de banco + guard de app em `remover-publicado`); kit aparece na tela Publicados (badge, preço/estoque ao vivo via `/sale_price` e `/user-products/{id}/stock`, sem Pausar/Reativar na v1) e nas vendas (badge, `ml_vendas.kit_item_id`, faturamento intocado). Elegibilidade medida nas duas contas reais (2026-09-06, só leitura): Avil 79 de 147 anúncios no modelo certo (138 UPs elegíveis), DSA 24 de 24 (14 elegíveis) — decide o item ser user product nativo, sem `variations[]`. Sonda de escrita (`POST /items/kits` inválido) devolveu `400` de validação nas duas contas, não `403` de certificação — endpoint autorizado, nenhum kit criado de verdade. Suíte final: 495 arquivos/4865 testes verdes. **Validado publicando de verdade:** três kits criados e encerrados na conta da DSA (`MLB5194780911`, `MLB5194783047`, `MLB5194848525`); o preview previu R$ 41,79 e o ML cobrou R$ 41,79; estoque calculado bateu (`min(12,6) = 6`); a idempotência do CREATE foi confirmada em produção (2ª chamada com a mesma chave devolveu o mesmo `ml_item_id`) e o encerrar também é idempotente. A publicação real revelou quatro defeitos que os testes não pegariam (`thumbnail` exige `secure_url`; `listing_type_id` tem que vir dos componentes; `cause[]` do ML também vem como string; o ML **não** expande o `family_name`, então o título ia truncado ao meio da palavra para o anúncio) e a revisão final achou outros quatro, todos corrigidos antes do merge. **Ainda aberto:** as três incógnitas de tarifa da Decisão 15 — só a primeira venda de kit resolve; até lá a margem aparece rotulada como estimativa. Ver [ADR-0154](decisions/0154-kits-virtuais-mercado-livre.md) e [Spike 036](spikes/036-kits-virtuais-mercado-livre.md).

- **ADR-0158: Central de organizações — carteira agregada, pendências corretas e alíquota explícita (2026-09-07) — EM PRODUÇÃO.** Auditoria da central `/admin` (ADR-0155) achou dois bugs de dado: `platform_resolve_terms` é função escalar e devolvia uma linha toda `NULL` sem condição comercial, então o blocker `commercial_terms_required` era código morto e a prévia saía com `total_cents NULL`; "Pendências" contava buscas Sonar em voo (sempre 0), não os bloqueios do demonstrativo. Corrigido: `platform_billing_preview`/`close` detectam ausência por `v_terms.id is null`, e o fechamento sem condição recusa com erro de negócio (HTTP 422, `commercial_terms_required`) — provado em produção (Avil 2026-09: 1 bloqueio, `total_cents 0`; Avil 2026-08: 7; DSA 2026-08: 4). Ação `wallet` substitui `overview`+`list` (1 chamada; `readOrgMetrics` da Avil caiu de 13 para 5 round-trips, sem mais ler `ml_vendas.raw`); nova RPC `platform_org_cost_catalog` troca a leitura de `variacoes` inteira (8 537 linhas na Avil) pelas só vendidas (6 284, ~115 ms), devolvidas em `jsonb` agregado para não estourar o `max_rows=1000` do PostgREST em silêncio. Alíquota tributária nunca mais presumida (8 %/16 %) — sem `aliquotas_confirmadas_em` o markup sai `null`; as duas organizações já tinham a confirmação, então nenhum número mudou, só o formato (`+43%`). `Organizacoes.tsx` e as 5 abas de `OrganizacaoDetalhe.tsx` redesenhadas no design system do app; o formulário de condições comerciais passou a existir na interface, na aba **Cobrança**. Fora da entrega: contagens operacionais e custo medido do fornecedor (nunca implementados). A suspeita de que a busca Sonar por EAN ficaria fora do ledger foi **refutada** — desde o ADR-0140 a interface não usa mais `pulse-sonar-ean`, e o EAN digitado percorre a rota medida; a função órfã foi removida do repositório e do projeto. **Validado em produção com dados reais em 2026-09-07**, e o primeiro uso achou três defeitos que os testes não pegavam: era impossível salvar condição com implantação maior que zero (escape duplo na regex de `setup_due_month`, ramo que nenhum teste cobria), o teste SQL de fechamento estava abortando na primeira linha por colisão de `ml_vendas` entre arquivos encadeados, e condição com vigência futura era exibida como condição ausente. Todos corrigidos. As duas organizações passaram a ter condição comercial vigente a partir de 2026-10-01 — Avil na modalidade 2 (7% sobre receita) e DSA na modalidade 1 (R$ 600 + 5%), ambas com Sonar a R$ 1,20 e implantação de R$ 3.000; setembro não é faturável, porque vigência retroativa é proibida. Ver [ADR-0158](decisions/0158-central-carteira-agregada-e-pendencias.md) e o [guia de operação](how-to/central-organizacoes.md).

- **ADR-0160: Preço por variação sob User Products (2026-09-08) — EM PRODUÇÃO,** mergeado na `main` (`336a7aeb`, CI verde) com 42 Edge Functions deployadas; sem migration. O Mercado Livre passou a oferecer "Oferecer preço por variação" nos anúncios (o Tecido Oxford Liso 10m, `MLB4831319319`, entre eles). A investigação mostrou que o recurso **é** a migração **UPtin** para User Products: o item original é encerrado (`closed`), cada variação vira um MLB próprio, `variations[]` deixa de existir e enviá-lo passa a devolver 400 — `sold_quantity` é herdado, mas as ordens antigas continuam presas ao item antigo. Isso **corrige a premissa central do ADR-0078**: "preço único entre variações" é regra do modelo **Legacy**, não do ML inteiro. O PubliAI já publicava em User Products desde o ADR-0088, mas colapsava o preço num escalar (`precoFamilia` = 1º `preco_publicacao` da família) por herança do caminho Legacy, achatando em silêncio qualquer preço diferenciado. Agora `EntradaComposicao.precoPorSku` (simétrico a `estoquePorSku`) dá a cada item o seu preço; o split por faixa continua valendo **só** para Legacy (`decidirSplit` ganhou `ehUP`, sinal estrutural de `anuncios_externos_itens`, nunca o cache de formato por categoria). **Três bugs pré-existentes vieram junto, porque destravar o preço sem eles publicaria valores errados com HTTP 200:** (1) o app escrevia durante a janela de migração — o item segue `active` com `variations` povoado, o PUT volta 200 e é descartado porque os clones já nasceram do estado anterior, então o banco gravava "confirmado" enquanto a vitrine subia com o preço velho; agora `buscarItemML` lê `tags` e o conector recusa com `MIGRACAO_EM_ANDAMENTO` (409 retentável) enquanto houver `variations_migration_pending`; (2) o atacado não reaplicava em reprice puro (`efeitosPosComposicao` só rodava com `houveMudanca`), deixando o PxQ calculado sobre o preço antigo; (3) `preco_publicado_ml` nunca era gravado no UPDATE UP — o worker retorna em `rodarUP` antes do bloco que grava no Legacy —, então o badge "preço alterado" de família migrada ficava aceso para sempre depois do primeiro reprice. Atacado e desconto seguem família-level: com preços divergentes ou config de atacado por cor, o caminho UP **recusa LOUD** (`atacado_status='erro'`) em vez de aplicar uma base arbitrária (ADR-0055). Duas revisões independentes do Fable; a segunda pegou dois bugs de dinheiro introduzidos na própria entrega — a trava nova impedia *desligar* o atacado (deixando o PxQ vivo no ML enquanto o app dizia "erro") e disparava com `[]`/`false` que a própria UI grava, o que travaria o atacado para sempre em toda família que passou pelo editor de faixas. **Validação em anúncio real ainda pendente** (o Oxford ficou de fora por decisão do operador). Ver [ADR-0160](decisions/0160-preco-por-variacao-sob-user-products.md). **Errata (2026-09-16):** a menção a "desconto" acima ("Atacado e desconto seguem família-level") saiu do produto — ver ADR-0162; atacado segue exatamente como descrito.

- **ADR-0161: botão "Migrar para preço por variação" no PubliAI (2026-09-08) — EM PRODUÇÃO,** mergeado na `main` (`4ba64bdd`, CI verde), migration `20260908185250` aplicada e 10 Edge Functions deployadas. **Revoga a §4 do ADR-0160 no mesmo dia:** ao ver o roteiro de validação, que alternava entre o painel do ML e o app, Diego recusou — "não faz sentido estar fazendo isso em dois lugares". Além da ergonomia, disparar pelo app **melhora a confiabilidade**: o app fotografa `variations[]` **antes** da migração, e é esse snapshot que permite casar cor → anúncio novo usando só ids que o ML atribuiu àquele item; sem ele o caminho seria a descoberta por título (ADR-0105), que casaria com uma **família irmã** de mesmo título e mesmas cores e adotaria os anúncios do produto errado, com 200 e nenhum sinal. Fluxo: botão admin-only na Publicados → diálogo declarando o que é irreversível → 12 recusas antes de qualquer escrita no ML (produto de outra org, não publicado, **dividido em N anúncios**, sem raiz, já migrando, raiz/família incoerentes, publicando, **componente de kit virtual**, inelegível, snapshot vazio, **duas cores iguais**, claim perdido), cada uma com teste provando que o ML não foi tocado → snapshot + claim atômico → POST → worker acompanha (15 min enquanto o ML cria os filhos, 1 min depois de `migration_completed`, teto de ~6 h, porque a API não tem estado de falha nem webhook) → casamento em cascata → adoção → catálogo reenfileirado, `atacado_status` zerado e push de estoque **só nos SKUs em que `saldo_local ≤ vivo`** → sino. Estado mora na **raiz `anuncios_externos`**, não em `familias` (há uma linha por lote, e a Publicados usa a mais antiga enquanto o ingest usa a mais nova). Guards novos impedem publicar/pausar/reativar/remover/excluir durante a janela. `fundirAnunciosMigrados` faz a venda do anúncio encerrado continuar sendo reconhecida como do PubliAI — sem isso um pedido antigo reprocessado viraria venda de fora, sem código e sem custo (a mesma classe de falha de 2026-08-11, quando 12 unidades venderam sem baixar estoque). **Três revisões do Fable**: a primeira reprovou o plano (estado no lugar errado, casamento inseguro, split/kit virtual/claims ausentes); a última bloqueou a entrega e pegou três defeitos que nenhum teste apanharia — a **trava anti-oversell estava inerte** (a função recebia a lista de SKUs seguros e empurrava o produto inteiro, restaurando unidades vendidas), um **transitório de rede encerrava a migração** em erro definitivo com o ML seguindo em frente, e o **J9 estava escrito no ADR e ausente no código**. **Limitações aceitas:** famílias divididas e produtos em Kit Virtual ficam de fora; o selo "% OFF" some após migrar; a métrica de vendas da tela recomeça do zero. **Validação em anúncio real pendente.** Ver [ADR-0161](decisions/0161-botao-migrar-preco-por-variacao.md).

### 09 a 15/09/2026 — entregas sem ADR novo (todas em produção)

Período de 51 commits que não criou ADR: são extensões e correções dentro de decisões já aceitas
(adendos em 0021, 0052, 0088 e 0151 foram escritos junto com o código). Rastreabilidade pelo SHA.

- **Publicados — varredura de anúncios órfãos (2026-09-10).** Edge nova `varrer-anuncios-orfaos`
  (`672c1d21`), só leitura, sob demanda: confronta os anúncios vivos da conta no ML com **7 fontes**
  de id do banco e devolve o que o app não conhece, classificado em `perdido_do_app` /
  `catalogo_sem_vinculo` / `externo`. Nasceu do incidente do mesmo dia (adendo do ADR-0088): anúncio
  criado pelo app perdeu a linha no banco e seguiu **ativo e vendendo**, invisível ao sistema. O
  primeiro uso real produziu falso alarme — **10 dos 13 "fantasmas" eram anúncios de catálogo
  saudáveis** —, corrigido em `1114a6ca` com as 3 fontes que faltavam (`catalog_listing_id` de
  `variacoes` e de `anuncios_externos_itens`, e `ml_item_id_anterior` da migração do ADR-0161).
  Fail-closed e paginado: uma fonte truncada em 1000 linhas pelo PostgREST transformaria anúncio
  legítimo em órfão (achado do Fable). Mais 2 falsos positivos corrigidos em `2a7dfc5b`.
- **Publicados — publicação incompleta e filtro de catálogo (2026-09-10/11).** Família com anúncio
  vivo no ML mas sem vínculo completo passava por publicada; agora aparece em **vermelho** com
  filtro próprio (`e56ccd13`). Somado ao filtro **"sem vínculo de catálogo"** (`65aa234b`). O texto
  do chip deixou de prometer ação que o não-admin não tem (`b62e8e47`).
- **Catálogo — `sem_produto` e `pendente` deixam de ser estados terminais (2026-09-11).**
  `45c67e35`, adendo do ADR-0021: o ML pode passar a ter a ficha depois, então o retentar volta a
  alcançar esses estados. Ressalvas do Fable aplicadas em `4e891576` (retorno explícito ao operador
  e guarda contra sync concorrente).
- **Faturamento — Sincronizar segue o período da tela, fatiado em 7 dias (2026-09-11).** `1ff97670`
  (+ ressalvas do Fable em `9698ff5e`); `9fedbfe0` faz só a 1ª fatia pagar perguntas/claims/
  mensagens. Junto, três correções em que **falha passava por sucesso na tela**: a do ML
  (`28bce9f9`), a do Mercado Pago, que simplesmente sumia — agora o líquido tem aviso próprio
  (`1017b04d`) — e a premissa errada sobre o próprio Mercado Pago (`5a31be5d`).
- **Mensagens — botão Dispensar (2026-09-10).** `fb556bd9`, migration
  `20260910124702_mensagens_dispensar_conversa.sql`: tira a conversa de "Aguardando" sem resposta
  enviada, caminho para packs que o ML bloqueia. Avisa quando a RPC não alcança o pack (`fef02727`,
  ressalva do Fable). Antes, `98e12cb8` passou a traduzir o **403 `blocked_by_mediation`** do ML em
  vez de mostrar erro cru.
- **Kit vinculado — evolução, Fatia 1 (2026-11-12, NO AR).** Descrição abre com "Kit com N unidades de <produto>."; "Você recebe por venda" no preview (recálculo com debounce, Clássico fixo, base sem custo/peso/categoria bloqueia, prejuízo/imposto fora da conta exige "Seguir mesmo assim"); promoção ativa/futura da base informativa via `preco-avulso-kit` (gate `kit_variacao` ou `estoque`); pílulas de etapa compartilhadas com o kit com variação. Deploy pendente após o merge: `preco-avulso-kit`. Fatia 3 (capa por IA com N unidades) em branch. Ver `docs/TASKS.md` e adendos do ADR-0151/0200.
- **Kit vinculado — evolução, Fatia 2, galeria da base (2026-11-12, NO AR: main `b5574620`, `fotos-base-kit` v1 e 18 edges redeployadas; falta validar o 1º CREATE real).** Kit vinculado leva as fotos 2–7 do anúncio da base (reuso de `picture_id`): edge nova `fotos-base-kit`, `criar-kit-vinculado` grava `galeria_ml_fotos`, `publish-familia-ml` publica a galeria e rebaixa para só a capa se o ML recusar foto; prévia no Criar kit. ADR-0204 ACEITO; 1º CREATE real com galeria a validar pelo Diego. Ver `docs/TASKS.md`.
- **Kit vinculado — evolução, Fatia 3, capa por IA com N unidades (2026-11-12, NO AR: main `938a17d2`, migrations aplicadas, `gerar-capa-kit-unidades` v1 e mais 7 edges deployadas; falta a medição real de qualidade com o Diego).** Edge `gerar-capa-kit-unidades` (n 2..6, admin + `imagem_ia`, verificação por visão fail-closed, teto de 6 tentativas/24 h por (org, base, n) via RPC `kit_capa_unidades_reservar`), botão "Gerar capa com N unidades" no preview com aprovação humana, `criar-kit-vinculado` recusa `imagemPath` de outra org. ADR-0205 PROPOSTO até a medição real com o Diego (qualidade de N cópias nunca medida); ADR-0204 marcado ACEITO. Ver `docs/TASKS.md`.
- **Kit vinculado — categoria própria, diferente da base (2026-09-09/10).** Extensão do ADR-0151:
  `categoriaOverride` resolve os atributos pela categoria nova e não pela da base, com UI "Trocar
  categoria" no diálogo. Caminho completo da categoria visível no seletor e no card da Revisão
  (`a2afc4d0`, `787df783`), erro de atributo faltante passando a dizer os valores aceitos
  (`003a016d`) e aura de "processando" enquanto cria e publica (`2632bf3b`).
- **Remoção/exclusão — família User Products (2026-09-10).** Família UP **sem `ml_item_id` mas com
  filho vivo** voltou a ser removível (`31e11382`) e a trava de exclusão passou a enxergar o item
  remoto (`3e2c5ef2`).
- **Mercado Livre — a rota `/vendas/pacote/` morreu (2026-09-15).** `d3e1fc47` + `15f3445d`: o ML
  descontinuou `/vendas/pacote/{id}/detalhe` (301 para a lista com **qualquer** id, real ou
  inventado). A rota viva é `/vendas/{id}/detalhe`, que aceita `pack_id` **e** `order_id`. Estava em
  **três** superfícies — aba Vendas, alerta do Telegram e o atalho novo de Mensagens (`80b56fa5`) —
  e as duas antigas já falhavam calado. Helper único `urlVendaML()`, espelhado em
  `_shared/notificacoes/telegram.ts` (Deno não importa de `src/`); redeploy das 8 functions que o
  importam. O teste do Telegram **afirmava a rota errada como correta**, e por isso não pegou nada.
- **Landing page — versão comercial oficializada e um 404 em produção (2026-09-15).** `72d5781a`
  promoveu a nova versão comercial. Em seguida a página saiu do ar: o projeto Vercel passou a
  publicar pela **integração GitHub** (Root Directory `docs/brand/landing`) e, nesse modo, a Vercel
  avalia o `.vercelignore` da pasta **contra a raiz do repositório** — o `*` da primeira linha
  apagou os 2204 arquivos do repo, o build saiu sem output e o domínio respondeu **404 com o deploy
  marcado Ready**. Corrigido em `ac1d6dcc` trocando por padrões sem âncora. A landing passou a ter
  domínio próprio, <https://publiai.daludi.com.br> (o app foi para `app.publiai.daludi.com.br`),
  o que **encerra a pendência nº 4 do ADR-0152**. Efeito novo: todo push na `main` redeploya a
  landing, inclusive commit que só toca `docs/`.

- **ADR-0165: percentual de gestão por faixa regressiva de faturamento, por organização
  (2026-09-19) — EM PRODUÇÃO.** Diego apontou que a tela de condições comerciais (aba **Cobrança**,
  ADR-0158) não batia com o que o site público promete: a página anuncia percentual regressivo por
  faixa de faturamento mensal (até 100K/100–300K/300–500K/+500K) nas duas modalidades, mas o sistema
  só gravava um `revenue_bps` único por contrato, sem faixa, e nada impedia uma organização de ter
  campos que a modalidade dela não deveria cobrar. Medido em produção antes de mexer: Daludi Shop e
  DSA (modalidade 1) tinham Sonar cobrado do cliente (`sonar_unit_cents=120`), que a modalidade 1
  não deveria cobrar — Avil (modalidade 2) já estava correta. `platform_commercial_terms.revenue_bps`
  virou 4 colunas fixas (`revenue_bps_t1..t4`, cortes de faixa fixos e iguais pra todo mundo, só o
  percentual dentro de cada faixa é negociável por organização); a faixa aplicada é escolhida
  automaticamente todo mês pelo faturamento líquido do mês (mesma base que já calculava o percentual
  antes deste ADR — não é base nova), sem confirmação humana. Modalidade passou a restringir campos
  por `CHECK` de banco **e** validação na RPC/TypeScript: modalidade 1 nunca cobra Sonar do cliente,
  modalidade 2 nunca tem infraestrutura separada — violação rejeita com erro, nunca normaliza em
  silêncio. A migration corrigiu Daludi Shop/DSA no mesmo movimento (zerou o Sonar). Duas migrations
  (schema+`platform_save_terms`, depois `platform_terms_tier`/`preview`/`close` com
  `applied_bps`/`applied_tier`), a trava de imutabilidade da tabela foi desabilitada só durante o
  backfill (dentro de uma transação, com asserção LOUD antes de reabilitar) — precedente já aberto
  pelo ADR-0164. **A revisão final de branch (depois das 11 tarefas prontas) achou um bug real, não
  hipotético, e reproduziu com um probe**: o backfill zera o termo retroativamente, mas
  `platform_sonar_deliveries` é append-only — entregas já registradas mantinham o valor cobrado, e a
  condição de visibilidade da linha "Consultas Sonar" no preview escondia a linha enquanto o total
  continuava somando o valor (demonstrativo que não fecha). Corrigido antes do merge (a condição
  passou a considerar `v_sonar>0` também), com teste de regressão e reverificação por 80 combinações
  de organização×mês provando `soma(linhas) = total`. `_shared/platform-admin/billing.ts`
  (implementação paralela do cálculo de fee em TypeScript, sem nenhum importador de produção) foi
  removido — reimplementar a faixa em TS teria criado uma segunda fonte dos cortes. **Validado em
  produção em 2026-09-19**: as 4 queries de medição bateram exatamente com o previsto antes do
  `db push` (2 organizações corrigidas, 0 nas outras 3 checagens); migrations aplicadas, Edge
  Functions `platform-admin`/`materializar-metricas` redeployadas (versões 6/2, confirmadas por
  `supabase functions list`), merge fast-forward na `main`. Divergência entre faturamento bruto (o
  que a página pública descreve) e líquido (a base real do corte de faixa, sempre a favor da Daludi)
  documentada no ADR como continuação de comportamento pré-existente, não regressão desta entrega.
  Ver [ADR-0165](decisions/0165-faixas-regressivas-por-organizacao.md), o
  [design](superpowers/specs/2026-09-18-condicoes-comerciais-faixas-design.md) e o
  [plano de 11 tarefas](superpowers/plans/2026-09-18-condicoes-comerciais-faixas.md).
- **Vigência imediata de condições comerciais no mês de cadastro (2026-09-19):** no menu de
  organizações (`/admin`), a condição comercial cadastrada nascia com vigência fixada para o 1º dia
  do mês seguinte (`currentMonthStart() + 1 mês`), impedindo fechamento e prévia da competência
  corrente (`2026-09`). O formulário (`commercial-terms-form.tsx`) foi ajustado para definir como
  padrão o início no mês corrente (`currentMonthStart()`), mantendo `setup_due_month` clampado para não
  ficar anterior à vigência e adicionando tratamento robusto para virada de mês (fuso `America/Fortaleza`,
  UTC-3). No banco de dados, migration cirúrgica e segura (`20260919160000_platform_terms_vigencia_setembro.sql`)
  ajustou a vigência das 3 organizações inaugurais (`avil`, `diego-souza`, `daludishop`) de
  `2026-10-01` para `2026-09-01`, com pré-condições estritas de não-mutação se o cenário não for o
  esperado, asserções de contagem exata e registro em `platform_audit_events`. Ver
  [design](superpowers/specs/2026-09-19-condicoes-comerciais-vigencia-cadastro-design.md) e
  [plano](superpowers/plans/2026-09-19-condicoes-comerciais-vigencia-cadastro.md).
- **ADR-0163: Padrão único de estados de espera em diálogos (2026-09-17) — EM PRODUÇÃO.** Prop
  `processando` unificada em `DialogContent`/`AlertDialogContent` com `ProgressoIndeterminado`
  (barra e aura coordenada). Recorte de sobriedade restringiu o uso a 18 pontos onde há fala com
  Mercado Livre, storage, fila, IA ou montagem de relatório paginado com modal aberto. Confirmações
  de `Publicados` (migrar, pausar, republicar, remover, remover incompleta, refazer kit) passam a
  segurar o modal aberto até resposta definitiva do canal remoto, eliminando races de clique duplo.
  Emenda ao contrato motion v5 (§9 e §10). Ver [ADR-0163](decisions/0163-padrao-de-espera-em-dialogos.md).
- **Busca canônica insensível a acentos (2026-09-17) — EM PRODUÇÃO.** Criação do utilitário
  `normalizarParaBusca` em `src/lib/texto.ts` aplicando `normalize('NFD')` e strip de diacríticos.
  Padronização homogênea em 6 superfícies: `Publicados`, `Revisao`, `Faturamento` (pedidos),
  `DetalheVendas`, `Pulse` (radar) e `Estoque` (diálogo de entrada com pré-indexação em memória dos
  SKUs para performance).
- **ADR-0164: Taxa de implantação sobrevive a renegociação (2026-09-18) — EM PRODUÇÃO.** Na
  renegociação de condições comerciais (`platform_commercial_terms`), a taxa de implantação inaugural
  não é mais descartada quando o novo termo entra em vigor antes ou durante o mês de vencimento da taxa.
  Ao mesmo tempo, impede que a taxa seja cobrada em duplicidade ou herdada indefinidamente em meses
  posteriores. Migration `20260918000000_adr164_implantacao_sobrevive_renegociacao.sql`. Ver
  [ADR-0164](decisions/0164-implantacao-sobrevive-a-renegociacao.md).
- **Ecossistema Maestri: painel gerado, locks atômicos e failover (2026-09-18) — EM PRODUÇÃO.**
  Ferramental de coordenação multiagente do time de 9 roles: painel gerado via script
  `maestri-fase.sh` com flag `--encerrar`, lock concorrente via `mkdir` atômico sobre o span
  leitura-renomeação, eliminação de traps órfãos e suporte a consultor de failover (Grok Backup).
  Documentado em [how-to/maestri-painel.md](how-to/maestri-painel.md).
- **ADR-0166: Tipos de produto (roupa / calçado) por organização (2026-09-19) — EM PRODUÇÃO.**
  Habilitação de tipos de produto como lista combinável (`organizations.tipos_produto_habilitados`),
  gerenciada na Central de Organizações (`/admin`) sem custo adicional (distinto de módulo pago).
  Desbloqueia o modelo de múltiplos eixos estruturais: o SKU passa a ser o par Cor × Tamanho/Numeração.
  Colunas `familias.tipo_produto`, `familias.genero` e `variacoes.tamanho`. Novas validações na edge
  `usuarios` (action `set_tipos_produto_org`), `cadastrar-produto` e `adicionar-variacoes-familia`.
  Migrations `20260919105517_adr166_tipos_produto_por_org.sql`, `20260919110930_adr166_ajustes_revisao.sql`
  e `20260919114029_adr166_genero_e_tamanho.sql`. Ver [ADR-0166](decisions/0166-tipo-de-produto-por-organizacao.md).
- **ADR-0167: Guia de tamanhos gerenciado via API do Mercado Livre (2026-09-19) — EM PRODUÇÃO.**
  Criação da tabela `ml_size_charts` e coluna `familias.ml_size_chart_id`. Integração do conector ML
  para resolução e amarração de tabela de medidas oficiais do ML nas categorias de vestuário/calçado
  durante o `publish-familia-ml`. Migration `20260919154953_adr167_ml_size_charts.sql` e
  [Spike 051](spikes/051-guia-tamanhos-ml-api.md). Ver [ADR-0167](decisions/0167-guia-de-tamanhos-gerenciado-via-api.md).
- **ADR-0168: Remover publicado encerra no ML só sem venda (2026-09-19) — EM PRODUÇÃO.** O botão
  Remover na tela Publicados consulta `sold_quantity` ao vivo na API do ML: caso haja histórico de
  venda, bloqueia os dois lados (HTTP 409 `tem_movimentacao`); caso não tenha venda, executa `closed`
  seguido de `deleted` no Mercado Livre antes de remover o registro local. Republicar continua
  pausando normalmente. Ver [ADR-0168](decisions/0168-remover-publicado-encerra-ml-sem-venda.md).
- **ADR-0169: Monitor de frete (2026-09-24) — EM PRODUÇÃO (switch nasce desligado).** O `sync-venda`
  (único caller, no fim do handler, best-effort) compara o `frete_vendedor` de pedido de 1 item/1 unidade
  fora de pack com a venda anterior do mesmo anúncio+variação (função SQL `frete_venda_anterior`); alta
  >10% **e** ≥R$2 avisa a categoria `financeiro` (sino + Telegram). Liga/desliga por org em
  Configurações > Notificações (`configuracoes.monitor_frete_ativo`). Medição de 60 dias: Avil 0 avisos,
  DSA 1. `sync-venda` v87. Ver [ADR-0169](decisions/0169-monitor-de-frete.md).
- **ADR-0170: Central de Promoções do ML — leitura com líquido projetado (2026-09-24) — EM
  PRODUÇÃO (MVP da iniciativa I1 do roadmap de melhorias).** Central só-leitura das campanhas do
  Mercado Livre (Relâmpago/Tradicional/Smart/DEAL, cupom, co-participação) com margem líquida
  projetada por anúncio candidato, mesma régua de custo+imposto+tarifa+frete de `calcular-tarifa-ml`
  (Revisão). Migration `20260924184220_central_promocoes.sql`: tabelas `ml_promocoes`,
  `ml_promocao_itens` e `ml_promocoes_sync`, RLS por `org_id` (`authenticated` só `SELECT`), coluna
  `configuracoes.alertas_promocoes_ativo` (nasce desligada) e backfill de `profiles.allowed_menus`.
  Edge function nova `sincronizar-promocoes` (v1, QStash fan-out por org + acesso do usuário
  logado, só GET no ML) e edge `usuarios` redeployada v36 (`promocoes` em
  `MENU_KEYS`/`MODULOS_VALIDOS`). Schedule QStash `scd_5FKHhPTKCNtqp31W8nruJdVCLCRm` a cada 6h.
  Módulo nasce desligado por org; ligado em produção só na DSA (decisão do Fable, validação real)
  — Avil e Daludi Shop seguem desligados (ligar na Avil é decisão do Diego). Validado: preflight
  568/5913 verde, suíte de isolamento 77 PASS/0 FAIL contra produção, E2E real na DSA (lista em
  ~5s, 5 promoções, 52 anúncios) e prova dos números: 7/7 anúncios com líquido da Central batendo
  com `calcular-tarifa-ml` (diferença ≤ R$0,005). Ver
  [ADR-0170](decisions/0170-central-de-promocoes-ml.md).
- **ADR-0171: Renovação proativa do token ML fora da virada da hora (2026-09-26) — Aceito,
  aguardando deploy.** A Central de Promoções da DSA levou 429 em 3 rodadas seguidas: o refresh
  preguiçoso do ADR-0012 concentra a renovação nos crons da virada da hora, e o rate limit de
  refresh do ML é por app/`client_id`, não por conta. Edge nova `renovar-tokens-ml` (schedule
  `40 * * * *`) renova conexões `mercado_livre` com token a menos de 165 min de vencer, uma por
  vez com 2s de pausa; um 429 encerra a rodada. `renovarTokenConexao` em `_shared/ml/token.ts` é só
  adição (`getValidAccessTokenConexao` e as constantes do ADR-0012 ficam byte-idênticas, sem
  redeploy das ~60 funções que as usam). `sincronizar-promocoes` passa a devolver 500 no ramo
  QStash da etapa `lista` em `estado: 'erro'`, para o QStash retentar. Ver
  [ADR-0171](decisions/0171-renovacao-proativa-token-ml.md).
- **ADR-0172: Vendas SKU — análise de vendas por variação, Fatia 1 (2026-09-26) — EM PRODUÇÃO
  (2026-09-27).** Nova aba **Vendas
  SKU** em `/faturamento?aba=sku`: ranking por SKU (`codigo`) com Lucro (líquido − custo
  congelado), Markup, Margem s/ venda, Faturamento, Unidades, taxa de devolução, ABC (por lucro ou
  faturamento) e Tendência, com opção de agrupar por família. Cálculo 100% no navegador sobre os
  mesmos itens de `agruparPorPedido` (`src/lib/pedidos-faturamento.ts`) — nenhuma fórmula nova de
  dinheiro, soma bate com a aba Vendas por construção. Enriquecimento (nome de família, estoque,
  fornecedor, origem, 1ª/última venda) vem da RPC nova `vendas_sku_catalogo()` (migration
  `20260927024030_vendas_sku_catalogo`, aplicada em produção por `db push` em 2026-09-27). Testes: 576 arquivos / 5993 testes verdes,
  `pnpm preflight` verde. Validação com dados reais da Avil (playwright, sessão isolada, período
  fechado 01–25/09/2026): Faturamento e Unidades batem 1:1 entre a aba Vendas e a Vendas SKU (idênticos centavo a centavo). Screenshots 1440/390, claro/escuro, e o estado de erro em
  `.superpowers/sdd/2026-09-26-vendas-sku-fatia-1/`. Merge fast-forward na main até o commit `0635262c`;
  front validado em produção (conta VALIDATION, só leitura), 0 erros de console. Ver
  [ADR-0172](decisions/0172-vendas-sku-analise-por-variacao.md).
- **ADR-0172: Dossiê do SKU, Fatia 2a (2026-09-27) — EM PRODUÇÃO (2026-09-27).** Página
  `/faturamento/sku/:codigo` e `/faturamento/sku/familia/:codigoPai`:
  aprofunda a linha do ranking de Vendas SKU num histórico completo (KPIs do período, série
  semanal/mensal com eventos, estoque com Kit Virtual vinculado, devoluções, vendas por UF, mix da
  família e situação nas campanhas). Duas RPCs novas — `vendas_sku_dossie_ids` (ids de `ml_vendas`
  com pack/envio expandidos, para o rateio de frete bater com a aba Vendas) e `vendas_sku_mlbs`
  (vínculo do MLB: exato/compartilhado/não resolvido) — e três índices em `ml_vendas`/`ml_vendas_itens`,
  migration `20260927045118_vendas_sku_dossie`, **aplicada em produção por `db push` em 2026-09-27**. **Paridade
  real (T10, conta VALIDATION/DSA, SKU 00000029, período Personalizado 01–31/08/2026, ids do dossiê
  calculados por SQL read-only com a mesma lógica da RPC):** Faturamento e Lucro idênticos entre o ranking da Vendas SKU e os KPIs do Dossiê. **Carga (T10, leitura
  read-only em produção, SKU de maior volume da Avil — código `02989271`, 648 itens de venda):** a
  expansão de pack leva a 708 vendas; payload estimado do `buscarVendasPorIds` ≈ 973 KB (~1,37 KB
  linha). `EXPLAIN` do `vendas_sku_dossie_ids` confirma o minor já registrado no `progress.md` da
  Fatia 2a: o `OR` das 3 condições (id próprio/pack/envio) **não usa** os dois índices parciais
  novos — resolve via `Filter`/subplans sobre o índice de `org_id` já existente (~13 ms na Avil,
  tabela ainda pequena; `UNION` seria o remédio se a carga crescer). Testes e `pnpm preflight`
  verdes; screenshots 1440/390 claro/escuro (SKU e família) em
  `.superpowers/sdd/2026-09-27-vendas-sku-fatia-2a/`. Merge fast-forward na main até o commit
  `0635262c`; front validado em produção (conta VALIDATION, só leitura), sem regressão na aba Vendas.
- **ADR-0172: Tráfego e oferta, Fatia 2b (2026-09-27) — EM PRODUÇÃO (2026-09-27).** Coleta diária de
  visitas por dia e preço de oferta por MLB (worker novo
  `coletar-trafego-ml`, QStash, só GET no ML; spike 052) e painel **Tráfego e oferta** no Dossiê do SKU
  (visitas, Unidades por visita, preço de oferta observado, estados do dia). Migration
  `20260927084615_vendas_sku_trafego`, **aplicada em produção por `db push` em 2026-09-27**. **Validação real (T8):** worker com a fiação real, ML real da Avil (só GET, sem refresh)
  e Postgres local, 3 MLBs do spike: 149 dias (01/05–26/09/2026) idênticos ao spike e preço de hoje
  igual; 2º run sem duplicar nem regredir. Edge function `coletar-trafego-ml` deployada (ACTIVE, v1,
  `verify_jwt=false`); schedule QStash `17 9 * * *` UTC (`scd_6hhsCf2EDfohfUaikbfkRMCbNXug`, runbook
  `docs/runbooks/coletar-trafego-ml.md`), plano QStash migrado para Pay as You Go. 1ª execução em
  produção (27/09 ~18h26 UTC) concluiu `ok` nas 3 orgs (Avil, DSA, Daludi Shop), carga da Avil ~1m40s.
- **ADR-0172: Ads no dossiê, Fatia 2c (2026-09-27) — EM PRODUÇÃO (2026-09-27).** Gasto e vendas
  atribuídas do Product Ads por grupo de anúncios
  (`ad_group_id`; worker novo `coletar-ads-ml`, QStash, só GET no ML; spike 053) e painel `PainelAds` no
  Dossiê do SKU (Despesa de Ads do período, Lucro após Ads, alcance sku/família/anúncio, atribuição em
  aberto). Migration `20260927124602_vendas_sku_ads`, **aplicada em produção por `db push` em
  2026-09-27**. **Validação real (T7), validado no ML real com o código final (Rulings até 2c-9):** fiação real, ML real
  da Avil (só GET, sem refresh) e Postgres local: filtro de status sem esconder grupo (total igual com e
  sem filtro); carga de 90 dias em `ok`, Σ gravado dos grupos com vínculo **confere** com o custo listado;
  gasto fora dos grupos listados 3,08 % (~2,57 % fora do search + 0,52 % de 3 grupos `EMPTY` sem membros,
  Ruling 2c-7); 134 grupos com gasto (84 ITEM, 31 FAMILY, 19 CATALOG), série densa de 90 dias em todos;
  2º run (diária) sem mexer nos dias com mais de 15 dias nem duplicar chave, gravando o resumo de 90 dias
  (fora dos grupos segue em 3,08 %, Ruling 2c-8). **Consequência (2c-7 + 2c-8):** o aviso de gasto fora
  dos grupos cobre os últimos 90 dias; em produção (27/09), o gasto fora dos grupos listados é ~3,1 % na
  Avil, ~7,4 % na DSA e ~14 % na Daludi Shop, e por isso o
  Lucro após Ads aparece indisponível nas 3 orgs; despesa, ROAS e ACOS continuam visíveis. **Decisão pendente do
  Diego:** manter a regra rígida ou mostrar o Lucro após Ads com um aviso.
  Edge function `coletar-ads-ml` deployada (ACTIVE, v1, `verify_jwt=false`); schedule QStash
  `17 14 * * *` UTC (`scd_7c8F3D7T64XecBkStgxwpDNuho1R`, runbook `docs/runbooks/coletar-ads-ml.md`). 1ª
  execução em produção (27/09 ~18h26 UTC) concluiu `ok` nas 3 orgs, sem erro de CPU.
- **Cadastro de Grade em Matriz Cor x Tamanho (2026-09-19/20) — EM PRODUÇÃO.** Substituição da lista
  linear de cards pelo componente `MatrizGrade` (`matriz-grade.tsx`): visualização bidimensional Cor (linhas)
  × Tamanho (colunas) com 4 modos (`estoque`, `preco`, `custo`, `gtin`), navegação fluida por setas e
  Enter via foco DOM natural (sem estado reativo por célula), reininclusão de células removidas (`+`),
  largura adaptativa (células numéricas estreitas para evitar rolagem horizontal e GTIN largo).
  Drawer lateral `DetalhesSku` (`detalhes-sku.tsx`) substituindo o card expandido, com seletor explícito
  "Herdar do produto" vs "Usar valor específico". Popover `PreencherEmMassa` (`preencher-em-massa.tsx`)
  com escopo por grade total, linha de cor ou coluna de tamanho (nunca gera GTIN em lote). Ordenação
  canônica de eixos e consolidação de estoque via `cadastro-grade.ts`. Validado com Playwright e em
  execução real pelo operador.
- **Estoque para produtos de grade — tamanho visível e extensão da grade publicada (ADR-0166 amendment
  2026-09-24c) — implementado, aceite real pendente.** A auditoria da tela Estoque (2026-09-24) achou
  que grade (cor × tamanho) cadastrava e publicava mas não operava depois: "Adicionar variação" abria o
  dialog só de cor e a edge recusava com 400 depois de o operador preencher tudo, e lista/Entrada/
  Ajuste/Movimentos não mostravam o tamanho — SKUs "Preto" indistinguíveis. Agora lista, Entrada, Ajuste
  e Movimentos mostram `cor · tamanho` quando a variação tem tamanho; "Adicionar variação" num produto de
  grade abre `DialogEstenderGrade` ("Adicionar à grade"), com a matriz Cor × Tamanho e as células já
  publicadas travadas (só leitura); os SKUs novos vão ao Mercado Livre (User Products) com `SIZE`,
  `SIZE_GRID_ID`, `SIZE_GRID_ROW_ID` e `GENDER` próprios — deixam de herdar da ficha do irmão, que
  publicaria o SKU novo com o tamanho errado. Produto sem tamanho continua byte a byte igual (INV-1).
  Dry-run `POST /items/validate` sem erros de `fashion_grid`/`GENDER`. **Aceite real pendente após o
  merge:** Diego adiciona 1 SKU pela tela nova e o diff é provado por `GET /items` de 2 irmãs e do SKU
  novo, antes/depois. Ver [spec](superpowers/specs/2026-09-24-estoque-grade-operacao-design.md),
  [plano](superpowers/plans/2026-09-24-estoque-grade-operacao.md) e o amendment 2026-09-24c do
  [ADR-0166](decisions/0166-tipo-de-produto-por-organizacao.md).

## Incidente CPU 546 e fan-out por org (ADR-0173, 25-30/09/2026) — resolvido em produção, ADR Aceito

`pulse-coletar`, `backfill-faturamento` e `reconciliar-faturamento` passaram a falhar com `CPU Time
exceeded` (HTTP 546, teto de 2s de CPU por requisição) porque processavam todas as organizações
numa única requisição — `backfill-faturamento` sem execução completa desde ~10/09,
`reconciliar-faturamento` com 12 de 74 execuções em 546 numa janela de 72h. Correção: o schedule de
cada função virou um disparador que publica 1 mensagem QStash por org, processada em lotes
retomáveis por `worker_rodadas` (posse com lease, CAS do cursor). Pedido que falha vira pendência
por org (`worker_pendencias`); notificação do Pulse durável e idempotente por chave.

**Deployado e ativo desde 28/09:** migration `20260927205804_worker_rodadas.sql` em produção, 17
funções redeployadas, as 3 flags (`FANOUT_BACKFILL`/`FANOUT_PULSE`/`FANOUT_RECONCILIAR`) ligadas
(ativação medida, uma função por vez), e a recuperação histórica do backfill feita (1.241 vendas
regravadas, 0 falhas). Checagem pós-ativação: 188 shutdowns nas 3 funções, 0 por `CPUTime`. Números
completos em
[ADR-0173 → Implantação](decisions/0173-fanout-por-org-workers-agendados-cpu.md#implantação-2026-09-28).
Runbook completo em
[edge-functions.md](reference/edge-functions.md#fan-out-por-org-adr-0173-protocolo-ativação-e-rollback).

**Validado (30/09):** ~48 h em produção com 0 `CPUTime` (máx 493 ms), rodadas `ok`, 0 pendências e
0 notificação duplicada — ADR-0173 `Aceito`. Ver [ADR-0173](decisions/0173-fanout-por-org-workers-agendados-cpu.md)
e o plano `docs/superpowers/plans/2026-09-27-fanout-workers-cpu.md`. **Achado lateral:**
`materializar-metricas` está documentado com schedule diário mas sem invocações em produção em 7
dias até 27/09 — investigar fora deste ADR.

## ADR-0174: Operações em massa — aderir/sair de promoção (2026-09-28) — em produção

**Não está em produção.** I5 (motor de operações em massa) e Promoções V2 (aderir/sair de campanha
pelo app) resolvidos juntos: aderir um anúncio numa promoção é uma operação em massa de tamanho 1.
Primeira operação suportada: aderir/sair de `DEAL`/`SMART` no Mercado Livre. Motor com claim
atômico por item (idempotência do QStash), revalidação do semáforo contra a Central antes de cada
escrita, conferência agendada da saída (o DELETE aceito pelo ML não prova saída — intervalo de 5 a
60 min até 24h) e Reverter (nova operação com a ação inversa, nunca desfazer silencioso). Tela:
seleção → preview → Executar no detalhe da campanha; aba **Operações** dentro de Promoções para
acompanhar e reverter. Só admin da org (ou suporte com acesso total) executa; membro comum vê e
monta o preview. **Falta:** `supabase db push` (migration `operacoes_massa`) e `supabase functions
deploy operacoes-massa`. Ver [ADR-0174](decisions/0174-operacoes-em-massa-promocoes-v2.md) e
`TASKS.md`.

## Trilho de UX/design (2026-06-21, em producao)

Preparacao do app para virar SaaS comercial. Tudo light+dark, TDD na logica, sem tocar backend/lifecycle. Detalhe em `TASKS.md`.

- **Tarefa 1 + 1.5 — Repaginacao visual premium:** tokens de marca (gradiente roxo->indigo, sombras, elevacao por cor no dark), regra hibrida vitrine/dados, hero cards, hover padronizado; refinamento pos-review (hierarquia do Dashboard, OAuth colapsado, timestamp no Financeiro, acento por status na Revisao, dropzone da Viabilidade).
- **Tarefa 2 / Onda 1 — Workflow operacional (4 fatias):** jornada do lote visivel + "continuar de onde parei"; painel "Precisa da sua atencao"; Revisao por excecao (problemas-primeiro); pre-validacao das colunas da planilha no cliente. 772 testes, deploy live (commit `3ef0de9`).
- **Tarefa 2 / Onda 2 — Tirar atrito (2 fatias):** estado da Publicados (filtros/ordenacao/pagina) na URL + chips removiveis + "Limpar tudo"; paginacao default 10; estado vazio acionavel. 780 testes, validado light+dark.
- **Tarefa 2 / Onda 3 — Navegacao & orientacao (2 fatias) — fecha a Tarefa 2:** breadcrumbs nas telas profundas; KPIs navegaveis no Dashboard (drill-down, "Ativos"->Publicados filtrado por status). 783 testes, validado light+dark. **Tarefa 2 concluida.**
- **Backlog pos-Tarefa 2 (adiado):** busca global, acoes em massa na Revisao (gate de publicacao), a11y aprofundada, periodo sincronizado Publicados<->Financeiro, links cruzados, scroll restoration, aviso global do worker.

## O que ja esta funcionando

- Upload e ingestao real de planilha + imagens
- Pipeline de copy com IA
- Resolucao de cor
- Concorrencia, precificacao e semaforo de viabilidade
- Publicacao `CREATE` e `UPDATE`
- Camada de abstracao de canais (`ChannelConnector`)
- Modelo multicanal `anuncios_externos`
- Categoria generica por preditor/LLM closed-set
- Atributos obrigatorios por IA closed-set
- Catalogo do ML integrado no fluxo atual
- Multiusuario com acesso por menu (operacao compartilhada, ADR-0047) + e-mail transacional via Resend

## Revalidacoes mais recentes

- Reauditoria browser-use de `E1` a `E4` registrada em [auditoria-e1-e4-browser-use.md](auditoria-e1-e4-browser-use.md)
- Publicacao real de prova apos fix final de retry de foto: `MLB6967261422`
- Espelho em `anuncios_externos` validado e cleanup confirmado
- `remover-publicado` ajustado para limpar tambem o espelho multicanal

## Versoes das edge functions

Nao sao rastreadas aqui: mudam a cada deploy e este arquivo envelhecia sozinho (a lista antiga
dizia `publish-familia-ml` v31 enquanto o proprio E6b ja registrava v82). A verdade viva esta em
`supabase functions list`; o inventario por funcao fica em
[reference/edge-functions.md](reference/edge-functions.md).

## Revisão pós-auditoria (2026-06-15)

- A1 refatorado: removido o fallback hard-coded `MLB189007` do resolver de categoria. A pista forte só corrige o top-1 do preditor quando há candidato compatível; sem candidato compatível, devolve `manual` (operador define a categoria na Revisão via `definir-categoria-familia`). Evita auto-atribuir categoria errada e não inventa categoria fixa.
- Item residual da auditoria `MLB6967261422` confirmado no ML como `status=closed` (encerrado, não vendável) — estado terminal, sem ação pendente.

## Riscos e ressalvas abertas

- **7 de 147 produtos sem foto na tela Estoque — decisão pendente do Diego (2026-08-11).** O lote
  #45 subiu **sem nenhuma imagem** e recriou 135 famílias; como a tela adota a família mais recente
  de cada `codigo_pai` (âncora ADR-0025), essas viraram as canônicas. Em `ingest-lote`,
  `imagem_path` vem só do lote atual e **nunca é herdado** da família anterior (só o
  `ml_picture_id` é), então escaparam justamente os 128 publicados. Dos 7, **2 têm o arquivo no
  Storage** (lote #33). Não é fix de uma linha: `herdarPictureId` zera o id do ML ao enxergar
  imagem nova, então passar o caminho herdado ali **derrubaria a foto de produto publicado**.
  Alternativas: (a) religar por SQL as 29 variações dos 2 produtos; (b) reenviar as fotos no lote
  #45; (c) herdar `imagem_path` com flag que não invalide o `ml_picture_id`
- **Parsing de milhar pt-BR ainda aberto em `/publicados`.** `src/components/variacao-card.tsx` tem
  o mesmo bug corrigido em `src/lib/formato.ts` (`parseNumeroPtBr`): `"1.234"` grava `R$ 1,23`.
  Ficou explicitamente fora do escopo do PR #56
- **`postgres` ficou membro de `estoque_rpc_executor` (baixa severidade, 2026-08-11).** O `grant`
  exigido pelo `alter owner` foi gravado com `grantor = supabase_admin`, e nem a Management API nem
  o `db push` (ambos rodam como `postgres`) conseguem revogá-lo — `no possible grantors`. **O guard
  essencial segue intacto:** `service_role`, `authenticated` e `anon` continuam sem poder assumir o
  role (verificado por `pg_has_role`), então nenhuma via da aplicação escreve saldo direto. Resolver
  exige sessão com `supabase_admin` (suporte Supabase)
- **"Unidades vendidas" lento no Publicados — causa medida, fix adiado por decisão (2026-08-08).**
  O banco **não** é o gargalo (query de vendas 20–35 ms; `ml_vendas` tem ~4,4 MB): `Publicados.tsx`
  usa janela `preset` de 30 dias resolvida como "agora − 30d", timestamp com milissegundos que muda
  a cada montagem, então a `queryKey` do React Query é nova a cada abertura — nunca há cache hit,
  baixa 1155 kB inteiros toda vez e o poll incremental do ADR-0082 nunca entra em ação. Custo por
  visita: 1ª abertura ≈ 2,4 MB, cada reabertura ≈ 1,1 MB. Diego optou por não implementar agora; as
  opções (alinhar a janela ao dia, exigindo adendo ao ADR-0082, ou só cortar payload) estão em
  `TASKS.md`. **Registro de método:** a primeira tentativa criou um índice em `org_id` com
  diagnóstico errado (já existia um desde 05/07) e sem nenhuma medição prévia — o índice é placebo,
  não nocivo, e candidato a drop futuro
- Retry de foto transiente no `CREATE` foi reforçado e validado; o mesmo padrão ainda merece extensão consistente no `UPDATE` quando houver necessidade operacional
- **E4 — publicação real de vertical nova (furadeira) ainda não comprovada ponta a ponta no ML.** Foi validada até Revisão/banco (categoria `MLB189007` + `VOLTAGE` closed-set + publicabilidade); o único CREATE real de prova da reauditoria foi com a família de fita. Decisão (2026-06-15): não forçar um publish sintético; fechar esse fluxo quando uma furadeira real entrar num lote de produção normal.
- `ROADMAP.md` ficou para contexto estratégico; o estado operativo confiável está neste arquivo e em `TASKS.md`

## Proximo foco

**`E5` — Shopee.** O `E6` (orquestração multicanal) e o `E6b` (estoque) já estão em produção, e a
UI multi-marketplace também (2026-07-15, ADR-0077): o worker genérico `publicar-anuncio`, o registry
de canais e o rollout por org já existem, então o E5 é hoje **"preencher o conector"**. A validação
real do E6 ("ML + Shopee simultâneos", D-E6.7) fecha junto com ele.

- [Plano E7](superpowers/plans/2026-07-02-e7-multi-tenancy-org-id.md) — **CONCLUIDO em producao (2026-07-05)**; falta so a Task 17 (limpeza diferida: drop `ml_credentials` + docs de referencia + Graphify) apos ~1 semana estavel
- [Plano E6](superpowers/plans/2026-07-02-e6-orquestracao-multicanal.md) — worker generico `publicar-anuncio`, estado por canal em `anuncios_externos`, caminho ML intocado

## Fontes de verdade

- Checklist operacional: [TASKS.md](TASKS.md)
- Estrategia e fases: [ROADMAP.md](ROADMAP.md)
- Decisoes: [decisions](decisions)
- Historico: [project-history.md](project-history.md)
