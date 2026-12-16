# ADR-0212 — Preço mínimo de venda como significado da coluna PRECO, por organização

**Status:** Aceito (2026-12-03). Decisões fechadas com Diego em sessão de grilling (2026-12-02); revisão independente Codex gpt-6.2-sol high aprovada; no ar desde 2026-12-03 (main `9e3ed0de`), ligado em uma organização.
**Decisores:** Diego
**Refina:** [ADR-0020](0020-estrategia-de-preco-liquido-minimo.md) (PRECO = líquido mínimo), só para as organizações com o parâmetro ligado.
**Classificação:** CRÍTICA (migration + caminho de preço em promoção no marketplace). Revisão independente obrigatória antes do merge.

## Contexto

Pelo ADR-0020, a coluna `PRECO` da planilha (`variacoes.preco`) é o **líquido mínimo**: o menor valor que a
organização aceita receber depois de comissão, frete e imposto. Todo semáforo (🟢/🟡/🔴) compara o líquido com
esse piso.

Uma organização cliente preenche `PRECO` com outro significado: o **preço mínimo de venda** no Mercado Livre,
ou seja, o menor preço que o comprador pode pagar. Medido pelo líquido, o "até onde ir" das promoções para
bem acima da tabela dela, e o operador não sabe até onde descer. Além disso, o resumo gerencial conta como
"abaixo do mínimo" vendas que estão dentro da tabela.

## Decisão

1. **Parâmetro por organização**: `configuracoes.piso_planilha` assume `'liquido'` (padrão, comportamento atual)
   ou `'preco_venda'`. Só o administrador da plataforma liga ou desliga, na Central de controle, na tela da
   organização. A organização não vê a chave. Desligar volta ao ADR-0020 sem mexer em dado.
2. **Comparação no modo `preco_venda`**: o classificador recebe o preço pago **e** o líquido, nesta ordem:
   🔴 se líquido < `CUSTO` (igual ao modo padrão, sempre checado primeiro); 🟢 se preço pago ≥ `PRECO`;
   senão 🟡. Ficam no mesmo ponto as três cópias que existem hoje (front, `_shared/preco/semaforo.ts`,
   `promocoes/projecao.ts`), cobertas pelo teste de paridade. O fallback `piso ?? custo` não pode comparar
   preço com custo: sem `PRECO` cadastrado, só o 🔴 pelo líquido vale.
3. **Promoções, "até onde ir"**: o limite é o maior entre (a) `PRECO`, comparado direto com o preço, sem
   gross-up; e (b) o menor preço cujo líquido cobre o custo, calculado pelo ponto fixo de tarifa que já
   existe e só nessa parte. Tudo dentro da faixa do ML. Se `PRECO` passa do topo da faixa
   (`preco_max`), vale o motivo `nenhum`, como hoje. Em seguida vale a trava de R$ 19 que já existe
   (`PRECO_MIN_PROMOCAO`), sem mudança. O preço comparado é o preço avaliado (oferta ou sugerido), nunca o
   preço original.
4. **Resumo gerencial (Telegram) e cartão `abaixo_minimo` do `publiai_meu_dia`**: compara o valor pago por
   unidade (`venda ÷ quantidade`, já descontado o cupom do vendedor) com `PRECO`. Os destinatários não mudam.
5. **Reajuste em massa e operações em massa de promoção**: seguem a mesma comparação do item 2. No reajuste
   ela vale para o preço base, o preço da oferta **e cada faixa de atacado** (preço unitário). Uma faixa de
   atacado abaixo de `PRECO` fica 🟡.
6. **Kit de N unidades**: o mínimo é N × `PRECO` do produto base, a escala que já existe em
   `promocoes/cadastro.ts`. Kit próprio, que tem o seu `PRECO` cadastrado, usa esse valor. O resumo
   gerencial aplica a mesma escala: a venda de um anúncio de N unidades é comparada com N × `PRECO`, e
   não com o `PRECO` buscado pelo código do kit.
6a. **Modo marcado na projeção**: a projeção gravada da promoção (e o reaproveitamento em
   `promocao-simulacao.ts`) guarda o modo usado. Se o modo mudar, a projeção não é reaproveitada.
7. **Rótulos**: no modo `preco_venda`, "mín. líquido" / "líquido mínimo" viram "preço mín. venda" nas
   telas de promoção e de estoque.

