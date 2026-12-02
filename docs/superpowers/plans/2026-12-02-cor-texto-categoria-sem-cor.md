# Plano — Cor de texto em categoria de Beleza sem atributo de cor (emenda ADR-0044, fase 1) — v3

> Planejador: Fable 5.2 (autorizado pelo Diego em 2026-12-02). v3 incorpora revisão Codex gpt-6.2-astra (REPROVAR) e Grok 4.7 xhigh (APROVAR COM AJUSTES) da v2, e a decisão 7.
> Status: **aguardando 2ª rodada de revisão e aprovação do Diego**. Nada implementado. Títulos esperados nos testes saem da leitura do código; confirmar no RED.

## 0. Decisões fechadas

1. Fase 1 é só a correção genérica; regra por ramo fica para a fase 2 com ADR própria.
2. Em Beleza sem atributo de cor, o título nunca recebe cor cravada, de qualquer origem. Campo de origem `descricao` é descartado; o de origem `manual` é mantido.
3. `HAIR_TONE` isenta a categoria (Coloração fica como hoje).
4. A trava vale em `process-familia` e em `regenerar-copy-familia`. Sem backfill.
5. Fora de escopo: repetição parcial de cor em categoria com cor, emoji da descrição, box sem linha, "Cachos Cachos".
6. Regras novas só com raiz `MLB1246`; o campo só muda em família de uma variação.
7. O veto é opção explícita do pipeline de título em `_shared/ai/`, desligada por padrão. Desligada ⇒ código atual byte a byte. `removerCorDoTitulo` e o `cores: []` por fora estão abandonados.

## 1. O que as revisões mudaram

| Achado | Correção nesta versão |
|---|---|
| Passo 3 novo gravava `'Outra'` em UPDATE e perdia `Outra/vision` fora de Beleza (Codex 1, Grok 1 e 4) | Passo 3 não é tocado. Regra nova só no passo 6, só CREATE, depois da categoria final. |
| Reprocesso perdia a lista de cores (Grok 2) | Cores do veto vêm de função pura: cor do banco ou, se null/'Outra', reextraída do nome. |
| Regeneração gravava em `variacoes` e a cor chegava ao PUT (`_shared/ml/atualizar.ts:104-106`) (Codex 2 e 4, Grok 3) | Regeneração nunca escreve em `variacoes`. Tudo em memória. |
| "Rosa 12" apagava o código; slot sobrevivente incortável → `TituloInviavelError` (Codex 3, Grok 5) | Veto dentro do pipeline, depois da normalização; token com dígito fica; sob veto só token com dígito protege o slot do corte. |
| Kit alcança a regeneração (`src/components/familia-expanded.tsx:932`) (Codex 4, Grok 6) | Regeneração recusa kit com `ehFamiliaDeKit`. |
| `lerRaizCategoria` sem prazo no Redis e cacheando falha (Grok 8) | `comPrazo` no Redis e no fetch; cache só de id `MLB\d+`. |
| Censo sem script, sem colisão de irmãs, sem `Outra/vision` (Codex 5, Grok 7) | Script versionado com os três. |
| "Diff vazio em `_shared/ai/`" contradizia teste novo | Prova = opção desligada ⇒ suíte intacta + testes diferenciais. |

## 2. Desenho

### 2.1 Opção de veto no pipeline (`_shared/ai/`)

**`_shared/ai/titulo-guards.ts`**
- `DadosFonteTitulo` (L9-21) ganha:

```ts
/** Emenda ADR-0044 (2026-12-02): cores que NÃO podem ser cravadas (Beleza sem atributo de cor).
 *  Ausente ou vazio = pipeline de sempre. */
coresVetadas?: string[];
```

- Em `aplicarGuardsTitulo`, ao redor do bloco de cor (L427-455), que fica intacto:
  - Antes da L427: `const variacaoAntesDaCor = out.variacao;` (já normalizada e limpa pelas L419-425).
  - Depois da L455: `if (fonte.coresVetadas?.length) { …veto… }`.
