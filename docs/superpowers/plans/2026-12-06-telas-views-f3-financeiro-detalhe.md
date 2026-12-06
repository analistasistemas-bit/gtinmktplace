# F3 do ADR-0219 — Financeiro › Detalhe do líquido: Liberação facetada, Exibição, views e saque só do alvo

Classificação: **CRÍTICA** (Registrar/Desfazer saque marcam `sacado_em` em massa pelos IDs selecionados).
Só frontend; sem migration, RLS, RPC ou edge novos. Base: `useUrlViva`, `useTextoBusca`, `faceta.ts`,
`FiltroFacetado`, `criarRegistroColunas`, `useExibicao`, `ExibicaoColunas`, `useViewsDaTela`, `AbasViews`.
Plano pai: `2026-12-06-telas-views.md`, linha F3: "Liberação (multi) | CRÍTICA: confirmação de saque já congelou IDs;
seleção × filtro; export". Referências: F4 (`…-f4-promocao-detalhe.md`), F5 (`…-f5-faturamento-vendas.md`), F9
(`…-f9-revisao.md`).

## Hoje (`src/pages/DetalheFinanceiro.tsx`, rota `/financeiro/detalhe?periodo|dias|de&ate`)
- Filtro de escolha única em botões (`useState<FiltroFinanceiro>`): Todos (= só faturáveis), Liberados, A liberar,
  Sacados, Cancelados, Devolvidos. Some ao recarregar. Busca em `sessionStorage`; ordenação em `sessionStorage`.
- Seleção `Set<chave do pedido>` sobrevive ao filtro. Ações usam `selecionadosVisiveis` (marcadas ∩ filtro): a marcada
  escondida **não vai e não é avisada** (o contador mostra só as visíveis). Confirmação só acima de 20 pedidos, com ids
  congelados no clique; abaixo disso, envio direto.
- Período vem da URL (links do Financeiro), memoizado por `[search]`; trocar de período (Voltar/Avançar) mantém a seleção.
- Payload: `vendaIds` inteiros do pedido (pack misto manda a cancelada; a RPC filtra no registrar, não no desfazer).
- Export: marcadas visíveis, senão o filtro inteiro; rótulo "Situação: <botão>".

## URL
| Param | Valor |
|---|---|
| `lib` (+ `nao=lib`) | multi: `aliberar`, `liberado`, `sacado`, `sem_data`, `cancelado`, `devolvido` |
| `q` | busca (`useTextoBusca`; sai do `sessionStorage`) |
| `view` | view salva (`telas_views`, tela `financeiro-detalhe`) |
| `periodo`, `dias`, `de`, `ate` | período (como hoje; fora da view) |

Valor inválido some na leitura. Nenhum link do app abre o detalhe com filtro (só período): sem conversão de legado.
**Semântica (preserva "tela de recebimento", ADR-0038):** status do pedido = `statusLiberacao` (faturável) ou
`devolvido`/`cancelado` (não faturável, por `pedidoTemDevolucaoReal`). Faceta inativa → só faturáveis (o "Todos" de
hoje). "é" → status em `valores`. "não é" → faturáveis fora de `valores` (cancelado/devolvido só aparecem por "é").
Contagem por opção sobre o recorte da busca (única faceta). Ordenação fica no `sessionStorage` (como F5).

## Exibição e views
- `src/lib/financeiro-detalhe-colunas.ts`: Produtos, Un., Bruto, Retido (ML), Líquido, Markup (todas visíveis por
  padrão). Fixas: seleção, Data, Comprador e **Liberação** (é o status que decide a ação de saque). Rodapé "Total",
  linha vazia e linha expandida usam o número real de colunas; o rodapé só soma as colunas visíveis.
- `src/lib/financeiro-detalhe-url.ts`: `lerEstadoFin`/`escreverEstadoFin` (só `lib`/`nao`; período, `q` e `view`
  ficam), `statusDoPedido`, `recorteFinanceiro(pedidos, estado, busca, agora, devolucoes)` → `{ pedidos, contagens }`,
  config/normalizar/chave da view (molde de `vendas-url.ts`; a view guarda `lib`/`nao`/Exibição; `q` e período ficam),
  `chaveFiltroFin(sp)` (lib, nao, q).
