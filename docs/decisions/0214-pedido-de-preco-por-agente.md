# ADR-0214 — Pedido de preço preparado por agente, aprovado por administrador no app

**Status:** **Aceito pelo Diego em 2026-12-05**, sem código ainda (próximo: plano curto para OK). Revisada pelo Codex `gpt-6.2-sol` high (3 rodadas, 12 achados altos e 2 médios incorporados; seção "Revisão da proposta").
**Data:** 2026-12-05
**Decisores:** Diego
**Classificação:** CRÍTICA (primeira escrita originada por agente; permissão por chave; preço no marketplace; migration).
**Relaciona:** [0210](0210-acesso-de-agentes-mcp.md) (decisão 4 "Pedido de publicação"; Emendas 6, 7 e 8), [0196](0196-alterar-preco-em-publicados-com-oferta-e-atacado.md) (motor de preço, emenda do par de catálogo), [0195](0195-confirmacao-no-canal-e-divisao-por-estoque.md) (aprovado × confirmado no canal), [0170](0170-central-de-promocoes-ml.md) (promoções), [0055](0055-imposto-por-origem-nacional-importado.md) e [0208](0208-aliquota-com-vigencia.md) (imposto), [0180](0180-cupom-do-vendedor-na-venda.md) (cupom do vendedor), [0212](0212-preco-minimo-de-venda-por-organizacao.md) (preço mínimo de venda), [0178](0178-reajuste-de-preco-em-massa.md) (Reverter, preço fixado).
**Origem:** `docs/superpowers/specs/2026-11-25-api-agentes-v2-solicitacoes-ideias.md`, ideia 3 e seção "Primeira solicitação: mudança de preço". É o passo 4 da v2 ("fatia 2 da API" no vocabulário do Diego), não a fatia 2 da ADR-0210 (OAuth).

---

## Contexto

Até aqui a API de agentes só lê. O Diego quer dizer ao agente "deixe este anúncio pronto para R$ 49,90" e só conferir e aprovar no app. A ADR-0210 (decisão 4) já fixou o princípio: o agente **prepara**; mudar preço no canal é **Pedido de publicação**, que espera aprovação humana na fila do app.

O motor de preço já existe e está em produção: o Reajustar com "Definir preço R$" (ADR-0196, `operacoes-massa`, etapas `preview` e `confirmar`, RPC `reajuste_confirmar`, executor por passos com confirmação no ML, Reverter). Ele já faz: elegibilidade (`motivoInelegivel`), trava de oferta, semáforo com tarifa fresca, rascunho de 30 min, comparação preview × execução (`mudouPrecos`: custo, piso, origem, alíquota, comissão e frete; qualquer diferença termina `mudou`, sem escrita) e "aplicado" só depois de ler o ML.

**Decisões do Diego já tomadas** (2026-11-26, registradas na Emenda 6 da ADR-0210, e no pedido deste passo):

1. Faturamento e lucro só em chave marcada.
2. Pedido sem piso de margem: recusa só margem zero ou negativa, mostrando o número.
3. Pedido aprovado só por administrador da loja.
4. Teto de recálculos caros: 200/dia por loja (o de `vendas`).

## Medição antes de prometer (2026-12-05, só leitura no banco de produção, sem token do Mercado Livre)

**Medido:**

| O quê | Resultado | Fonte e amostra |
|---|---|---|
| MLBs publicados da Zaven | 247 (`anuncios_externos_itens` ativos, não retirados) | SQL, todos |
| Com oferta `started` ou `pending` em promoção vigente ou agendada | 150 de 247 (61%) | `ml_promocao_itens`, foto da sincronização de 04/12 06h10 BRT |
| **Fora de promoção** (o alvo deste passo) | **97 de 247 (39%)** | idem |
| Dos 97, com convite aberto (`candidate`) | 7 | idem |
| Dos 97, com catálogo, atacado ou Kit Virtual | 0, 0 e 0 (a Zaven não tem Kit Virtual publicado) | SQL |
| Cupom do vendedor vigente na Zaven | 2 campanhas `SELLER_COUPON_CAMPAIGN` `started` | `ml_promocoes` |
| Tempo do preview do Reajustar em produção | 10,6 s (201), confirmar 1,5 s, executar 12,8 s | log do gateway, **n = 1** (01/12, outra loja, par de catálogo: 2 linhas) |
| Uso do Reajustar | 3 operações confirmadas em 60 dias (rascunhos vencidos são apagados) | `operacoes_massa` |