## Regras de implementação (emendas da revisão Codex gpt-6.2-sol, 2026-12-02)

E1. **Proteção da coluna.** `piso_planilha` tem `CHECK (piso_planilha in ('liquido','preco_venda'))`,
    `NOT NULL DEFAULT 'liquido'`. Um trigger `BEFORE INSERT OR UPDATE` em `configuracoes` recusa valor
    diferente do atual (ou do default, no INSERT) quando quem grava não é administrador da plataforma,
    no padrão de `20261109122959_configuracoes_ai_model_galeria.sql`. A coluna entra no `GRANT SELECT`:
    não é segredo, o front precisa dela para trocar os rótulos. "Oculta" quer dizer que não há controle na
    tela da organização.
E2. **Leitura do modo.** Cada edge lê o modo uma vez por execução, pelo `org_id` do contexto autenticado
    ou do job assinado: `sincronizar-promocoes` (worker), `operacoes-massa` (validar, simular, executar e
    reajuste), `resumo-diario` e `agentes` (resumo compartilhado). Em `validar`, a leitura vem antes do
    atalho de preço idêntico. Linha ausente = `liquido`. Erro de leitura = falha da execução, nunca
    `liquido` em silêncio.
E3. **Sem `PRECO` no modo `preco_venda`.** Com custo e tarifa, o 🔴 pelo líquido é calculado. Sem 🔴, a cor
    fica sem 🟢/🟡, com o motivo `sem_preco_minimo` ("Sem preço mínimo cadastrado", E11) e sem "até onde ir". O fallback `piso ?? custo`
    fica só no modo `liquido`.
E4. **"Até onde ir" conferido no preço final.** Depois de `max(PRECO, empate)` e da trava de R$ 19, o
    líquido é conferido de novo na tarifa do preço final. Se ficar abaixo do custo, o ponto fixo continua a
    partir dali. Com `preco_max < 19`, vale a regra de hoje. O motivo `qualquer` só aparece quando todo
    preço da faixa, já com a trava, atende às duas condições. O tooltip de "nenhum preço" ganha um motivo
    próprio ("abaixo do preço mínimo de venda" × "não cobre o custo"), e não reaproveita `custo > piso`.
E5. **Troca de modo.** A projeção gravada, a simulação exata do modal e o detalhe guardam o modo, e só são
    reaproveitados com o mesmo modo, inclusive em respostas que ainda estavam em processamento. Trocar o
    parâmetro invalida a rodada de sincronização em curso e enfileira a ressincronização das promoções da
    org; os totais gravados (cartões, sugestões, alertas de prazo) se recalculam por ela. A prévia do
    reajuste guarda o modo; executar com modo diferente exige nova prévia. O cache do `meu_dia` usa o modo
    na chave.
E6. **Reajuste e atacado.** A comparação vale para cada faixa de atacado **escrita pela operação**, em preço
    unitário. Faixas vigentes que a operação não toca não são avaliadas. Como hoje, 🟡 continua elegível,
    com aviso; só 🔴 bloqueia.
E7. **Kit no resumo gerencial.** O piso de venda de um item vendido é resolvido pelo mesmo vínculo usado
    nas promoções (`resolverPack`, com N e a exceção do kit próprio), a partir do anúncio/variação da
    venda. Resolução ambígua ou sem vínculo: o item não entra como 🟡 (só o 🔴 pelo líquido vale). Na
    dúvida, prefere-se não alertar a alertar errado.
E8. **Paridade.** O teste de paridade passa a cobrir as três cópias, inclusive a do resumo do Telegram,
    com resultados esperados nos dois modos.

### Rodada 2 do Codex (2026-12-02)

E9. **Quem grava o modo.** A única escrita é pela edge da Central de controle (`platform-admin`), que exige
    super-admin ativo (`platform-admin/auth.ts`) antes de gravar com `service_role`. O trigger do E1 barra
    as demais escritas autenticadas.
E10a. **Emenda (2026-12-03, rodada de correção 2).** O front exibe a cor e o "até quanto" pela régua gravada em cada
    cor da projeção (`modo_piso`), sem depender de o modo da org ter carregado. Projeções de outro modo são corrigidas pela
    ressincronização. O back nunca decide por elas: `semaforoReal` recalcula pela tarifa exata, e o reajuste exige nova
    prévia. Em `preco_venda`, o "até quanto" da linha é um só, conferido em todas as cores, ou fica vazio. 🔴 decide a cor
    da linha antes da trava `sem_preco_minimo`. O texto abaixo vale para o back.