- `AbasViews` + `FiltroFacetado "Liberação"` (rótulos próprios: A liberar, Liberado, Sacado, Sem data, Cancelado,
  Devolvido) + "Limpar filtros" + `ExibicaoColunas`; botões de escolha única saem. "Não é Cancelado/Devolvido" é igual
  à faceta inativa (o modo "não é" já fica nos faturáveis): aceito e documentado.
- **Um único `agora`** (estado com tick de 60 s, independente da referência dos dados) para recorte, contagens,
  célula Liberação e elegibilidade; no clique (abrir e confirmar) a elegibilidade é refeita com `Date.now()`.
- Ordenação gravada em coluna oculta: tratada como sem ordenação (o `sessionStorage` não é apagado).
- Página volta à 1 quando muda `chaveFiltroFin` (substitui o efeito por `filtroLib`).

## Período estável (ALTA, Fable 1 / Codex 4)
Hoje `periodo` é memoizado por `[search]`: com filtros na URL, cada clique ou tecla geraria `desde` novo (preset
`dias`), chave nova no `useVendas` (sem `placeholderData`) e carga completa. Correção: `chavePeriodo` = string só de
`periodo`/`dias`/`de`/`ate` **normalizados** (`periodoFromParams` → JSON; sem parâmetro = `dias=30`), e `periodo`/`janela`
memoizados por ela. Sem `key` na rota (remontar reaplicaria a view favorita e o escritor de URL): a seleção é guardada
como `{ chavePeriodo, marcas }` e **descartada** no render em que o período muda (A → B → A não traz A de volta); o
snapshot do saque inclui `chavePeriodo`.

## Seleção × filtro × saque (decisão crítica — mesma linha da F4/F9)
1. **Seleção sobrevive aos filtros e à busca. Poda no estado:** a cada resposta bem-sucedida da janela atual
   (inclusive vazia), marca de pedido que não existe mais ou deixou de ser faturável sai do estado (some → reaparece
   não volta marcado); entre a resposta e o efeito, a leitura já filtra (marcadas ∩ faturáveis).
2. **Aviso:** "N selecionado(s) · R$ X" conta só as do filtro **e** "K fora do filtro" (`text-warning`).
   Selecionar/Desmarcar todos seguem agindo no recorte inteiro (todas as páginas).
3. **IDs por venda e por ação** (Codex 2), espelhando as travas das RPCs: Registrar → vendas do pedido com status
   faturável, `money_release_date <= agora` e `sacado_em` nulo; Desfazer → vendas faturáveis do pedido com `sacado_em`.
   Pedido elegível = tem ao menos uma venda da ação **e** status `liberado` (registrar) / `sacado` (desfazer). Pack em
   que os ids da ação ≠ vendas faturáveis do pedido é marcado **parcial**: o diálogo avisa "N pack(s) parcial(is): o
   valor mostra o pedido inteiro" (rateio do valor por venda fica fora desta fatia).
4. **Sempre confirma** Registrar/Desfazer (sai o envio direto ≤ 20 e `LIMITE_CONFIRMA_SAQUE`/`precisaConfirmar`).
   Ao abrir, congela: `noFiltro` = marcadas do recorte elegíveis e inalteradas desde a marcação; `pendentes` = marcadas
   elegíveis fora do filtro ("Fora do filtro atual") ou alteradas desde a marcação ("Mudou desde que você marcou"),
   **desmarcadas**, incluídas uma a uma. Abre também quando só há pendentes. **O diálogo lista o alvo inteiro** (lista
   rolável: pedido/pack, data, comprador, líquido, nº de vendas enviadas) e, abaixo, os pendentes com checkbox.
   **Alvo** = `noFiltro` ∪ incluídos; título, valor, payload e toast vêm do alvo congelado; inelegíveis marcadas contam
   como "ignorado(s)". Alvo vazio → Confirmar desabilitado. Duplo clique → uma chamada (`isPending`).