- Veto para `variacao`, partindo de `variacaoAntesDaCor`:
  1. Tokens com dígito sempre ficam (código, tamanho, calibre).
  2. Se todos os tokens sem dígito são palavras de cor vetada (sem acento/caixa), sobram só os tokens com dígito: `'Rosa'` → `''`; `'Rosa 12'` → `'12'`; `'12'` → `'12'`.
  3. Senão, se o slot não tem dígito, é cor do dicionário e não está no nome (`extrairCorDoTexto` + `jaContem`, mesmo teste da L451) → `''`.
  4. Senão, fica como a IA escreveu (`'Rosa Mosqueta'`, `'Tratamento Intensivo Diário'`).
- Veto para demais slots, exceto `produto`, `medida`, `quantidade`: sai quando é inteiro cor vetada e o texto não aparece no nome. `modelo: 'Rosa Mosqueta'` nunca é tocado. Sub-regra separável.

**`_shared/ai/titulo-pos.ts`**
- L101: `variacaoDiscrimina` sob veto e fora da grade vale `/\d/.test(validados.variacao)`; sem veto, a expressão atual. Motivo: sob veto um texto longo pode sobrar; incortável estouraria 60 (`titulo-montar.ts:86, 156-159`).

**`_shared/ai/titulo-grade.ts`**
- Depois da L266: `if (fonte.coresVetadas?.length) out.variacao = '';`.

**Limite conhecido:** `nomePai='Shampoo Rosa Mosqueta'`, `produto='Shampoo'`, `variacao='Rosa'` e nada mais → título "Shampoo". O veto não inventa "Rosa Mosqueta"; isso é da copy (ADR-0198) / fase 2.

### 2.2 Decisão pura (`_shared/cor/sem-atributo.ts`)

```ts
export const RAIZ_BELEZA = 'MLB1246';

export function decisaoCorBeleza(a: {
  schema: AtributoSchema[];
  raizId: string | null;
  operacao: string | null | undefined;
  nomePai: string;
  /** TODAS as variações da família, excluídas da publicação inclusive. */
  variacoes: Array<{ cor: string | null; cor_origem: string | null; nome: string | null }>;
}): { coresVetadas: string[]; descartarCampo: boolean }
```

- **Recorte:** `schema.length > 0`, sem COLOR/MAIN_COLOR (`categoriaAceitaCor`), sem HAIR_TONE, `raizId === RAIZ_BELEZA`. Fora → `{ coresVetadas: [], descartarCampo: false }`.
- **`coresVetadas`:** por variação, a cor real do banco; se null/indefinida, a reextraída do nome com as funções do worker (`extrairCorECodigo`, `extrairCorDeVariacao`; `process-familia/index.ts:161-169`). Exatamente uma cor distinta → essa; senão `[]`.
- **`descartarCampo`:** dentro do recorte, `operacao === 'CREATE'` e `variacoes.length === 1`. Quem aplica filtra `cor_origem === 'descricao'`; `manual` e null nunca.
- Funções existentes não mudam (`removerCorDoSlot`, import de `criar-kit-variacao/processar.ts:17`).

### 2.3 Raiz — arquivo novo `_shared/categoria/raiz.ts`

```ts
export function comPrazo<T>(p: Promise<T>, ms: number, fallback: T): Promise<T>
export async function lerRaizCategoria(
  categoriaId: string,
  deps: { fetchFn?: typeof fetch; cacheGet?: …; cacheSet?: …; timeoutMs?: number } = {},
): Promise<string | null>
```

- Raiz não persistida; `catpath:{id}` guarda só nomes (`domain-discovery.ts:176-199`); `galeria-gerar/index.ts:49-60` e `gerar-foto-kit/index.ts:84-95` sem cache nem guard.
- Molde: `buscarCaminhosCategorias` (`domain-discovery.ts:169-203`) e `comPrazo` (L146-151, privado lá).
- Guard `ehCategoriaMlValida`; Redis com `comPrazo`; fetch com `AbortSignal.timeout`; função inteira em `comPrazo` total (3 s); grava `catraiz:{id}` só se `MLB\d+`; falha nunca cacheada; nunca lança.