**Não medido:**

- A foto das promoções é diária: oferta nova ou encerrada depois das 06h10 não aparece. Por isso a regra abaixo lê as ofertas **ao vivo** na preparação e na aprovação.
- O cadastro dos 97 (custo, origem, dimensão). Última medição: M1 de 26/11, 247 de 247 com número. Não refeito; a ferramenta confere a cada chamada.
- Tempo do preview de **um** MLB de uma cor (a amostra tem 2 linhas e pode incluir partida a frio da edge).

**Inferência (pela leitura do código, não medida):**

- Preparar um pedido custa o mesmo que `publiai_simular_margem` (M1: 0,5 a 0,8 s; 3 leituras e 2 tarifas da cota do agente por cor) mais a leitura das ofertas ao vivo (1 GET em `/seller-promotions/items`, mais 1 por campanha encontrada).
- Recalcular na aprovação é o preview do Reajustar para um MLB: cerca de 5 a 7 GETs no ML (item, `/prices`, ofertas, item de novo no avaliador, tarifa fresca por cor) mais o recálculo da margem do pedido. Tempo esperado: alguns segundos a ~10 s. Como só acontece quando o administrador abre um pedido, o volume é limitado pelo teto de pedidos; não pesa na cota.
- ~~O que dá para prometer: cerca de 4 em cada 10 anúncios~~ — corrigido pela Medição M4 abaixo: dos 97 fora de promoção, só 8 estão ativos.

## Decisão (proposta)

### 1. O que o agente pode fazer

- **Preparar** um pedido de mudança de preço de **um** anúncio, identificado por **MLB exato** (`MLB` + dígitos). SKU, MLBU, família de Ads ou palavras são recusados com `alvo_nao_mlb`: o agente resolve candidatos com `publiai_margem_anuncio`, o usuário escolhe, e só então pede. Busca por palavras nunca vira alvo.
- **Ler o estado** dos pedidos que **a própria conexão** preparou.
- **Nunca** aprovar, publicar, cancelar no lugar do administrador, nem escrever no ML. Nenhuma ferramenta escreve fora da tabela de pedidos.

### 2. Ferramentas novas

**`publiai_pedir_preco`** — argumentos `mlb` e `preco_brl` (validado como na simulação, 2 casas).

Ordem, cada recusa com `estado` próprio e `isError: true`, sem gravar pedido:

1. permissões (seção 3) → `sem_permissao`;
2. `mlb` fora do formato → `alvo_nao_mlb`;
3. teto diário de pedidos da loja (seção 6) → `limite_pedidos`;
4. MLB da conta da conexão (`so-do-vendedor.ts`, Emenda 2) e publicado pelo PubliAI na organização da conexão → `anuncio_indisponivel`;
5. elegibilidade do Reajustar (`motivoInelegivel`: moderado/encerrado, Kit Virtual, família publicando, migração) mais as exclusões deste passo: par de catálogo ou catálogo, atacado (do produto ou da cor), mais de uma cor no MLB → `fora_do_escopo`, com o motivo;
6. ofertas **ao vivo** (o mesmo leitor do Reajustar): qualquer oferta `started` ou `pending`, de qualquer tipo → `em_promocao` (com o fim, se houver); leitura inconclusiva → `indisponivel` ("não foi possível conferir promoções");
7. margem no preço pedido, pela mesma conta de `publiai_simular_margem` (`equilibrioDoMlb`):
   - sem número (custo, origem, alíquota, dimensão, tarifa ausentes) → `sem_numero`, com o motivo; origem nunca presumida;
   - margem ≤ 0 → `margem_nao_positiva`, com o número;
8. preço pedido igual ao atual → `sem_alteracao`.

Passou tudo: grava o pedido e responde `{ estado: "pendente", pedido_id, mlb, antes: { preco_brl, margem_pct, roas_minimo }, depois: { preco_brl, margem_pct, roas_minimo }, expira_em, aviso_cupom, onde_aprovar }`. `aviso_cupom` é fixo: "O cupom do vendedor não entra nesta conta: uma venda com cupom rende menos e pode dar prejuízo." `onde_aprovar` diz a tela, sem link que aprove.

