# Galeria IA: botão "Aplicar todas" — plano de implementação

- **Data:** 2026-12-10 (v4, depois de três revisões independentes do plano)
- **Branch/worktree:** `worktree-galeria-aplicar-todas`
- **ADR:** 0201, emenda (p) (Task 0). Refina as emendas (k), (m), (n) e (o).
- **Classificação:** crítica (publicação em marketplace). Revisão independente obrigatória antes do merge.
- **Sem migration, sem fila nova, sem worker novo, sem mensagem nova de fila.** Uma edge muda: `galeria-aplicar` (ação nova `confirmar_lote` e ajuste na `estado`).

## Desenho aprovado (não rediscutir)

1. Em "Todas as cores", botão "Aplicar todas (N cores)" só com as cores que têm imagem aprovada ainda não aplicada.
2. Prévia única com o antes e depois de cada cor; o operador confirma uma vez.
3. O servidor aplica em fila; cada cor mostra "Aplicando…", "Já no anúncio" ou o motivo do erro. Pode fechar a tela.
4. Falha numa cor não para as outras; dá para repetir só a que falhou.
5. Só User Products com MLB próprio por cor. Legacy segue cor a cor.
6. Só admin; prévia e confirmação humana continuam obrigatórias.

## Fatos conferidos no código

| Fato | Onde |
|---|---|
| `preparar` nunca escreve no ML; grava a aplicação `preparada` + itens e devolve `itens` (MLBs) e `previa` | `supabase/functions/galeria-aplicar/index.ts` 144-235 |
| `galeria_confirmar_aplicacao`: `em_andamento` repetido devolve `ok`; `preparada` → trava os MLBs, prazo 30 min, ciclo 3 h; outros status → `desatualizada`; também `escrita_pendente`, `item_ocupado` | `supabase/migrations/20261109093335_galeria_da_cor.sql` 494-550 |
| MLB travado por outra aplicação ou em quarentena → `item_ocupado`, a aplicação continua `preparada`, zero travas. **Provado em SQL real** | `scripts/sql/teste-galeria-cobranca.sql` 451-456 |
| Quarentena de 15 min desde o último PUT ao soltar a trava | `20261109093335_galeria_da_cor.sql`, `galeria_soltar_travas` 428-440 |
| Aborto é por aplicação (uma linha por cor): só os itens dela viram `pulado`/`compensando` | `20261110231651_galeria_saga_aplicar.sql` 32-43 |
| Prazo vencido: item sem PUT vira `pulado` (`prazo_vencido`); os já trocados daquela cor são compensados | `20261110171517_galeria_despacho.sql`, `galeria_manter_aplicacao` |
| Retrato diferente na hora do PUT → `mudou`, nenhum PUT | `_shared/galeria/aplicar.ts` 146-147 |
| Em Substituir a lista da cor tem no máximo 8 fotos (a mantida + 7 do manifesto); os limites são 10 e 12. `limite` não é alcançável | `_shared/galeria/aplicar.ts` 150-160; `saga.ts` `LIMITE_VAR`/`LIMITE_ITEM` |
| Fila `publish-ml-<user>` com `parallelism: 1`; despachante publica até 20 linhas de aplicação por tick, somando todas as organizações, manutenção primeiro | `_shared/queue.ts`; `_shared/galeria/despacho.ts` `LIMITES.aplicacao` |
| `publicarItens` engole a própria falha; item sem mensagem é retomado pelo despachante | `galeria-aplicar/index.ts` 39-59 |
| `variacoes_alvo[].variationId` é `null` só quando o MLB não tem variações (filho UP plano ou item sem variações); item com variações grava o id da variação | `_shared/galeria/alvos.ts` 118-134; `galeria-aplicar/index.ts` 219 |
| O guard da linha 84 exige `aplicacao_id` para toda ação que não é `preparar` nem `estado` | `galeria-aplicar/index.ts` 84 |
| Irmão abortado grava `erro = coalesce(erro, 'abortada')`; prazo grava `prazo_vencido`; o item que causou o aborto fica `falhou` (ou `pulado` com erro próprio) | `20261110231651_galeria_saga_aplicar.sql` 37; `20261110171517_galeria_despacho.sql` 192; `saga.ts` |
| `EdgeRuntime.waitUntil` já é usado no repo | `supabase/functions/agentes/index.ts` 39 e 164 |
| `estado` devolve só as 20 aplicações mais novas, **contando as `preparada`** (uma por prévia) | `galeria-aplicar/index.ts` 94 |

## Decisões

**D1. Envio único, laço no servidor.** A tela prepara cor a cor (em sequência, cada `preparar` lê o ML), mostra a prévia única e envia **um** pedido `confirmar_lote` com os `aplicacao_ids` exibidos. A edge confirma cada id pela RPC que já existe e publica os itens. O laço roda dentro de uma promessa registrada em `EdgeRuntime.waitUntil` e a resposta espera a mesma promessa: fechar a aba depois do envio não interrompe o laço. Motivo: com o laço no navegador, fechar a aba deixava cores `preparada` que ninguém retoma. Risco residual aceito: a própria edge cair no meio; os não enviados seguem `preparada` (nunca executam) e a lista mostra "para aplicar".

