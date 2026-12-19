# ADR-0219 — Filtros facetados, Exibição de colunas e views salvas em todas as telas

**Status:** Aceito (2026-12-06). F0 (generalização) em implementação.
**Decisores:** Diego
**Relacionadas:** [ADR-0218](0218-views-salvas-e-filtros-facetados-publicados.md) (o padrão, nascido no Publicados), [ADR-0027](0027-multi-tenancy-organizations.md) (escopo por org), [ADR-0043](0043-fluxo-canonico-de-migrations.md) (migrations só via CLI).
**Classificação:** F0 CRÍTICA (migration + RLS). Fatias de tela: MODERADAS, exceto F3 (saque), F4 (aderir/sair de promoção) e F9 (publicar), CRÍTICAS por ação em massa. Plano e cada fatia: revisão Fable 5.2 + Codex Sol (pedido do Diego).

## Contexto

O ADR-0218 criou no Publicados o padrão de filtros facetados (é / não é, contagem, vários valores),
Exibição de colunas (ocultar, arrastar, restaurar) e views salvas (pessoais, por usuário + org, com favorita).
Diego quer o mesmo padrão em todas as telas com lista filtrável. O mapeamento de 06/12 achou 9 telas
candidatas, todas filtrando no cliente sobre o conjunto já carregado (contagem por opção é barata), com
filtros de escolha única em `useState` que somem ao recarregar.

A implementação do Publicados é presa à tela: `ExibicaoColunas` importa as colunas do Publicados, o hook
lê `publicados_views` e a RPC de favorita é `publicados_view_favoritar`.

## Decisão

1. **Uma tabela de views para todas as telas: `telas_views`**, com coluna `tela` (texto, formato
   `^[a-z0-9-]{1,40}$`, sem lista fechada: tela nova não exige migration). Mesmo modelo do ADR-0218: RLS por
   `user_id` + org ativa, escrita exige `can_write_current_org()`, grants por coluna (cliente manda só
   `org_id`, `tela`, `nome`, `config`; `tela` não muda no UPDATE). Nome único e favorita única passam a ser
   por **usuário + org + tela**. RPC `telas_view_favoritar(p_org, p_tela, p_id)` com a mesma trava.
2. **Migração do Publicados em dois passos**, para não haver janela com a tela quebrada:
   (a) cria `telas_views` e copia `publicados_views` com `tela = 'publicados'` (mesmos ids);
   (b) depois do deploy e da validação em produção, um **portão**: com as duas tabelas travadas (`access exclusive`),
   compara por id, user_id, org_id, nome, config e favorita; qualquer diferença aborta o push (resolve-se à mão); igual → apaga `publicados_views` e
   `publicados_view_favoritar`. Nada é sincronizado nem perdido em silêncio.
3. **Componentes genéricos:** `FiltroFacetado` (já era), `ExibicaoColunas` recebe a definição de colunas da
   tela e os rótulos das colunas fixas por props, `AbasViews` só troca o tipo importado. Hooks
   `useViews(tela, normalizar)` e `useViewsDaTela` (o bloco de views do Publicados, com as armadilhas já pagas).
   Cada tela mantém o próprio formato de URL e a própria chave canônica de "modificada".
4. **A URL é a verdade dos filtros** (emenda do ADR-0218) em todas as telas: valores repetidos +
   `nao=<faceta>`; links antigos de cada tela continuam valendo.
5. **Ordem:** F0 generalização (sem mudança visível) → Vendas SKU → Estoque → Financeiro Detalhe →
   Promoção Detalhe → Faturamento Vendas → Reposição → Pulse Radar → Ads → Revisão (só filtro facetado,
   sem views: a tela é por lote). Uma tela por fatia, merge a cada fatia.
6. **Fora do padrão:** Admin (Organizações e Auditoria: filtro no servidor, uso só da plataforma) e
   Pulse Sonar (filtros numéricos). Também as telas sem lista filtrável (Lotes, Vitrine, Dashboard,
   Financeiro, Dossiê do SKU, Configurações, Suporte, Galeria IA, Viabilidade).

## Alternativas descartadas

- **Uma tabela por tela:** cada tela nova repetiria migration, RLS, grants e RPC — e a revisão crítica.
- **Apagar `publicados_views` na mesma migration:** quebra as views no intervalo entre o `db push` e o
  deploy da Vercel.