**`publiai_pedido_preco`** — argumento opcional `pedido_id`. Sem ele, os 10 pedidos mais recentes da conexão. Só lê. Pedido de outra conexão ou organização responde igual a inexistente. Devolve só estado, MLB, preço pedido, datas e o motivo em pt-BR; nunca a `foto` nem quem aprovou. **Número financeiro (margem, ROAS mínimo, valor no motivo) só se a chave tiver `margens` vigente nessa chamada**; sem ela, o motivo sai sem número (ex.: "margem zero ou negativa").

### 3. Permissão por chave: `pedir_preco`

- **Nova e separada**, desmarcada na criação e **nunca por omissão** (`PERMISSOES_PADRAO` não muda).
- `publiai_pedir_preco` exige `pedir_preco` **e** `margens` (a resposta mostra margem); `publiai_pedido_preco` exige `pedir_preco`.
- **Revalidada a cada chamada** como `vendas` e `ads` (`permissoesEfetivas`): quem criou a chave tem de continuar administrador ativo da loja; senão `sem_permissao`.
- Migration: um `alter table` trocando o check para `permissoes <@ '{margens,catalogo,vendas,ads,pedir_preco}' and cardinality(permissoes) >= 1`; default intocado; nenhum `update`.
- Tela: quinta caixa, "Pedir mudança de preço (o agente prepara; um administrador aprova no app)", desmarcada.
- Ordem de deploy, como nas Emendas 6 a 8: migration → `agentes` → `agente-conexoes` → merge. No rollback, a edge antiga lê `pedir_preco` como inválido e tranca a chave: fecha, não abre.

### 4. O pedido no banco

Tabela nova `agente_pedidos_preco` (migration com OK):

- `id`, `org_id` (sempre da conexão), `conexao_id` (quem preparou), `ml_item_id`, `preco_pedido`, `criado_em`, `expira_em`;
- `foto` (jsonb): o que o agente viu — preço que o comprador paga, preço base, status, ofertas (vazio), e por cor custo, origem, alíquota, comissão, frete, margem e ROAS mínimo, com `lido_em`;
- `estado`: `pendente | substituido | expirado | cancelado | recusado | desatualizado | aprovado`;
- `decidido_por` (pessoa), `decidido_em`, `motivo` (texto do app, em pt-BR), `operacao_id` (o Reajustar gerado na aprovação).

Regras:

- **Acesso:** a leitura no app segue a regra que já vale para `operacoes_massa` e seus itens: membros da organização leem (RLS por `org_id`). O Reajustar já mostra custo e margem a membros; restringir mais exigiria mudar também a RLS dos itens do Reajustar, fora deste passo. Ninguém grava pelo cliente; só as edges gravam (service role), sempre filtrando `org_id`, inclusive nos vínculos pedido → conexão → operação (`org_id` igual nos três). O MCP nunca devolve a `foto` (seção 2).
- **Reenvio não duplica, por conexão:** índice único parcial `(org_id, conexao_id, ml_item_id) where estado = 'pendente'`. Mesmo MLB e mesmo preço da mesma conexão → devolve o pedido existente. Preço diferente → o anterior vira `substituido` e nasce o novo. Pedido de **outra** conexão para o mesmo MLB nunca é devolvido nem substituído: as duas ficam pendentes e, aprovada uma, a outra fica `desatualizado` no recálculo (o preço mudou). Preparar é uma RPC que pega uma trava transacional pela chave `(org_id, conexao_id, ml_item_id)` (`pg_advisory_xact_lock`), o que cobre também o primeiro envio, quando ainda não há linha para travar; trata antes os pendentes vencidos ou de conexão revogada e só então devolve, substitui ou insere. O índice único continua como última barreira.
- **Validade:** 24 h. Vencido vira `expirado` na leitura ou na abertura; não há tarefa agendada.
- **Conexão revogada ou vencida:** os pedidos pendentes dela não executam; viram `cancelado` ao serem lidos ou abertos.
- **"Confirmado no Mercado Livre" não é estado gravado:** é lido do item do Reajustar (`operacao_id`). `aplicado` → `confirmado_no_ml`; `erro` → `erro_no_ml`, com a mensagem pt-BR de `erro-ml.ts`; `mudou` → `desatualizado`; `bloqueado` (inelegível na execução) → `nao_executado`, com o motivo; em execução → `aprovado`. Todo estado terminal traz o motivo em pt-BR. Uma fonte só, sem sincronização.