### 2.4 Comportamento

| Categoria | Campo vision | Campo descricao | Campo manual | Título |
|---|---|---|---|---|
| Schema/raiz não lidos, ou raiz ≠ MLB1246 | como hoje | mantém | mantém | como hoje |
| Com COLOR/MAIN_COLOR | como hoje | mantém | mantém | como hoje |
| Com HAIR_TONE | como hoje | mantém | mantém | como hoje |
| Beleza sem cor, CREATE, 1 variação | como hoje | **descarta** | mantém | **sem cor cravada** |
| Beleza sem cor, UPDATE ou 2+ variações | como hoje | mantém | mantém | **sem cor cravada** se uma cor só |

## 3. Call sites

### 3.1 `process-familia/index.ts`
- **L131-254 e L600-610: nenhuma alteração** (sem hunk no diff). UPDATE retorna na L241-254 antes de qualquer código novo.
- **Bloco novo depois da L610**, só `claimed.operacao === 'CREATE'` e com cor real ou extraível:
  1. `lerSchemaAtributos` (token da L290) e, só se schema veio sem cor, `lerRaizCategoria(categoriaMlId)`; tudo em `comPrazo`; falha → `[]`.
  2. `decisaoCorBeleza({ schema, raizId, operacao, nomePai, variacoes: resolvidas })`.
  3. Se `descartarCampo`: variações `descricao` com cor real recebem o UPDATE da L606-609 (`corDescartada` da L604) e entram nas descartadas que alimentam `semCor`, `variacoesFinais`, `coresDaFoto` (L611-614).
- **L631-640:** `diagnosticarTitulo` recebe `coresVetadas`.
- Reprocesso: bloco roda de novo; null → L158 reextrai e repete; 'Outra' → veto usa extração do nome.
- Categoria com COLOR: uma leitura de schema a mais (Redis), sem raiz, decisão neutra.

### 3.2 `regenerar-copy-familia/index.ts`
- L46: select + `categoria_ml_id, operacao, kit_multiplicador, kit_variacao_pedido`; variações + `cor_origem`.
- Depois da L53: `ehFamiliaDeKit(familia)` → 422 (critério de `process-familia/index.ts:89-92`). Efeito aceito: kit deixa de regenerar por este endpoint.
- Antes da L57: `resolverConexao` → `getValidAccessTokenConexao` → `lerSchemaAtributos` → `lerRaizCategoria` num único `comPrazo` (4 s); falha → neutra, nunca erro ao operador.
- Em memória: no recorte com 1 variação, variação `descricao` vai com `cor: null` para `gerarCopy` (L67-73) e `posProcessarDescricao` (L104).
- L87-95: `diagnosticarTitulo` recebe `coresVetadas`.
- L106-118: só `familias`. **Nenhum `from('variacoes').update` neste arquivo.**

### 3.3 Não muda
`gerar-texto-kit/index.ts:162`, `_shared/split/titulo-particao.ts:82` (sem `coresVetadas`), `criar-kit-variacao` (recompila), `update-familia-ml`.

## 4. Tarefas TDD

- **T1 — `lerRaizCategoria`** (`_shared/categoria/__tests__/raiz.test.ts`): MLB1246 → retorna e cacheia; cache → sem fetch; 404/JSON inválido/vazio/lança → null sem cache; raiz fora de `MLB\d+` → null sem cache; id inválido → null sem fetch; `cacheGet` pendurado → fetch dentro do prazo; tudo pendurado → null no prazo total (timers falsos).
- **T2 — `decisaoCorBeleza`** (`_shared/cor/__tests__/sem-atributo.test.ts`):