5. **Digital por conteúdo** (Fable 2; `atualizado_em` é bumpado por todo upsert do backfill e dos webhooks): a
   projeção que o diálogo mostra e a ação usa — chave, data, comprador, líquido exibido, `vendaIds` ordenados e, por
   venda, status, `sacado_em`, `money_release_date`, `liquido`, `estorno`. Gravada na marcação (Selecionar todos grava
   a de cada um) e no snapshot. Mudança de item (título/código/EAN) é pega pelo pertencimento ao recorte (item 6).
6. **Snapshot amarrado:** `chaveConfirmacaoFin` = período normalizado + `chaveFiltroFin` + `view` **do render** que
   fez o recorte (duas views com o mesmo filtro e Exibição diferente são identidades diferentes); por candidato,
   congela digital, ids da ação e **pertencimento ao recorte na abertura** (o oculto incluído continua oculto e vai;
   o visível que sumiu recusa); não abre se a URL viva
   (`urlViva.current`) ou a localização efetiva do router (`navigator.location`) ≠ render. Efeito fecha o diálogo e
   Confirmar recusa (toast "A lista mudou: confira de novo", nada enviado) se: render/URL viva/localização ≠ snapshot;
   candidato mudou de digital, de status (com `Date.now()` no clique) ou de pertencimento ao recorte, no render ou,
   **no clique**, no cache do React Query.
   Cache: `chaveVendas(janela, origem, canal, orgId)` exportada de `useVendas.ts` e usada pelo hook e pela página;
   `getQueryData` + o mesmo recorte do `select` (`recortarVendas` exportado); cache ausente → recusa; pedidos do cache
   agrupados com os **mesmos resolvers** da tela e passados pelo mesmo `recorteFinanceiro` (estado e busca do snapshot):
   pega membro novo no pack, correção de comprador e item que sai da busca.
   Ao abrir a view com o diálogo aberto a URL muda → fecha. Envio = ids do alvo congelados (nunca recalculados).
7. Depois do envio: como hoje (limpa a seleção, invalida `['vendas']`). Toast conta pedidos e o retorno da RPC (vendas
   alteradas).

## Export
Como hoje (decisão: o relatório é do que está na tela): marcadas do filtro; sem marcada no filtro, o recorte inteiro
(marcadas ocultas não entram); KPIs = totais das linhas exportadas. Rótulo de filtros: "Liberação: A, B" / "≠ A"
(`textoFaceta`) e "Busca: …" (troca `filtroLib` por `filtros: string[]` em `buildFinanceiroDetalheReport`; sai
`FILTRO_LIB_LABEL`). O adapter passa a receber `orderIdsDevolucao` para classificar devolvido como a tabela.

## Órfãos a remover
`LIMITE_CONFIRMA_SAQUE` e `precisaConfirmar` (`saque-selecao.ts`), `FiltroFinanceiro`/`filtrarPedidosFinanceiro`
(`pedidos-faturamento.ts`, só a tela usa) e seus testes migrados para `financeiro-detalhe-url.test.ts`.

## Testes (RED antes)
1. `src/lib/__tests__/financeiro-detalhe-url.test.ts`: ler/escrever, semântica inativa/é/não é, contagens com busca,
   config/normalizar/chave da view, chave do filtro.
2. `src/lib/__tests__/saque-selecao.test.ts`: ids por ação (pack misto com cancelada; pack parcialmente sacado;
   cancelada com `sacado_em` legado fica fora do desfazer), digital por conteúdo (bump só de `atualizado_em` não muda;
   `liquido`/`sacado_em`/membro novo mudam).
3. Página, filtros (`DetalheFinanceiro.filtros.test.tsx`): faceta → URL; URL inicial aplica; Limpar; Exibição oculta
   coluna (cabeçalho, célula, rodapé, linha vazia, expandida); ordenação em coluna oculta; página volta à 1; export
   (rótulo, ocultas fora, KPIs). **Período estável:** `useVendas` real (mock em `buscarVendas`), `?dias=30`, mudar
   faceta e digitar busca → nenhuma consulta nova e seleção preservada.