### 5. Aprovação no app

- **Onde:** Publicados ganha "Pedidos de agentes (N)" com os pendentes da loja; o sino avisa quando chega um pedido. Abrir o pedido abre o diálogo de alterar preço que já existe, com o MLB e o preço preenchidos.
- **Quem:** só administrador da loja. Sessão de suporte, mesmo `full`, é recusada (diferente do Reajustar comum, por decisão do Diego).
- **Portões do pedido** (função única, chamada ao abrir, ao aprovar e pelo executor antes de cada escrita no ML): pedido da organização do JWT (ou da operação, no executor), conexão não revogada nem vencida, permissão `pedir_preco` e criador da chave ainda administrador ativo, módulo `agentes` ligado, MLB ainda da conta da conexão. Falhou um → pedido `cancelado`, nada escrito.
- **Recálculo ao abrir** (nova etapa `preview_pedido` em `operacoes-massa`, só administrador, sem suporte):
  1. portões do pedido; pedido `pendente` e não vencido;
  2. ofertas ao vivo: qualquer `started` ou `pending`, ou leitura inconclusiva → `desatualizado` ("entrou em promoção" ou "não foi possível conferir promoções");
  3. catálogo, atacado e número de cores de novo (seção 2, passo 5);
  4. margem do pedido recalculada **com tarifa fresca** (a mesma conta de contribuição da preparação, sem cache); qualquer insumo ausente (custo, origem, alíquota, dimensão, tarifa) bloqueia, sem inferência; preço do comprador, preço base ou insumo diferente da `foto` (centavos, por cor) → `desatualizado`, mostrando o que mudou; margem ≤ 0 → `desatualizado`, com o número;
  5. sem mudança: `montarPreview` com `definir` no preço do pedido. Os insumos que o próprio preview leu (custo, origem, alíquota, comissão e frete, por cor, em centavos) têm de ser **iguais aos da `foto` e aos do recálculo do passo 4**; diferente → `desatualizado`. Assim o rascunho, que é a referência do executor, guarda exatamente os números validados e mostrados ao administrador, e o executor (`mudouPrecos`) barra qualquer mudança depois disso. O resultado também tem de ser **exatamente um item elegível, sem linha-par, com um único passo `base`** (sem faixas, oferta ou saída); qualquer outra forma (o anúncio pode ter mudado entre a comparação e o preview) → `desatualizado`. O preço base que o próprio preview leu (`preco_anterior`) também é comparado com a `foto`: diferente → `desatualizado`, para o rascunho nunca adotar como referência um preço que ninguém validou. O rascunho nasce **ligado ao pedido** (`operacoes_massa.pedido_id`, coluna nova).