| Caso | Entrada | Esperado |
|---|---|---|
| Shampoo Hairfly MLB1265 | sem cor, MLB1246, CREATE, `Rosa/descricao` | `['Rosa']`, true |
| Condicionador manual | idem, `Marrom Café/manual` | `['Marrom Café']`, true (filtro não pega manual) |
| Sabonete Daludi MLB198494 | idem, `Óleo/descricao` | `['Óleo']`, true |
| Lápis Avil MLB430146 | sem cor, MLB1368, `Preto/descricao` | neutra |
| Chaton Avil MLB47592 | sem cor, MLB1368, 5 cores | neutra |
| Grade Zaven | `[COLOR, SIZE]` | neutra |
| MAIN_COLOR em Beleza | `[MAIN_COLOR]`, MLB1246 | neutra |
| Coloração MLB264861 | `[HAIR_TONE]`, MLB1246 | neutra |
| Schema `[]` | qualquer | neutra |
| Raiz null | sem cor | neutra |
| UPDATE em Beleza | `Rosa/descricao` | `['Rosa']`, false |
| Variação excluída na contagem | CREATE, 2 linhas, mesma cor | `['Rosa']`, false |
| 2 cores distintas | CREATE | `[]`, false |
| Cor null no banco | nome "Shampoo Rosa Mosqueta" | `['Rosa']` |
| Cor 'Outra' no banco | idem | `['Rosa']` |
| Chamada repetida | mesma entrada | mesma saída |
| "Rosa 12" | nome com `12 Rosa` | `['Rosa 12']` |

- **T3 — Veto no pipeline** (`_shared/ai/__tests__/titulo-veto-cor.test.ts`): Rosa Mosqueta com `cores:['Rosa']` e com `cores:[]` → contém "Rosa Mosqueta", sem " Rosa" final; `{produto:'Shampoo', variacao:'Rosa'}` → ≠ "Shampoo Rosa"; `'Marrom Café'` sai; `'BCO'` com vetada `'Branco'` sai (decisão pós-normalização); `'12'` com vetada `'Rosa 12'` fica; `'Rosa 12'` → "12"; `'Rosa Mosqueta'` com `'Rosa'` fica; `'Tratamento Intensivo Diário'` perto de 60 → sem `TituloInviavelError`, ≤60; `diferencial:'Marrom'` sai; `modelo:'Rosa Mosqueta'` intacto; grade com vetada `'Preto'` → sem "Preto", sem erro.
- **T4 — Diferenciais** (mesmo arquivo): `diagnosticarTitulo(s, f)` `toEqual` com `coresVetadas: undefined` e `[]` para: lápis Avil mono "Preto"; chaton 5 cores; grade Zaven mono e multi; alfinete "N.0 PRATA"; Coloração "Preto Azulado"; família sem cor com `variacao` de tamanho.
- **T5 — Suíte existente intacta:** nenhum teste existente editado/removido (só arquivos novos e adições em `sem-atributo.test.ts`); `pnpm test` verde.
- **T6 — Fiação `process-familia`:** diff sem hunk em L131-254 e L600-610; `pnpm preflight`.
- **T7 — Regeneração** (`regenerar-copy-familia/__tests__/veto-cor.test.ts`, mocks de `process-familia/__tests__/trava-kit.test.ts`): kit → 422 sem IA nem update; Beleza `Rosa/descricao` → nenhum update em `variacoes`, `gerarCopy` com `cor: null`, `diagnosticarTitulo` com `['Rosa']`; Redis/schema pendurado → 200 no prazo sem veto; sem conexão → 200 como hoje; COLOR → sem `coresVetadas`.
- **T8 — Censo final + aprovação escrita do Diego.** Bloqueia merge e deploy.
- **T9 — Fumaça pós-deploy:** 3 famílias Hairfly; mono-cor Avil com COLOR, lápis MLB430146, grade Zaven mantêm a cor; nenhuma `variacoes.cor` mudou por regeneração.

## 5. Não-regressão

**Código:** opção desligada ⇒ suíte intacta (T5); diferenciais (T2, T4, T7); passo 3 e UPDATE sem hunk (T6).