**D2. Repetir o pedido é seguro.** O resultado de cada id sai do status relido no banco depois do laço: fora de `preparada` = enviado, com o status atual, nunca erro. Rede perdida no cliente: o diálogo fica aberto com "Sem resposta do servidor" e "Tentar de novo", que repete o **mesmo** conjunto de ids. A tela nunca mostra "Não enviada" por falta de resposta.

**D3. Só Substituir no lote.** Sem seletor de modo. Quem quer Adicionar usa o fluxo por cor. Motivo: `preparar` congela todas as aprovadas da cor; em Adicionar, cor parcialmente aplicada duplicaria fotos. Em Substituir, reaplicar é trocar pelo mesmo conjunto. A edge recusa lote com aplicação `adicionar`.

**D4. `estado` sem `preparada`, até 100.** Só quando não vem `aplicacao_id`. Um lote cria N linhas `preparada`; com o corte de 20 as `aplicada` antigas sumiam e o selo voltava a "para aplicar". Nenhuma tela usa `preparada` vinda do `estado`. Residual aceito: mais de 100 aplicações executadas num anúncio ainda esconderiam uma antiga; em Substituir o efeito é reaplicar as mesmas imagens.

**D5. MLB repetido: conferido na tela e no servidor, só entre as cores do lote.** Na tela, pelos `itens` do `preparar`: repetição recusa o lote antes de enviar, com a explicação. No servidor, pelos `galeria_aplicacao_itens` dos ids, antes de confirmar qualquer um: repetição → 409 `mlb_repetido` e nada é enviado. **Recusado:** verificar a relação MLB↔cor do anúncio inteiro. Aplicar uma cor cujo MLB é dividido com outra cor fora do lote é o que o fluxo por cor já faz hoje; conflito só existe entre cores do mesmo lote (retrato `mudou` e quarentena). O rótulo `userProducts` do cache só esconde o botão em anúncio sabidamente Legacy; quem garante é D14.

**D6. Prévia utilizável e carregada.** Cor só é confirmável se `previa` cobre todos os `itens`, toda foto nova tem `url` e, ainda no preparo, o navegador carregou de fato as fotos novas e as que saem (`new Image()`, limite de 15 s por foto). Falhou alguma: "Não foi possível carregar a prévia desta cor." + "Tentar de novo". Foto que sai com `url` nula **não** bloqueia: o ML pode não devolver a url, tentar de novo não resolveria e a cor ficaria presa; ela aparece no espaço vazio com o rótulo "Foto atual N, será removida", como no fluxo por cor. Só os ids exibidos entram no envio. Miniatura que falhar depois, já na prévia, também tira a cor do envio (`onErrorCapture` na seção da cor, mesma frase e "Tentar de novo"). `Comparacao`/`Mini` não mudam além do export.

**D7. Teto de 12 MLBs por rodada, limite operacional a medir.** Vale na tela (inclusive na primeira cor e no "Tentar de novo") e no servidor (409 `teto_lote`). Cor sozinha com mais de 12 MLBs: fica fora com "Aplique esta cor pelo botão Ver e aplicar", sem impedir as seguintes. Cor que não cabe na soma: "Fica para a próxima rodada" e o preparo para ali. Conta: fila serial, cerca de 30 s de trabalho por MLB (envio 18-20 s + troca e conferência); os ticks de 1 min correm em paralelo. 12 MLBs ≈ 9 min dos 30 do prazo com fila leve, e ainda cabem se os 2 min medidos forem todos seriais (24 min). A divisão "serial × relógio" é leitura de código, não medição; a fila é dividida com publicação de lote e a cota do despachante é global. Estourar é seguro (item sem PUT vira `pulado`, os trocados da cor são desfeitos), mas a compensação pode terminar `reversao_incompleta` (ver D9). Constante `TETO_MLB` na tela e na edge; rever depois da primeira rodada real.

**D8. Falha parcial.** `preparar`: a cor recusada aparece com o motivo e "Tentar de novo" (só ela); `familia_nao_vigente` e 403 param o laço. `confirmar_lote`: `item_ocupado`, `desatualizada`, `escrita_pendente` ou exceção num id não param os outros; a cor fica "Não enviada: motivo" na lista. Saga: o motivo vem do `erro` do item, lido do `estado`, e sobrevive à recarga.

**D9. Motivo por cor, pela causa.** Olha a aplicação mais nova da cor. Prioridade do item mostrado: `reversao_incompleta`; depois `falhou`; depois `pulado` com erro próprio; por último `pulado` com `abortada` (irmão que só sofreu o aborto). O aviso de `reversao_incompleta` aparece mesmo com a cor já coberta por aplicação anterior; os outros só se ainda falta aplicar. Recusa de um envio novo ("Não enviada") aparece **junto** do aviso de reversão incompleta, nunca no lugar dele.

**D10. Repetir só a que falhou.** Pelo "Ver e aplicar" da cor (fluxo que já existe) ou por novo "Aplicar todas", que só inclui o que falta. O botão do lote aparece com 2 ou mais cores elegíveis.