- **Rascunho de pedido só se confirma pela aprovação.** A etapa `confirmar` genérica recusa operação com `pedido_id`; assim o suporte `full`, que confirma Reajustar comum, não aprova pedido por outra rota. `retomar` de operação com `pedido_id` também é só de administrador ativo, sem suporte, e roda os portões antes de republicar.
- **Antes e depois na tela:** preço, margem do pedido e o semáforo do Reajustar (régua do piso da planilha, ADR-0212), com o aviso do cupom. 🔴 continua pedindo a confirmação de risco do Reajustar. ⚪ ainda pode aparecer com margem do pedido positiva, porque o semáforo depende do `PRECO` da planilha, que a margem de contribuição não usa: a tela diz "sem piso da planilha" e pede a confirmação `sem_dado` que a RPC já exige. Não bloqueia: a trava financeira do pedido é a margem.
- **Aprovar:** etapa própria `aprovar_pedido` (só administrador ativo, sem suporte), que roda os portões e chama uma RPC. A RPC trava a linha do pedido (`for update`), confere `pendente`, validade e que o rascunho é o ligado ao pedido; aplica a mesma lógica de `reajuste_confirmar` (inclusive a reserva do MLB, que barra operação em andamento) e só então grava `aprovado`, `decidido_por` e `operacao_id`, tudo na mesma transação. Repetir (duas abas, clique duplo, falha da fila depois do commit) devolve a **mesma** operação e a reenfileira com o dedup que já existe; o segundo rascunho fica sem uso e vence.
- **Antes do PUT, o executor reaplica a regra do pedido** em operação com `pedido_id`, nesta ordem: portões do pedido; escopo (um item, sem par, só o passo `base`, sem atacado, e **não catálogo**: anúncio que virou catálogo sem par também sai); margem do pedido com tarifa fresca ≤ 0 ou insumo ausente → `mudou`; **por último**, imediatamente antes do PUT, as ofertas: qualquer `started` ou `pending` (inclusive inconclusiva) → `mudou`, sem escrita, mesmo com o preço acima da oferta (o Reajustar comum aceitaria). Depois das ofertas, **os portões do pedido de novo** (leitura no banco, milissegundos): uma revogação durante as leituras no ML ainda impede o PUT. Ler ofertas e portões por último encurta a janela, que no executor comum inclui os segundos das tarifas. O executor já compara a avaliação do preview com a da execução.
- **Revogação depois de aprovado:** portão que falha no executor encerra o item sem escrita, pelo caminho que já existe (`mudou`/`bloqueado`), e a reserva do MLB é liberada. Se já houve PUT pedido (`escrita_pedida`), a conferência no ML continua (só leitura) até o desfecho, mas nenhuma escrita nova é feita. Falha da fila depois do commit com a chave já revogada: o `retomar` do administrador roda os portões e, falhando, encerra a operação sem escrita, liberando a reserva, em vez de ficar travado.
- **Janela restante (aceita):** a leitura no ML e o PUT são chamadas separadas; o ML não tem escrita condicional. Oferta criada nesses milissegundos não é vista, como em todo Reajustar (ADR-0196, emenda de 30/11, P3). Revogação da chave confirmada entre o último portão e o PUT também não é vista. Edição manual de preço feita no Mercado Livre durante as leituras finais (preços, depois ofertas) também não é vista, porque o ML não tem escrita condicional; o Reverter do Reajustar continua disponível.
- **Recusar:** etapa `recusar_pedido` (só administrador), com motivo opcional → `recusado`.
- `preco_editado_pelo_operador` fica marcado como em todo Reajustar (ADR-0178, decisão 3): o próximo UPDATE da planilha não volta o preço. O Reverter do Reajustar continua disponível para o administrador.

### 6. Custo e limites

- **Teto de pedidos:** 20 por dia por loja, contador próprio `agt:` no Redis, que fecha quando o Redis falha. Pedido recusado na validação também conta (impede usar o pedido como simulador sem cota).
- A preparação consome a cota de leituras e tarifas do agente, como a simulação. O teto de 200/dia de recálculos caros é o de `vendas` e não se aplica aqui.
- O recálculo da aprovação roda na sessão do administrador e não consome a cota do agente.

### 7. Auditoria

- `agente_chamadas`: `ferramenta`, `alvo` = MLB, `resultado` = estado devolvido (`pendente`, `em_promocao`, `margem_nao_positiva`…). Nunca o preço nem o título.
- O pedido guarda quem preparou (`conexao_id`) e quem decidiu (`decidido_por`); o Reajustar gerado guarda `criado_por` = quem aprovou. Suporte é recusado, então não há auditoria de suporte neste caminho.

### 8. Instruções do `initialize`, descrições, teste e guias

- Linha nova: "'Deixe este anúncio a R$ X' ou 'prepare o preço': `publiai_pedir_preco` com o MLB escolhido. Nada muda no Mercado Livre até um administrador aprovar no app; diga isso. Estado depois: `publiai_pedido_preco`."
- Na descrição de `publiai_pedir_preco`: "Prepara, não publica. Só MLB escolhido pelo usuário; anúncio em promoção é recusado."
- O teste do `initialize` cobra os dois nomes; `docs/reference/acesso-de-agentes.md` e `docs/reference/api-agentes.md` no mesmo commit.

## Medição M4 (2026-12-05, com OK do Diego, token de ML da Zaven, só GET)

Script local (Mac → banco de produção só leitura e API do ML só GET; sem Redis, sem renovar token, sem gravar nada) rodando o código real das duas contas: `detalheEquilibrioDoMlb` (margem do agente) e `projetarItem` (avaliação do Reajustar), no preço atual, com a **mesma tarifa** lida uma vez por cor. 22 GETs no ML (16 da paridade, 5 do status, 1 recusado com 403 por usar a rota antiga de multiget).