- **Upsert de ressincronização no passo (b):** ressuscitaria view apagada e poderia violar os índices únicos.
- **View de compatibilidade atualizável com o nome antigo:** mais SQL crítico (grants por coluna, default de
  `tela`, RPC delegando) para proteger 1 view de 1 usuário; o portão com trava já impede perda (bundle antigo em aba ou PWA só
  perde as abas de view depois do drop, com erro visível).
- **Lista fechada de telas no CHECK:** obrigaria migration a cada fatia sem ganho de segurança (a RLS já
  isola por usuário + org; o pior caso é o próprio usuário gravar lixo numa tela que não existe).

## Consequências

- Uma revisão crítica (F0) cobre o banco de todas as telas; as fatias seguintes são só frontend.
- `config` continua JSON versionado e lido de forma tolerante por cada tela.

## Emenda 2026-12-06 — F4 (Promoção Detalhe)

- Seleção sobrevive aos filtros (busca, semáforo, PAI, aba, view, histórico) e a ação gravada no clique não muda.
  Trocar o PAI **deixa de limpar a seleção** (revertendo a revisão Grok): a segurança passa a ser o aviso por ação
  ("N fora do filtro") e a inclusão explícita no preview, onde o oculto abre desmarcado. "Fora do filtro" ignora a aba.
- A confirmação fica amarrada a um snapshot (URL do render, seleção, digital do sync, preço simulado congelado):
  qualquer mudança fecha o preview e o Executar recusa antes do envio.
- Faceta que fica fora da view usa um parâmetro próprio para o "não é" (`paramNao`; PAI usa `naopai`), porque abrir
  uma view troca o `nao` inteiro.

## Emenda 2026-12-06 — F5 (Faturamento › Vendas)

- Duas abas na mesma rota (Vendas e Vendas SKU): a aba nova usa prefixo próprio em todos os parâmetros
  (`vorigem`, `venvio`, `vnao`, `vq`, `vview`). `useViewsDaTela` aceita `paramView` (padrão `view`) em todo o ciclo
  (ler, abrir, limpar id inexistente, montagem, apagar) e só faz escrita automática (limpeza e favorita) com a aba ativa.
- Faceta cujo rótulo vem de código (status de envio) grava uma chave estável (`chaveStatusEnvio`), não o texto: renomear
  um rótulo não quebra view salva.
- Origem que filtrava no servidor passou para o cliente, por order antes do agrupamento em pack (mesmo resultado), com
  os três agrupamentos (todos, PubliAI, Fora) memoizados por dados; busca e facetas não reagrupam.
- KPIs e relatório seguem o recorte final; o card de envio é atalho da faceta e conta ignorando o próprio Envio.

## Emenda 2026-12-06 — F6 (Reposição › Sugestões)

- Padrão implícito ("o que pedir hoje") vira switch, não filtro escondido: **Mostrar em dia** (`emdia=1`), irmão do
  **Mostrar fora de linha** (`fora=1`). Desligado, some só a família em dia **e** sem nada a pedir; URL sem parâmetro =
  tela de antes. A faceta Urgência "é Em dia" isenta desse oculto.
- Urgência é multi-valor por família (casa se algum SKU está na faixa, como os cards contam); "Em dia" = pill da linha.
  Atalho `comprar=1` (pedir > 0) com chip removível. Links antigos (`?urgencia=` do Telegram) já são a faceta;
  `urgencia=comprar` lê como o atalho e `urgencia=precisa` como sem filtro.
- Exceção ao precedente da F5: os cards mostram o total da visão inteira (não o recorte) e são exclusivos entre si,
  como o Select de antes (urgência limpa `comprar` e vice-versa).
- Linhas mantidas por exceção (`?produto=`, expandida, consulta de fora de linha) ficam na lista e não contam nas
  facetas; fora de linha vence `?produto=` sem o switch. `?produto=` fica fora da view e impede a favorita de abrir.
- Rota de uma tela só com aba local (Pedidos não lê a URL): sem `podeEscrever`.

## Emenda 2026-12-06 — F7 (Pulse › Radar)

- Facetas **Situação** (`ativo`, `pausado`, `nao_lida` — situação ainda não lida vira valor próprio) e **Foco**
  (`mais_caro`, `menor_preco`, `sem_vinculo`, regra `casaFoco` intacta). "Não é" não particiona: "não é Mais caro"
  inclui empatado e sem comparação; "não é Ativo" inclui não lida.