**Censo `scripts/censo-cor-beleza/index.ts`** (molde `scripts/censo-descartes/index.ts`, só SELECT, sem IA):
1. Famílias de todas as orgs com variações (cor, origem, nome, excluída), `operacao`, `ml_item_id`, `titulo_ml`, marcas de kit, total de variações.
2. Por categoria: JSON cru de `/categories/{id}/attributes` e `/categories/{id}`, **sem** `parseAtributosSchema` nem `decisaoCorBeleza`.
3. Redis `attrs:v2:{id}` e `catraiz:{id}` quando houver credencial; listar divergência cache × API.
4. Previsão com regra própria do script: campo (Beleza sem cor, CREATE, 1 variação, `descricao`); título (Beleza sem cor, 1 cor; título previsto = `titulo_ml` sem a última ocorrência da cor como palavra inteira).
5. Controle `Outra/vision` em categoria sem cor: previsão "nada muda".
6. Saída por org com totais.

**Bloqueio (qualquer um):** linha afetada fora de MLB1246; em categoria com COLOR/MAIN_COLOR/HAIR_TONE; campo mudando em 2+ variações, UPDATE ou `manual`; qualquer mudança no controle `Outra/vision`; duas famílias da mesma org com título igual após tirar a cor; kit na lista; divergência cache × API em categoria afetada.

**Censo T0 (2026-12-02):** Zaven 0; Avil MLB430146 e MLB47592 (raiz MLB1368) neutras pela decisão 6; afetadas esperadas sob MLB1246: Hairfly, Daludi Shop, DSA; Coloração MLB264861 intacta.

**Revisão manual:** Diego lê a saída por org e aprova por escrito antes do merge.

## 6. Docs e deploy

- ADR-0044 "Emenda (2026-12-02)": tabela 2.4, recorte MLB1246, 1 variação + CREATE, HAIR_TONE, `coresVetadas`, regeneração sem escrita em variações, recusa de kit.
- `docs/reference/edge-functions.md` (process-familia ~L455, pipeline de título ~L491, regenerar-copy-familia ~L843); `docs/TASKS.md` com censo e versões; skill `docs-update-checklist`.
- Deploy: `process-familia`, `regenerar-copy-familia` (funcional); `gerar-texto-kit`, `publicar-split-ml`, `criar-kit-variacao` (recompilam). Refazer grep de importadores transitivos de `titulo-guards.ts`, `titulo-pos.ts`, `titulo-grade.ts`, `sem-atributo.ts` antes. Conferir versão ativa. Sem migration, sem front.

## 7. Riscos e rollback

- Título duplicado em Beleza — censo bloqueia.
- Título pobre quando a copy não preenche `modelo` — limite 2.1.
- Raiz por id fixo — reorganização do ML desliga a trava (volta ao de hoje).
- Campo e texto divergentes após regeneração (sem escrita, sem backfill).
- Kit sem regeneração (botão devolve erro; esconder botão é front, fora).
- Rollback: `git revert` + redeploy das 5. null reextrai no reprocesso (`process-familia/index.ts:158`); 'Outra' pede correção manual. Alcance: Beleza, CREATE, 1 variação.

## 8. Revisor deve atacar

1. Com `coresVetadas` ausente/`[]`, algum caminho em `titulo-guards.ts`, `titulo-pos.ts`, `titulo-grade.ts` difere do atual?
2. Sub-regra dos demais slots derruba algo legítimo? Manter?
3. `variacaoDiscrimina` sob veto: token com dígito protegido pode gerar `TituloInviavelError` novo?
4. Bloco do passo 6 usa a categoria final (`categoriaMlId` após L306-329), não `claimed.categoria_ml_id`?
5. Descartadas ampliadas mantêm `variacoesFinais`, `coresDaFoto`, `coresUnicas` idênticos sem descarte novo?
6. Extração do nome em `decisaoCorBeleza` usa exatamente funções e ordem do worker (L161-169)?
7. Regeneração: prazo total cobre conexão, token, schema, raiz? Algum `update` em `variacoes`?
8. Censo não importa `decisaoCorBeleza` nem `parseAtributosSchema`?
9. `lerRaizCategoria`: algum caminho cacheia falha ou espera sem prazo?
10. Citações: kit guard `process-familia/index.ts:89-92`; `buscarCaminhosCategorias` `domain-discovery.ts:169-203`; canônica "Marrom Café" (`_shared/cor/dicionario.ts:33`); `NUNCA_REDUNDANTE` L575, skip L588.