**D11. Duplo clique, duas abas, dois admins.** Duplo clique: `useRef` + botão desabilitado; pedido repetido é inofensivo (D2). O botão fica desabilitado com aplicação em andamento no anúncio ou sem o `estado` lido, mas isso é conforto de tela, não serialização: duas abas podem intercalar rodadas. Aceito: cada MLB é protegido pela trava (`item_ocupado`) e prévia velha é recusada por `mudou`; o risco é só de prazo, que é seguro.

**D12. Imagens esperando aprovação.** Frase fixa na prévia: "Só as imagens aprovadas entram. As que ainda esperam aprovação ficam de fora." Cada cor mostra quantas imagens entram. A lista do que espera aprovação já está na tela (emenda (o)).

**D13. Tradução do erro sem duplicar.** `motivoItem`, `PROBLEMA` e a frase de falha de chamada saem de `passo-aplicar.tsx` para `src/lib/galeria/aplicacao.ts` (`.ts`, por causa do `react-refresh/only-export-components`). `Comparacao` passa a ser exportado de `passo-aplicar.tsx`.

**D14. Lote só em MLB User Products sem variações, conferido no servidor.** Aplicação com algum `variationId` não nulo em `variacoes_alvo`, ou com MLB que não é filho vivo da linha em `anuncios_externos_itens` (só User Products tem filhos; é como `alvos.ts` separa os formatos), recebe `{ erro: 'formato_sem_lote' }`, sem RPC, e as outras seguem (recusa por id: um item com variações não trava as demais cores). Motivo: a prévia mostra só a 1ª variação do MLB, e é em item com variações que cores dividem o anúncio. A checagem dos filhos cobre o Legacy plano, que também grava `variationId` nulo; é consulta ao banco, sem leitura extra do ML. Ordem no servidor: MLB repetido (lote inteiro) → teto (lote inteiro, contando todos os ids) → formato (por id). Assim o Legacy com duas cores no mesmo MLB recebe a explicação mais clara (`mlb_repetido`) e o Legacy de um id só recebe `formato_sem_lote`. A tela não sabe o formato antes do envio (o `preparar` não devolve o `variationId`): a cor aparece como "Não enviada" com a frase.

**D15. Vigência por id.** Família vigente, roteiro aprovado e `fatos_hash` são relidos imediatamente antes da RPC de cada id, por uma função local única usada também pelo `confirmar` individual (o comportamento dele não muda). Motivo: uma importação no meio do laço não pode deixar passar a família antiga.

## Arquivos

| Arquivo | Mudança |
|---|---|
| `docs/decisions/0201-galeria-da-cor-por-ia.md` | emenda (p) |
| `supabase/functions/galeria-aplicar/index.ts` | `estado` sem `preparada`; ação `confirmar_lote`; função local `confirmarUma` |
| `supabase/functions/galeria-aplicar/__tests__/galeria-aplicar.test.ts` | testes das duas |
| `src/lib/galeria/api.ts` | `confirmarLote` + frases `mlb_repetido`, `teto_lote`, `formato_sem_lote` |
| `src/lib/galeria/aplicacao.ts` (novo) | funções movidas + `situacaoDaCor`, `mlbsRepetidos`, `previaUtilizavel`, `TETO_MLB` |
| `src/lib/galeria/carregar-imagem.ts` (novo) | `carregarImagem(url)`; arquivo próprio para ser mockado (jsdom não carrega imagem) |
| `src/lib/galeria/__tests__/aplicacao.test.ts` (novo) | testes puros |
| `src/components/galeria/passo-aplicar.tsx` | importa o que foi movido; exporta `Comparacao` |
| `src/components/galeria/aplicar-todas.tsx` (novo) | diálogo: prévia única + envio |
| `src/components/galeria/__tests__/aplicar-todas.test.tsx` (novo) | testes do diálogo |
| `src/components/galeria/cores-para-aplicar.tsx` | botão, motivo por cor |
| `src/pages/GaleriaIA.tsx` | passa `legacy` e `nomes` |
| `src/pages/__tests__/GaleriaIA.test.tsx` | testes da página |

## Tarefas (TDD: teste falhando, depois o código)

### Task 0 — ADR-0201, emenda (p)

Acrescentar depois de (o), antes da linha "Emenda 2026-12-05":