- Cards como na F6: total da lista inteira; o card de foco acende só com Foco = exatamente aquele valor ("é") e
  troca só o Foco (Situação e busca ficam). "No radar" = Limpar (facetas e busca; `view` e `tab` ficam).
- `tab` fora da view; trocar de aba mexe só nele. `?tab=` desconhecido ou `radar` some sozinho. "Ver no Radar" dos
  Alertas: uma escrita (sai a aba, Foco = só Mais caro positivo). A aba Radar é componente dentro do `TabsContent`
  (favorita decide 1x por entrada na página; mutação pendente não escreve fora do Radar).
- Foco de posição com o resumo de ofertas carregando mostra "Comparando com o mercado…", nunca vazio nem a lista
  inteira.
- Exibição das 7 colunas (Produto e Ações fixas). A tabela pré-ordena pela fila do dia (posição desc), então esconder
  "Sua posição" não perde a ordem; "Reprecificar" some com "Sobra hoje" oculta (ADR-0119 Errata 12). Colunas que já
  eram só md/xl seguem só nesses tamanhos.
- Barra de filtros sempre com itens (antes só acima de 3): filtro vindo de link ou view precisa ser editável.
- Risco aceito: `?foco=<valor inválido>` montado à mão ainda impede a favorita de abrir.

## Emenda 2026-12-06 — F8 (Ads: ranking de famílias e campanhas)

- Duas telas de views na mesma rota, cada uma com prefixo (padrão F5): `ads-familias` (`ffaixa`, `fnao`, `fview`;
  busca `fq`) e `ads-campanhas` (`cstatus`, `cnao`, `cvisao`, `cview`; busca `cq`). `aba` e período ficam fora das
  duas; uma tabela nunca mexe nos parâmetros da outra.
- Faixa (`acima` inclui sem espaço, como o card; semáforo desligado = tudo sem referência) e Status (multi; opções =
  presentes ∪ URL, valor da URL só `^[a-z_]{1,30}$`, status que sumiu continua removível). Contagens com a busca e sem a
  própria faceta. Cards do ranking = atalhos da Faixa (contagem do período inteiro; "Todas" limpa faixa e busca; card
  aceso nunca fica preso com zero).
- Trocar o período **mantém** filtros e busca (antes a remontagem os zerava); a `key` reinicia só ordem e detalhes.
  "Ver famílias acima" e "Ver desempenho" escrevem aba + filtros numa escrita só, limpam a busca do ranking e bloqueiam
  a favorita (as colunas de um link de view continuam valendo).
- Hooks de views e Exibição no nível da página, acima das abas e da `key`. Aba efetiva = URL → escolha salva →
  automática, a mesma no render e no `podeEscrever`. `useViewsDaTela` passa a reagir à tela que fica ativa sem mudar a
  URL (aba automática) e só restaura as colunas do link se o id ainda é o da URL viva.
- Exibição só no ranking (4 métricas; selo do semáforo na coluna Família; larguras proporcionais; ordem em coluna
  oculta cai na primeira visível e o clique parte da ordem mostrada; cartões seguem a Exibição). Campanhas sem Exibição
  livre: a Visão Resultado/Eficiência é o controle de colunas e vai na view (`cvisao`); ordem fora da Visão cai na
  primeira métrica dela.
- Barra do ranking aparece também sem ranking (sem Ads no período, coleta, erro) quando há filtro: o filtro vindo de
  link ou view continua removível.
- `useExibicao` (todas as telas) só grava a Exibição na sessão depois de mudar (edição ou view aplicada): só visitar
  a tela não fixa o padrão, e um link de view aberto depois ainda traz as colunas dela.
- Sem ranking (sem Ads, coleta, erro) a barra aparece com filtro **ou** view ativa; opção de Status só com o formato
  aceito na URL.
- Risco aceito: marcas de custo e "Composição da conta divergente" moram no Resultado após Ads; ocultar a coluna
  oculta as marcas daquele número.

## Emenda 2026-12-06 — F9 (Revisão)