**Medido:**

- **Paridade: 10 de 10 iguais.** Amostra de 10 MLBs fora de promoção, escolhidos por `md5(mlb)`, todos de uma cor. Custo, líquido e margem idênticos em centavos (margem de 25,86% a 53,03%); semáforo 🟢 nos 10; modo `liquido`.
- **Status ao vivo dos 97 fora de promoção: 89 `paused`, 8 `active`.** A ausência de promoção vem quase toda de anúncio pausado.

**Não medido:** paridade em modo `preco_venda` (ADR-0212), em MLB de várias cores, com custo de kit escalado e com tarifa em cache (o agente usa cache; a medição usou a mesma tarifa nas duas contas, então compara fórmula e cadastro, não idade da tarifa).

**Inferência:**

- Com cadastro e tarifa iguais, as duas contas dão o mesmo líquido; a divergência possível vem da tarifa em cache do lado do agente, que a regra da seção 5 já cobre (tarifa fresca na aprovação e antes do PUT).
- **O que dá para prometer hoje na Zaven:** pedido em **8 anúncios ativos** e em 89 pausados (o Reajustar aceita pausado; o preço vale quando reativar). Todo o resto está em promoção. O número muda com as campanhas.

## Dois números

O agente vê a **margem de contribuição** (`equilibrioDoMlb`, a de toda a API). A tela do Reajustar mostra o **semáforo** (líquido × piso, ou preço × PRECO no modo da ADR-0212), calculado por `criarAvaliador`. São contas diferentes sobre os mesmos insumos. Na M4 deram o mesmo líquido em 10 de 10 (mesma tarifa); a divergência que resta é a tarifa em cache do agente.

**Proposta:** a trava (margem ≤ 0 e insumo ausente) usa só a margem do pedido, com tarifa fresca, na aprovação e antes do PUT. O semáforo fica como régua do piso da planilha. A tela mostra os dois, rotulados ("margem do pedido" e o semáforo de sempre). A trava vale **sem cupom**: uma venda com cupom do vendedor pode dar prejuízo mesmo com margem do pedido positiva (ADR-0180); o aviso diz isso.

## Revisão da proposta (2026-12-05)

Codex `gpt-6.2-sol` high, leitura do repositório, 1 rodada. Veredito REVISAR, com 5 achados altos, todos incorporados acima:

1. **Autorização até o PUT:** o `confirmar` genérico aceita suporte `full` e o executor não olha a conexão do agente → rascunho ligado ao pedido, `confirmar` genérico recusa, etapa `aprovar_pedido` só de administrador, portões repetidos na aprovação e antes de cada escrita.
2. **Deduplicação cruzava conexões** e a RLS dava a `foto` a qualquer membro → índice por conexão, sem policy de leitura no cliente, MCP só com o estado.
3. **Idempotência era por operação, não por pedido** → RPC com trava na linha do pedido, mesma operação no retry, preparação serializada.
4. **Oferta nova depois da abertura passaria** (o Reajustar aceita preço acima da oferta) → executor reaplica a regra "nenhuma oferta" antes do PUT; janela de milissegundos aceita.
5. **O semáforo não garante a margem** (o MCP pode usar tarifa em cache; o Reajustar aceita 🔴 e ⚪) → margem do pedido com tarifa fresca na aprovação e antes do PUT; insumo ausente bloqueia; trava declarada sem cupom.

Rodada 2 (mesmo revisor), veredito REVISAR, incorporados:

6. **Itens do rascunho e `retomar`:** os itens do Reajustar já são legíveis por membros, e o suporte `full` poderia retomar → leitura alinhada à regra existente de `operacoes_massa` (decisão explícita acima); `retomar` de pedido só por administrador, com portões.
7. **Primeiro envio concorrente:** `for update` não trava linha inexistente → trava transacional pela chave.
8. **Escopo e oferta antes do PUT:** o preview relê o anúncio e pode trazer par ou faixas; o executor lia ofertas antes das tarifas → exigência de um item com um passo `base`, e ofertas lidas por último.
9. (média) **⚪ com margem positiva** → tela e confirmação `sem_dado` definidas.
10. (média) **`bloqueado` sem mapa** → estado `nao_executado` com motivo.