> **(p) "Aplicar todas" em "Todas as cores" (2026-12-10).** Um botão aplica de uma vez as cores com imagem aprovada ainda não aplicada, sempre em Substituir (Adicionar segue só no fluxo por cor: o manifesto congela todas as aprovadas e duplicaria fotos em cor parcialmente aplicada). A tela prepara cor a cor, em sequência, mostra uma prévia única e envia um pedido só (`confirmar_lote`, com os ids das prévias exibidas); a edge confirma cada aplicação pela RPC de sempre e publica os itens, dentro de `EdgeRuntime.waitUntil`, então fechar a aba depois do envio não interrompe. Cada cor continua sendo uma aplicação própria, com manifesto, trava, prazo e aborto isolados; não há lote no banco, fila nova nem migration. Falha de um id não para os outros e repetir o pedido é seguro (id fora de `preparada` conta como enviado). A família vigente e os fatos são relidos antes de cada id. O lote só vale para MLB User Products sem variações: aplicação com variação-alvo ou MLB que não é filho da linha é recusada por id (`formato_sem_lote`) e segue pelo fluxo por cor. A cor só fica confirmável depois de o navegador carregar as fotos novas e as que saem. MLB repetido entre as cores do lote recusa o lote inteiro, na tela e no servidor; a relação MLB↔cor do anúncio inteiro não é verificada, porque aplicar uma cor que divide MLB com outra fora do lote é o que o fluxo por cor já faz. Teto de 12 MLBs por rodada, na tela e no servidor: limite operacional a medir (prazo de 30 min por cor, fila serial, ≈30 s por MLB). Duas abas podem intercalar rodadas; a trava por MLB protege a escrita e o risco é só de prazo. Risco aceito: queda da edge no meio do laço deixa as demais `preparada`, e a lista mostra "para aplicar". A ação `estado` deixa de listar `preparada` e devolve até 100 aplicações. Adiado: prazo proporcional (emenda (m)) e lote persistido no servidor.

Verificação: `pnpm docs:links`.

### Task 1 — edge: `estado` sem `preparada`

Bloco `if (acao === 'estado')`:

```ts
if (aplicacaoId) q = q.eq('id', aplicacaoId);
else q = q.neq('status', 'preparada');   // nunca executou; cada prévia cria uma
// ...
.order('criado_em', { ascending: false }).limit(100)
```

Testes (`describe('galeria-aplicar — estado (somente leitura)')`):

- `'sem aplicacao_id não lista as preparadas'`: uma `aplicada` e uma `preparada` mais nova → só a `aplicada`.
- `'25 preparadas mais novas não escondem a aplicada antiga'`.
- `'com aplicacao_id devolve só essa'` (existente): acrescentar que uma `preparada` pedida pelo id é devolvida.

### Task 2 — edge: ação `confirmar_lote`

Pedido: `{ acao: 'confirmar_lote', ml_item_id, aplicacao_ids: string[] }`. Resposta 200: `{ resultados: Array<{ aplicacao_id: string; status: string } | { aplicacao_id: string; erro: string }> }`.

`export const TETO_MLB = 12` no próprio arquivo.

**Guard e despacho.** A linha 84 exige `aplicacao_id` e recusaria todo lote. Mudanças:
- aceitar `'confirmar_lote'` na lista de ações e no portão do módulo `imagem_ia` (o admin já é exigido para toda a edge);
- validação própria: `aplicacao_ids` = 1 a 12 UUIDs únicos (minúsculos), senão 400 `pedido_invalido`; a condição da linha 84 deixa de valer para `confirmar_lote`;
- o bloco do lote vem logo depois do bloco `estado`, **antes** de `if (acao !== 'preparar')`, e sempre retorna.

**`confirmarUma` (função local, extraída do `confirmar` atual, linhas 128-140).**

```ts
/** Vigência relida agora + RPC + publicação. Devolve 'ok' ou o código da recusa (inclusive o de carregarAnuncio). */
async function confirmarUma(admin: Admin, orgId: string, anuncioId: string, apl: { id: string; familia_id: string }): Promise<string>
```

`carregarAnuncio` → roteiro aprovado → `calcularVigencia` → `galeria_confirmar_aplicacao` → se `ok`, `publicarItens(…, 'pendente')`. O `confirmar` individual vira `const c = await confirmarUma(…); if (c !== 'ok') return json({ error: c }, 409); return json({ status: 'em_andamento' })`. Os testes existentes do `confirmar` continuam passando sem mudança.

**Bloco do lote**, nesta ordem (recusa até o passo 4 não envia nada):

1. Ler as aplicações por `org_id` + `anuncio_externo_id` da linha + `id in ids` (`id, familia_id, status, modo`). Faltou alguma → 404 `nao_encontrada`.
2. Alguma com `modo !== 'substituir'` → 400 `pedido_invalido`.
3. Ler `galeria_aplicacao_itens` (`aplicacao_id, item_id, variacoes_alvo`) dos ids. MLB em duas aplicações → 409 `{ error: 'mlb_repetido', item_id }`.
4. Mais de `TETO_MLB` MLBs distintos (todos os ids contam) → 409 `teto_lote`.
5. `const trabalho = (async () => { … })()`: para cada id, na ordem do pedido, só se a aplicação lida está `preparada`:
   - algum item dela cujo `variacoes_alvo` não seja lista não vazia só de `variationId === null`, ou cujo `item_id` não está entre os filhos não retirados da linha (`anuncios_externos_itens`, lidos uma vez antes do laço) → guarda `formato_sem_lote`, sem RPC;
   - senão `try { c = await confirmarUma(…); se não 'ok', guarda c } catch { guarda 'falha_interna' }`.

   Id fora de `preparada` não chama nada. Nada dentro do laço lança para fora.
6. `(globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime?.waitUntil(trabalho); await trabalho;`
7. Reler o `status` dos ids. Resultado por id: status fora de `preparada` → `{ aplicacao_id, status }`; senão `{ aplicacao_id, erro: código guardado ?? 'falha_interna' }`.