- Só filtro facetado (sem views nem Exibição: a tela é por lote). URL: `tipo` (CREATE/UPDATE) e `situacao`
  (`avisos` = preço mais de 20% abaixo da planilha, `incompletas`, `preco_alterado`) com `nao`, `cores=novas` (botão
  "Só com cores novas", em E; emenda 18/12: também `cores=prontas`, ao menos uma cor nova com foto e nome, e
  `cores=sem_foto`, ao menos uma sem foto ou nome; os três se excluem) e `q`. As abas de escolha única saem; "Avisos E cores novas" continua possível.
  Contagens passam a respeitar a busca e as outras facetas (antes eram do lote inteiro).
- **Publicar envia só o alvo:** marcadas visíveis ao abrir o diálogo + marcadas fora do filtro incluídas uma a uma no
  diálogo (abrem desmarcadas). Textos, contas, exceções de "somente estoque" (só as da lista visível; a edge inverte o
  global para qualquer id recebido), divisão, promoções e avisos de canal saem do alvo. Confirmar fica travado com
  alvo vazio ou promoção em conferência.
- A confirmação é amarrada a um snapshot (chave do filtro do render, localização efetiva do router, digital de cada
  família marcada): mudança na URL, no render ou no cache do React Query fecha o diálogo e recusa o envio. O servidor
  não confere versão por família (fora do escopo).
- Marcada que some do lote ou deixa de ser publicável é podada da seleção (o checkbox dela fica desabilitado).
- Família que mudou entre a marcação e a abertura do diálogo também só vai se incluída de novo; o diálogo lista todas as
  famílias do envio com o código PAI (Selecionar todos alcança páginas não abertas).
- Outro lote = outra montagem (`RevisaoRota` com `key`): a seleção nunca atravessa lotes.
- Riscos aceitos: `cnao`/`fnao` sozinhos (link montado à mão) impedem a favorita; a favorita pode escrever na URL
  com o Desempenho bloqueado (sem acesso, período inválido), sem efeito visível; a busca do ranking agora re-renderiza
  a página por tecla (mesmo padrão das outras telas).

## Emenda 2026-12-06 — F3 (Financeiro › Detalhe do líquido)

- URL: Liberação facetada (`lib` com `nao`; A liberar, Liberado, Sacado, Sem data, Cancelado, Devolvido), `q` e `view`
  (views `financeiro-detalhe`, guardam Liberação e Exibição; período e busca ficam fora). Faceta inativa = só os
  faturáveis (o "Todos" de antes); cancelado e devolvido só aparecem por "é"; "não é" fica entre os faturáveis
  ("não é Cancelado" = faceta inativa, aceito). Exibição de Produtos, Un., Bruto, Retido, Líquido e Markup; seleção,
  Data, Comprador e Liberação são fixas (Liberação decide a ação de saque).
- **Período estável:** a janela depende só dos parâmetros de período normalizados; faceta, busca e view não refazem a
  carga. A seleção vale só no período em que foi feita (descartada ao trocar, sem remontar a tela) e é podada a cada
  resposta (pedido que some ou deixa de ser faturável não volta marcado).
- **Saque só do alvo:** Registrar/Desfazer sempre confirmam. O diálogo lista o alvo inteiro (Selecionar todos alcança
  páginas não abertas); marcadas fora do filtro ou que mudaram desde a marcação aparecem desmarcadas e só vão se
  incluídas uma a uma. Payload por venda e por ação, espelhando as travas das RPCs (registrar: faturável, liberada,
  não sacada; desfazer: faturável sacada); pack parcial avisa que o valor é do pedido inteiro.
- Snapshot: identidade (rota + período + filtro + view) do render conferida com a URL viva e a localização do router; por
  candidato, digital do que o diálogo mostra (data, comprador, líquido, membros e, por venda, status, saque, liberação,
  líquido e estorno; não `atualizado_em`, que todo upsert bumpa), ids da ação e pertencimento ao recorte. Render ou
  cache do React Query (recortado e agrupado com as mesmas regras, com a hora do clique) divergente fecha o diálogo e
  recusa o envio; custos ou alíquotas mais novos no cache também recusam. O diálogo mostra o número de cada pedido e,
  no pack, das vendas enviadas. O servidor não confere versão por venda (as travas das RPCs seguem valendo).
- Relatório: o que está na tela (marcadas do filtro, senão o recorte), com "Liberação: …" e "Busca: …" e devolução
  classificada como na tabela.