E10. **Projeção de outro modo nunca é lida.** Projeção, simulação, prévia de reajuste e cache do `meu_dia`
    gravados com modo diferente do atual são tratados como inexistentes (falham fechado) por quem os lê,
    inclusive o worker do reajuste e suas retomadas. Isso cobre a escrita tardia de um worker antigo sem
    trava transacional: o que ele gravar no modo velho é ignorado e sobrescrito pela ressincronização. O
    alerta de prazo de uma rodada que já começou pode sair com a contagem anterior uma vez; isso é aceito.
E11. **Rótulo sem `PRECO`.** No modo `preco_venda`, custo conhecido sem `PRECO` mostra "Sem preço mínimo
    cadastrado", e não "Sem custo no PubliAI".
E12. **Degraus de tarifa.** A perna do custo usa o mesmo ponto fixo de hoje, com a mesma limitação nos
    degraus de tarifa (fixa e frete), já existente no modo `liquido` e fora do escopo deste ADR. A perna
    `PRECO` não depende de tarifa.
E13. **Reajuste: só muda a classificação.** O ADR troca apenas a regra que separa 🟢 de 🟡. O tratamento de
    🔴 (segue com confirmação) e de indisponível (confirmação própria), no RPC e no executor, não muda.
E14. **Kit no resumo gerencial (substitui E7).** A venda não traz quantas unidades vêm no anúncio. No modo
    `preco_venda`, o 🟡 do resumo vale só para venda de anúncio de uma unidade, cujo SKU tem `PRECO`. Venda
    de kit criado no PubliAI (virtual, vinculado ou pack de N) não entra como 🟡; o 🔴 pelo líquido continua.
    Kits com SKU próprio na planilha, com `PRECO` próprio, são anúncios de uma unidade e entram. Medir kit no
    resumo fica para quando a venda trouxer o vínculo do kit.

### Ajustes do plano (2026-12-02, leitura do código)

- **E9 (substitui).** O padrão para configuração por org que só o super-admin muda é o do modelo da galeria
  (`ai_model_galeria`): seção em Configurações que só aparece para super-admin em sessão de suporte, com
  gravação direta em `configuracoes` e o trigger do E1 (`is_super_admin()`) como única porta. A chave fica
  em Configurações → Preços, visível só para o super-admin. Não há edge nova.
- **E9 (emenda 2026-12-03, substitui o item acima).** A chave mudou para um card "Preço mínimo de venda" na aba
  Configurações da Central da organização (super-admin, sem sessão de suporte), no padrão dos outros parâmetros
  por org. A escrita passa pela ação `set_piso_planilha_org` da edge `usuarios` (gate de plataforma, auditoria
  em `platform_audit_events`); o trigger do E1 segue como trava no banco. Depois de gravar, a ação publica a etapa de
  lista da org no QStash duas vezes (E5): agora e com atraso de 35 min, depois da trava da lista (5 min) e do
  vencimento das reservas de leitura (30 min). Uma rodada em curso no modo antigo não é interrompida (forçar a
  trava abria corrida entre a lista antiga e a nova); a rodada atrasada regrava tudo no modo novo, e até lá a
  projeção de outro modo nunca decide no back (`semaforoReal` → exato; reajuste exige nova prévia). `list_orgs` devolve o modo de cada org; leitura falha chega como `null` e o card
  bloqueia o salvar. A linha em Configurações → Preços foi removida.
- **Ponto único de leitura do modo.** O modo viaja no `Cadastro` das promoções
  (`carregarCadastro(admin, orgId, modo)`) e é carimbado em cada `ProjecaoCor` como `modo_piso`. Ads e
  margens do MCP chamam `carregarCadastro` sem modo, ficam em `liquido` e não mudam.
- **E4 (tooltip).** Não há motivo novo; no modo `preco_venda` o texto do "nenhum preço" vira "Nem o maior
  preço da faixa atinge o preço mínimo de venda e cobre o custo."
- **E5 (cache do `meu_dia`).** O cache de 10 minutos não leva o modo na chave. Depois de uma troca, o cartão
  pode ficar até 10 minutos no modo antigo; isso é aceito, porque a troca é rara e feita pelo super-admin.