Atualizar o comentário do cabeçalho do arquivo (ações).

Testes (`describe('galeria-aplicar — confirmar_lote')`, com o `fake-admin`; `respostasRpc.galeria_confirmar_aplicacao` decide por `args.p_aplicacao` e, no `ok`, grava `em_andamento` no `db`; itens semeados com `variacoes_alvo: [{ sku, variationId: null }]`, salvo onde dito):

- `'pedido só com aplicacao_ids (sem aplicacao_id) é aceito'`: 200 com `resultados`.
- `'aplicacao_ids vazio, com mais de 12, repetido ou não UUID → 400'` (`it.each`).
- `'não admin → 403; módulo desligado → 403; nenhuma RPC'`.
- `'id de outra org ou de outro anúncio → 404 e nenhuma RPC'` (`it.each`).
- `'aplicação em adicionar → 400 e nenhuma RPC'`.
- `'MLB em duas aplicações do lote → 409 mlb_repetido com o item_id; nenhuma RPC; nada publicado'`.
- `'13 MLBs somados → 409 teto_lote; nenhuma RPC'`.
- `'lote de um id só com variação-alvo (Legacy) → formato_sem_lote e nenhuma RPC'`: `variacoes_alvo: [{ sku, variationId: 123 }]`; 200 com `[{ erro: 'formato_sem_lote' }]`, `fake.rpcs` vazio, `f.batch` não chamado.
- `'Legacy plano (variationId nulo, sem filho UP) → formato_sem_lote e nenhuma RPC'`.
- `'lote misto: só a cor sem variações é confirmada e publicada'`.
- `'um id recusado (item_ocupado) e outro com exceção da RPC não param o terceiro, que é confirmado e publicado'`: resultados `[{A, erro: 'item_ocupado'}, {B, erro: 'falha_interna'}, {C, status: 'em_andamento'}]`; `f.batch` chamado uma vez, só com os itens de C.
- `'publicação falha depois do ok → o id continua enviado'`: `f.batch` lança; resultado `{ status: 'em_andamento' }`.
- `'repetir o pedido: ids já em_andamento ou aplicada voltam com o status atual, sem erro e sem RPC'`: `fake.rpcs` só tem o id ainda `preparada`.
- `'família vigente muda entre o 1º e o 2º id: o 2º vai à RPC com a família nova e o 1º fica enviado'`: o handler da RPC do 1º id publica outra família no `db` (`publicado_em` mais novo); a 2ª chamada leva `p_familia` da nova e o handler devolve `desatualizada` (o que a RPC real faz) → `[{ status: 'em_andamento' }, { erro: 'desatualizada' }]`.

Não há teste de disputa de trava em mock: o comportamento está provado em SQL real em `scripts/sql/teste-galeria-cobranca.sql` 451-456. O `waitUntil` é garantia da plataforma e não é provado em teste; nenhum teste afirma isso.

Verificação das Tasks 1 e 2: `pnpm exec vitest run supabase/functions/galeria-aplicar/__tests__/galeria-aplicar.test.ts`, `pnpm check:functions`, `pnpm lint:functions`.

### Task 3 — `src/lib/galeria/aplicacao.ts` e `api.ts`

`api.ts`:

```ts
export type ResultadoLote = { aplicacao_id: string; status: string } | { aplicacao_id: string; erro: string };
export const confirmarLote = (mlItemId: string, aplicacaoIds: string[]) =>
  aplicar<{ resultados: ResultadoLote[] }>('confirmar_lote', mlItemId, { aplicacao_ids: aplicacaoIds });
```

`MENSAGENS`: `mlb_repetido: 'Neste anúncio as cores dividem o mesmo anúncio no Mercado Livre. Aplique uma cor por vez.'`, `teto_lote: 'O lote aceita até 12 anúncios por vez.'`, `formato_sem_lote: 'O formato do anúncio desta cor não entra no lote. Aplique pelo botão Ver e aplicar.'`.

`aplicacao.ts` — mover de `passo-aplicar.tsx`, sem mudar o texto: `PROBLEMA`, `motivoItem`, `MENSAGENS` (as 4 frases do passo). Novo:

```ts
export const TETO_MLB = 12;
type Falha = Extract<Res<unknown>, { ok: false }>;
/** Frase de uma chamada recusada, com o MLB quando a edge o devolve. */
export function fraseDaFalha(f: Falha): string;
export interface SituacaoCor {
  estado: 'andando' | 'falta' | 'aplicada';
  andando?: string;      // em_andamento | abortando | revertendo
  faltam: number;
  motivo?: string;       // "MLB…: frase"
}
/** `aplicacoes` vem do `estado` (mais nova primeiro, sem `preparada`). */
export function situacaoDaCor(cor: string, ids: string[], aplicacoes: EstadoAplicacao[]): SituacaoCor;
/** MLBs que aparecem em mais de uma cor. */
export function mlbsRepetidos(preparadas: Array<{ cor: string; itens: string[] }>): string[];
/** Prévia cobre todos os MLBs e toda foto nova tem url. */
export function previaUtilizavel(p: AplicacaoPreparada): boolean;
```