Rodada 3, veredito REVISAR, incorporados:

11. **Preço base mudando entre a comparação e o preview** → o `preco_anterior` do preview também é comparado com a `foto`.
12. **Catálogo sem par** escapava do escopo antes do PUT → excluído.
13. **Revogação durante as leituras no ML** → portões de novo logo antes do PUT.
14. **Fila falhando depois do commit com a chave revogada** prendia a reserva → encerrar sem escrita e liberar; PUT incerto só é conferido.

Rodada 4 (ADR já aceita), "COM RESTRIÇÃO", incorporados sem mudar decisão do Diego:

15. **Margem vazando pelo estado** numa chave que perdeu `margens` → número só com `margens` vigente.
16. **Custo mudando entre o recálculo e o rascunho** → insumos do preview iguais aos da `foto` e do recálculo, senão `desatualizado`.

Antes: o padrão das emendas anteriores é até 3 rodadas na proposta; o código passa por revisão independente própria antes do merge.

## Fora deste passo

- Agente aprovar ou publicar; pedido em lote; anúncio em promoção; pausar e reativar; promoção; qualquer escrita em Ads.
- Par de catálogo, atacado, Kit Virtual e MLB com mais de uma cor (o Reajustar aceita alguns; o pedido não, para o primeiro passo ser estreito).
- Aviso no Telegram de pedido novo; "o que aprovei e o canal ainda não confirmou" como ferramenta.

## Alternativas descartadas

- **Executor próprio para pedidos:** duplicaria a trava de oferta, a confirmação no ML e o Reverter. O pedido só alimenta o Reajustar.
- **Usar o rascunho do Reajustar como pedido:** vale 30 min, é apagado no preview seguinte e fica escondido da tela (`useOperacoes.ts`).
- **Recusar o segundo pedido do mesmo MLB:** obrigaria o usuário a ir ao app só para descartar o anterior.
- **Aprovar no chat (link ou botão disparado pelo agente):** proibido pela spec; o login é da pessoa.
- **Piso de margem:** decisão do Diego, sem piso; só ≤ 0 recusa.

## Decisões do Diego (2026-12-05)

- Validade do pedido: **24 h**.
- Teto: **20 pedidos por dia por loja** (todas as chaves somadas; recusados contam).
- Segundo pedido do mesmo MLB, mesma conexão, outro preço: **substitui o anterior**.
- Permissão: **`pedir_preco`**.
- Escopo: **só fora de promoção** (ativo ou pausado), mesmo com 8 ativos na Zaven hoje; promoção fica para um passo próprio depois do primeiro uso real.

## Pedido de OK (histórico)

1. **Aprovar esta ADR** ou ajustá-la. Escolhas com recomendação:
   - validade do pedido: **24 h** (recomendado);
   - teto: **20 pedidos por dia por loja** (recomendado);
   - segundo pedido do mesmo MLB com outro preço: **substitui o anterior** (recomendado);
   - nome da permissão: **`pedir_preco`** (recomendado).
2. ~~Medição M4~~ feita (seção "Medição M4"). **Decisão nova pedida:** com só 8 anúncios ativos fora de promoção, manter o escopo (fora de promoção, ativo ou pausado) ou abrir já para anúncio em promoção com o preço base acima da oferta (regra do Reajustar)? Recomendado: **manter**, e avaliar a promoção num passo próprio depois do primeiro uso real.
3. Mudança em `_shared/operacoes/reajuste/executar.ts` exige redeployar toda edge que o importa (lista por grep no plano). Depois: plano curto, TDD, revisão independente do código (Codex Sol high, versão mais recente) antes do merge. Migration, deploy das edges (`agentes`, `agente-conexoes`, `operacoes-massa`) e merge, cada um com OK. Teste de aprovação real só com o seu OK, num anúncio que você escolher.

## Relacionadas

- [ADR-0210](0210-acesso-de-agentes-mcp.md), [ADR-0196](0196-alterar-preco-em-publicados-com-oferta-e-atacado.md), [ADR-0195](0195-confirmacao-no-canal-e-divisao-por-estoque.md), [ADR-0212](0212-preco-minimo-de-venda-por-organizacao.md)
- Spec: `docs/superpowers/specs/2026-11-25-api-agentes-v2-solicitacoes-ideias.md`