- **E14 (simplifica).** Sem código de kit no resumo: venda de kit criado no PubliAI ou não acha o `PRECO`
  pelo código (sem 🟡), ou é comparada com o `PRECO` de uma unidade, menor que o preço de um kit de N. As
  duas formas só deixam de alertar, nunca alertam errado.
- **Item 6 (emenda 2026-12-04, kit criado no PubliAI).** A criação de kit (vinculado, com variação, pack de N)
  grava o **preço de venda** escolhido pelo operador em `variacoes.preco`, o mesmo campo do `PRECO` da
  planilha. O cadastro das promoções tratava esse kit como "kit próprio" e usava o preço de venda como
  mínimo (caso real: kit de 4 vendido a R$ 100 com mínimo R$ 100, quando a base tem `PRECO` R$ 6,92).
  Agora, família com `kit_base_codigo_pai` e `kit_multiplicador` N ≥ 2 tem mínimo = N × `PRECO` da base
  (`familias.codigo_pai` = `kit_base_codigo_pai`, mesma cor; sem casar a cor, só quando todas as cores da
  base têm o mesmo `PRECO`). Kit com variação (`kit_variacao_skus` + `kit_variacao_componentes`): mínimo =
  Σ quantidade × `PRECO` de cada peça, pelo código exato (zeros à esquerda distinguem SKUs). Base reenviada
  em vários lotes: vale só a família mais recente (`criado_em`, com microssegundos), para a base do kit e para
  cada peça do kit com variação, como no estoque (`estoque/kit.ts`). Base ausente ou sem `PRECO` → sem mínimo (⚪), nunca o preço de venda. Kit com
  linha própria na planilha (sem `kit_base_codigo_pai`) segue com o próprio `PRECO`. Vale nos dois modos:
  no `liquido`, o líquido mínimo do kit também era o preço de venda. Ponto único: `montarCadastro`
  (`_shared/promocoes/cadastro.ts`), usado por promoções, operações em massa, Ads e margens do MCP.
  **Emenda 2026-12-16:** Kit Virtual publicado também soma Σ quantidade × `PRECO` das peças (mais custo,
  origem e medidas compostos); detalhes na emenda de mesma data do ADR-0154.

- **Item 6 (emenda 2026-12-06, telas).** O editor de "Criar kit" (kit vinculado) mostra, no modo `preco_venda`,
  o mínimo N × `PRECO` da base (`variacoes.preco` da família aberta) e avisa abaixo dele, sem bloquear. O
  preview do Aderir mostra o piso gravado na projeção (maior entre as cores), como o "Ver cores".

## Fora do escopo (fica no líquido mesmo com o parâmetro ligado)

- Tela de revisão, preço sugerido na publicação (`process-familia`, gross-up) e semáforo da publicação.
- Viabilidade e extensão do navegador.
- Margem e ROAS mínimo de Ads e do MCP (não usam `variacoes.preco`).

## Consequências

- O semáforo passa a ter dois comparadores, escolhidos pelo parâmetro da organização. A regra fica num único
  ponto por lado (`calcularSemaforo` no front e no back), que recebe o modo e o preço.
- Toda leitura de `variacoes.preco` como piso nas rotas em escopo precisa conhecer o modo da organização:
  `promocoes/sincronizar.ts`, `operacoes/validar.ts`, `operacoes/reajuste`, `notificacoes/gerencial/resumo-io.ts`
  e o espelho no front (`src/lib/operacoes.ts`, preview e simulação de promoção).
- Projeções de promoção já gravadas ficam no modo antigo até a próxima sincronização. Com o modo marcado
  (6a), elas não são reaproveitadas no modo errado, mas ao trocar o parâmetro é preciso ressincronizar as
  promoções da organização.
- Uma operação de reajuste aberta antes da troca de modo não executa: exige nova prévia (E5, E10).
- Revisão: Grok 4.7 xhigh, 2026-12-02, APROVAR COM RESSALVAS. As ressalvas foram incorporadas nos itens
  2, 3, 5, 6 e 6a.

## Como reverter

Desligar o parâmetro da organização (`piso_planilha = 'liquido'`). Para remover o recurso: tirar o ramo
`preco_venda` dos pontos listados e a coluna.