Regras: `fraseDaFalha` é o corpo atual de `falhou` (`passo-aplicar.tsx` 261-265). `situacaoDaCor` é a conta do `Selo` de hoje. `motivo` (D9): da aplicação mais nova da cor; escolhe o item pela ordem `reversao_incompleta` → `falhou` → `pulado` com `erro` diferente de `abortada` → `pulado` com `abortada`, e usa o `motivoItem` dele; se o item é `reversao_incompleta`, sempre; senão só com `faltam > 0`.

`src/lib/galeria/carregar-imagem.ts`:

```ts
/** true = o navegador carregou a imagem; false = erro ou tempo esgotado. */
export function carregarImagem(url: string, limiteMs = 15_000): Promise<boolean>;
```

`new Image()` com `onload`/`onerror` e `setTimeout`. Sem teste próprio (jsdom não carrega imagem); coberto pela validação visual.

`passo-aplicar.tsx`: importar o que foi movido; `falhou` usa `fraseDaFalha`; `export function Comparacao`. Nada mais muda.

Testes (`src/lib/galeria/__tests__/aplicacao.test.ts`):

- `'situacaoDaCor: em andamento vence tudo'`.
- `'situacaoDaCor: manifesto aplicado cobre todos os ids → aplicada'`.
- `'situacaoDaCor: aprovada nova depois da aplicação → falta 1'`.
- `'situacaoDaCor: última aplicação falhou com put_recusado_429 → falta + motivo com o MLB'`.
- `'situacaoDaCor: revertida pelo operador (itens compensado) → falta, sem motivo'`.
- `'situacaoDaCor: item pulado e item reversao_incompleta → o motivo é o da reversão incompleta'`.
- `'situacaoDaCor: irmão pulado (abortada) vem primeiro na lista, mas o motivo é o do MLB que falhou (put_recusado_429)'`.
- `'situacaoDaCor: pulado por prazo_vencido vence pulado por abortada'`.
- `'situacaoDaCor: reversao_incompleta aparece mesmo com a cor coberta por aplicação anterior'` (`estado: 'aplicada'`, `motivo` definido).
- `'mlbsRepetidos: disjuntos → []; MLB em duas cores → [esse MLB]'`.
- `'previaUtilizavel: sem previa, MLB sem prévia ou foto nova com url nula → false'`.
- `'fraseDaFalha: item_ocupado com item_id → frase + (MLB…)'`.

Verificação: `pnpm exec vitest run src/lib/galeria/__tests__/aplicacao.test.ts src/components/galeria/__tests__/passo-aplicar.test.tsx`.

### Task 4 — diálogo `aplicar-todas.tsx`

```tsx
export function AplicarTodas({ mlItemId, cores, nomes, aoFechar, aoEnviar }: {
  mlItemId: string;
  /** Cores elegíveis, na ordem da lista. */
  cores: string[];
  nomes: Record<number, string>;
  aoFechar: () => void;
  /** Resposta do servidor: quantas foram enviadas e a frase das que não foram. */
  aoEnviar: (r: { enviadas: number; naoEnviadas: Record<string, string> }) => void;
})
```

Componentes: `Dialog`, `Button`, `StatusPill`, `Progress` de `src/components/ui`; `Comparacao` de `passo-aplicar.tsx`. O pai só monta o diálogo depois do clique, com `key` nova. O preparo começa num único `useEffect` de montagem protegido por `useRef` (o `preparar` grava linha e lê o ML; o StrictMode não pode disparar duas vezes).

Estado: `fase: 'preparando' | 'previa' | 'enviando' | 'sem_resposta'`, `linhas: Array<{ cor: string; prep?: AplicacaoPreparada; erro?: string; fora?: true }>`, `erroEnvio`, refs `cancelado` e `emVoo`.

`entrar(cor, r)` (usado pelo laço e pelo "Tentar de novo"):
- falha → `{ cor, erro: fraseDaFalha(r) }`;
- `!previaUtilizavel(d)`, ou alguma foto não carregou → `erro: 'Não foi possível carregar a prévia desta cor.'`. Fotos conferidas em paralelo com `carregarImagem`: toda `depois` com `nova` e toda `antes` com `sai` e `url` não nula (D6);
- `d.itens.length > TETO_MLB` → `erro: 'Esta cor tem N anúncios e o lote aceita até 12. Aplique esta cor pelo botão Ver e aplicar.'` (sem "Tentar de novo");
- `usados + d.itens.length > TETO_MLB` → `fora`;
- senão `prep`.

`prepararTodas()`: `for … await prepararAplicacao(mlItemId, cor, 'substituir')`, **em sequência**. Para o laço em `familia_nao_vigente`, 403, `cancelado` ou na primeira cor `fora` (as seguintes também ficam `fora`, sem chamar a edge). `prepararUma(cor)`: uma chamada + `entrar`.