4. **Payload exato (crítico; `registrarSaque`/`desfazerSaque` mockados):** A e B marcados, filtro esconde B → "1 fora
   do filtro" → diálogo lista A no alvo e B pendente desmarcado → envia só os ids de A; incluir B → A+B; "Selecionar
   todos" com 2ª página → a 2ª página aparece listada no alvo; pack misto/parcial envia só as vendas da ação e avisa;
   desfazer só sacadas; inelegível = ignorada; duplo clique = 1 chamada.
5. **Recusas (zero chamada):** Voltar no `MemoryRouter` com o diálogo aberto; `q` em transição; abrir outra view com
   o mesmo filtro com o diálogo aberto; A visível na abertura e oculto no clique (B oculto incluído envia); pedido vira
   "liberado" só pelo relógio (tick) com o diálogo de desfazer/registrar aberto; comprador corrigido no cache;
   A → B → A de período sem marcar nada não traz a seleção; pedido some e reaparece não volta marcado; cache com `sacado_em` novo sem re-render; venda do alvo some do cache; pack ganha membro no cache;
   cache só com bump de `atualizado_em` **não** recusa; troca de período zera a seleção; alvo vazio desabilita.
   Migrar `DetalheFinanceiro.confirmacao.test.tsx` (o caso "sacado por outro operador com o diálogo aberto" passa a
   fechar o diálogo sem enviar).
6. Provas de vermelho por mutação: alvo = seleção inteira; ids = `vendaIds` inteiros; digital por `atualizado_em`;
   sem snapshot de URL; sem conferência do cache; período memoizado por `search`; pendente marcado por padrão.

## Entrega
`pnpm preflight` → Fable + Codex do diff → playwright (vite preview, 1440/1024/390, SW e caches limpos, só leitura:
RPCs de saque bloqueadas no navegador, nunca confirmado) → apagar views de teste de produção → docs (emenda F3 no
ADR-0219, `TASKS.md`, `project-status.md`) → push → CI → ff na main → Vercel → limpeza.

## Revisões do plano
- Fable r1: APROVADO COM AJUSTES — período memoizado por `search`; digital por `atualizado_em` dá falso positivo;
  listar o alvo; chave do cache exportada; pack parcial; testes; órfãos; rótulos; um `agora`; Liberação fixa. Todos
  aceitos (pack parcial: aviso, sem rateio).
- Codex r1: REVISE — listar o alvo (aceito); ids por venda e ação (aceito); composição do pack e cache com o recorte
  do `select` (aceito); `key` por período (trocado por período estável + seleção por período, sem remontar); faceta,
  export e Exibição explícitos (aceito; "não é Cancelado" documentado).
- Codex r2: REVISE — seleção A → B → A e poda no estado; pertencimento ao recorte congelado por candidato; digital
  pela projeção exibida + recorte refeito do cache com os mesmos resolvers; `view` na identidade da confirmação;
  `agora` com tick próprio e revalidação no clique. Todos aceitos (v3). Próximas rodadas: Codex r3 e Fable no diff.
- Codex r3 (diff, última rodada dele): REVISE — testes de `tests/lib` na API removida (migrados); diálogo sem número
  do pedido/vendas (agora `#pedido` e "vendas N" no pack); `pathname` fora da identidade e custos/alíquotas do cache
  à frente do render (ambos conferidos no Confirmar); resposta tardia limpava marcas de outro período (agora tira só
  as enviadas, no mesmo período); export com outro instante (agora o `agora` da tela). Todos aceitos.
- Fable r3 (diff): APROVADO COM AJUSTES — testes de recusa que faltavam (membro novo no pack, venda some do cache,
  custos à frente, só pendentes, Voltar isolado), diálogo vazio na animação de saída (último snapshot), botões por
  `data` e não `isSuccess`, toast separando pedidos e vendas, `aria-label` completo. Aceitos. Não aplicado: `agora`
  do clique na abertura (erro para o lado seguro; reabriria a corrida com o render).
- Fable r4 (delta): APROVADO COM AJUSTES — testes reforçados (limpeza só das enviadas, alíquotas à frente, `agora`
  no adapter, vendas exatas do pack). Risco aceito: `pathname` na identidade sem teste (a tela tem uma rota só).
- Provas de vermelho: 17/17 mutações derrubam testes (inclui sem limpeza no fim, chave de alíquotas errada e adapter sem o `agora`).