Prévia, nesta ordem:
- frase de D12 e "Substitui as fotos de cada cor pelas imagens aprovadas.";
- uma `<section aria-label={rotuloCor(cor)}>` por cor: "N imagens novas em M anúncios" e, por MLB, id + `<Comparacao />`; com `erro`: `role="alert"` + "Tentar de novo" (quando cabe); `fora`: "Fica para a próxima rodada";
- `mlbsRepetidos` não vazio: `role="alert"` com a frase de `mlb_repetido` + os MLBs, e **sem** botão de envio;
- há `fora`: "Limite de 12 anúncios por vez. Clique em Aplicar todas de novo quando esta rodada terminar.";
- rodapé: "Vai trocar as fotos de X cores em Y anúncios. Isso é visível para compradores imediatamente. Você pode desfazer depois, cor a cor." + "Cancelar" + "Aplicar nas X cores" (desabilitado com X = 0).

`enviar()`:
1. `if (emVoo.current) return;` liga a trava; `fase = 'enviando'`; guarda `ids` = `aplicacao_id` das linhas com `prep` (o mesmo array é reusado no "Tentar de novo"). Fechar o diálogo fica bloqueado nesta fase.
2. `const r = await confirmarLote(mlItemId, ids)`.
3. `r.ok` → `naoEnviadas[cor] = mensagemErro(erro)` para cada resultado com `erro`; `aoEnviar(...)`.
4. `r.status === 0` ou `>= 500` → `fase = 'sem_resposta'`: "Sem resposta do servidor. O que já foi enviado continua; tente de novo para confirmar." + "Tentar de novo" (chama `enviar()` com os mesmos `ids`) + "Fechar".
5. Outra recusa (`mlb_repetido`, `teto_lote`, `nao_encontrada`, 403…) → volta à prévia com `fraseDaFalha(r)` em `role="alert"`; nada foi enviado.

Andamento: "Lendo o anúncio no Mercado Livre: cor 3 de 8…" com `Progress`; "Enviando…".

Testes (`src/components/galeria/__tests__/aplicar-todas.test.tsx`, mock de `@/lib/galeria/api` e de `@/lib/galeria/carregar-imagem`, este devolvendo `true` por padrão):

- `'prepara as cores em sequência, nunca em paralelo, sempre em substituir'`: com a 1ª promessa pendente, `toHaveBeenCalledTimes(1)`.
- `'prévia única: uma seção por cor com a foto que sai e a foto nova'`: asserta o `src` das `<img>` (não só o `role="img"`, que existe até sem imagem).
- `'cor recusada no preparar aparece com o motivo, fica fora do envio e as outras seguem'`: `confirmarLote` chamado com só o id da outra cor.
- `'foto nova sem url: a cor não é confirmável e oferece Tentar de novo'`.
- `'foto nova com src preenchido que não carrega: a cor não é confirmável e fica fora do envio'`: `carregarImagem` devolve `false` para essa url.
- `'todas as fotos carregam: a cor é confirmável'`: `carregarImagem` chamada para as novas e para as que saem, não para as que continuam.
- `'foto que sai sem url não bloqueia a cor'`.
- `'miniatura que falha já na prévia tira a cor do envio'` (`fireEvent.error` na `<img>`).
- `'Tentar de novo prepara só a cor recusada'`.
- `'MLB em duas cores: explica e não oferece o envio'`: `confirmarLote` nunca chamado.
- `'cor sozinha com 13 MLBs fica fora com a explicação e a seguinte entra'`.
- `'soma acima de 12 MLBs: a cor que não cabe e as seguintes ficam para a próxima rodada, sem preparar as seguintes'`.
- `'Tentar de novo respeita o teto'`: cor refeita que não cabe vira "Fica para a próxima rodada".
- `'envia um pedido só, com os ids exibidos'`: `confirmarLote` 1 vez, `['APL-rosa', 'APL-azul']`.
- `'formato_sem_lote num id vira Não enviada com a frase do formato'`.
- `'resultado com erro num id vira Não enviada daquela cor'`: `aoEnviar` com `{ enviadas: 1, naoEnviadas: { Rosa: expect.stringMatching(/Outra operação/) } }`.
- `'sem resposta do servidor: fica aberto, não chama aoEnviar, e Tentar de novo repete os mesmos ids'`: `falha(0, 'rede')` e depois ok; 2ª chamada com o mesmo array; nenhum texto "Não enviada".
- `'dois cliques seguidos no mesmo diálogo enviam um pedido'`.
- `'recusa do lote pelo servidor (mlb_repetido) volta à prévia com a explicação'`.

Verificação: `pnpm exec vitest run src/components/galeria/__tests__/aplicar-todas.test.tsx`.

### Task 5 — `cores-para-aplicar.tsx` e `GaleriaIA.tsx`

`CoresParaAplicar` ganha `legacy: boolean` e `nomes: Record<number, string>`.

- `Selo` usa `situacaoDaCor` (mesmos textos de hoje).
- Abaixo do nome da cor: `naoEnviadas[cor]` ("Não enviada: …") e/ou `situacao.motivo` ("Não aplicada: …"; para reversão incompleta, só o motivo, sempre visível), em `text-xs text-destructive`.
- Elegíveis = cores com `estado === 'falta'`. Botão "Aplicar todas (N cores)" no cabeçalho quando `isAdmin && !legacy && elegiveis.length >= 2`. Desabilitado, com `title`, sem o `estado` lido ("Lendo as aplicações…") ou com aplicação em andamento ("Espere as aplicações em andamento terminarem.").
- `legacy`: no lugar do botão, "Neste formato as cores dividem o mesmo anúncio no Mercado Livre: aplique uma cor por vez."
- Clique: `refetch()`; com a lista fresca recalcula os elegíveis, limpa `naoEnviadas` e monta `<AplicarTodas key=… />`. `refetch` falhou → `toast.error`, não abre.
- `aoEnviar`: guarda `naoEnviadas`, desmonta o diálogo, `refetch()`, `toast.success('Aplicação iniciada em N cores')` (`toast.error` com N = 0). `aoFechar` também faz `refetch()` (depois de "sem resposta" a lista mostra a verdade). O `refetchInterval` de 5 s que já existe acompanha.
- Texto para admin: "As imagens aprovadas só vão para o Mercado Livre quando você aplica: uma cor por vez ou todas de uma vez."

`GaleriaIA.tsx`: `legacy={!!anuncio && !anuncio.userProducts}` e `nomes` (o `Object.fromEntries(lista.posicoes…)` já usado no `PassoAplicar`, extraído para uma constante).

Testes (`src/pages/__tests__/GaleriaIA.test.tsx`), com fixture nova **User Products** (`userProducts: true`) e 2 cores elegíveis (mock de `@/lib/galeria/carregar-imagem` devolvendo `true`):

- `'UP com 2 cores para aplicar: admin vê Aplicar todas (2 cores)'`.
- `'UP com 2 cores para aplicar: não admin não vê o botão'` (mesma fixture, só `ctx.admin = false`).
- `'o lote só conta cor com imagem para aplicar e o clique prepara só essas'`: Preto falta, Rosa aplicada, Azul falta → "(2 cores)"; `prepararAplicacao` para Preto e Azul, nunca Rosa.
- `'com aplicação em andamento o botão fica desabilitado'`.
- `'anúncio Legacy: sem o botão, com a explicação'`.
- `'a lista por cor mostra o que o estado devolve: Aplicando…, para aplicar e o motivo da falha'` (prova a renderização a partir do `estado`; não prova a continuidade no servidor, que é da Task 2).
- Conferir os testes existentes de "Todas as cores": a fixture atual é `userProducts: false`, então passam a ver a frase do Legacy; ajustar o que quebrar.

Verificação: `pnpm exec vitest run src/pages/__tests__/GaleriaIA.test.tsx src/components/galeria/__tests__/`.

### Task 6 — portão, validação visual e revisão

1. `pnpm preflight` verde.
2. Validação visual com dados simulados, sessão Playwright própria (skill `playwright-cli`), `.env.local` copiado para a worktree. Interceptar `**/functions/v1/galeria-imagens` e `**/functions/v1/galeria-aplicar` com respostas fixas (nenhum `preparar` ou `confirmar_lote` real). Prints reais em 1280 px e 390 px: lista com o botão; diálogo preparando; prévia com 3 cores (uma recusada); MLB repetido; teto; "Sem resposta do servidor"; lista depois do envio com "Aplicando…", "Já no anúncio", "Não enviada" e um motivo de erro; anúncio Legacy. Em 390 px: o diálogo rola por dentro, o rodapé dele fica visível, alvos de 44 px, nada cortado.
3. Revisão independente do código (crítica): Codex Sol mais recente (`codex debug models`), `-c model_reasoning_effort=high -s read-only … < /dev/null`, só com o diff, os arquivos relacionados e este objetivo. Até 3 rodadas.
4. Documentação: `docs/project-status.md` (sem nome de cliente) e o que a skill `docs-update-checklist` apontar.

## Deploy

- Edge que muda: **`galeria-aplicar`** (`supabase functions deploy galeria-aplicar`), depois do push na `main` confirmado; conferir a versão ativa. `_shared/`, `galeria-aplicar-worker` e `galeria-despachante` não mudam.
- Ordem: edge primeiro (a tela atual ignora `preparada` e não chama `confirmar_lote`), depois o front.
- Sem migration.
- Aceite real: primeira rodada num anúncio User Products com 3 ou mais cores, medindo o tempo total e por MLB para rever `TETO_MLB`; fechar a aba logo depois do envio e conferir que todas as cores seguiram.

## Fora desta fatia

- Lote persistido no servidor, fila nova, migration, prazo proporcional ao número de MLBs (emenda (m)).
- Adicionar no lote; "Aplicar todas" em Legacy; aplicação parcial quando há MLB repetido.
- Devolver o formato no `preparar` para a tela avisar antes do envio (D14).
- Verificação MLB↔cor do anúncio inteiro (D5) e serialização de rodadas entre abas (D11).
- Cobertura das aprovadas calculada no servidor (fica o `estado` com até 100).
- "Desfazer todas"; progresso foto a foto na lista de cores.
- Controle de vencimento das URLs da prévia; lista, no diálogo, das imagens que esperam aprovação.
- Limpeza das linhas `preparada` antigas no banco.
- Item que espera mais de 3 min na fila é republicado pelo despachante (mensagem repetida vira `ocupado`): observar na primeira rodada real.
