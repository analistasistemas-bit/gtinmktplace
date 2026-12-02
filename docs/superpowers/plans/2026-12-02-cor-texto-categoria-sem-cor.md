# Plano v4 — Cor de texto em categoria de Beleza sem atributo de cor (emenda ADR-0044, fase 1)

> Planejador: Fable 5.2 (autorizado pelo Diego em 2026-12-02). v4 incorpora a 2ª revisão (Codex gpt-6.2-astra REPROVAR, Grok 4.7 xhigh APROVAR COM AJUSTES). Decisão 8: sem 3ª revisão de plano; Codex e Grok revisam o CÓDIGO antes do merge. Títulos esperados saem da leitura e são confirmados no RED de cada tarefa.

## 0. Decisões fechadas

1. Fase 1 é só a correção genérica; regra por ramo fica para a fase 2.
2. Em Beleza sem atributo de cor, o título nunca recebe cor cravada, de qualquer origem. Campo de origem `descricao` é descartado; `manual` é mantido.
3. `HAIR_TONE` isenta a categoria.
4. A trava vale em `process-familia` e em `regenerar-copy-familia`. Sem backfill.
5. Fora de escopo: repetição parcial de cor em categoria com cor, emoji da descrição, box sem linha, "Cachos Cachos".
6. Regras novas só com raiz `MLB1246`; o campo só muda em família de uma variação.
7. O veto é opção explícita do pipeline de título (`coresVetadas`), desligada por padrão.
8. v4 vai direto para implementação.

## 1. Desenho

### 1.1 Veto no pipeline (`_shared/ai/`) — uma regra, um slot

**`titulo-guards.ts`**
- `DadosFonteTitulo` (L9-21) ganha `coresVetadas?: string[]`. Ausente ou vazio = pipeline de sempre.
- Em `aplicarGuardsTitulo`, ao redor do bloco de cor (L427-455), que fica intacto:
  - Antes da L427: `const variacaoAntesDaCor = out.variacao;` (já passou por `normalizarSlots` e pela limpeza das L419-425).
  - Depois da L455: `if (fonte.coresVetadas?.length) out.variacao = variacaoSobVeto(variacaoAntesDaCor, fonte.coresVetadas);`
- `variacaoSobVeto(v, vetadas)` (local): tokens = `v` por espaço; palavras vetadas = palavras de todas as cores vetadas, comparadas com `normalizar`. Se todo token **sem dígito** é palavra vetada → só os tokens com dígito; senão `v` intacto.
- Sem regra por dicionário e sem regra para outros slots.

Exemplos: `'Rosa'` → `''`; `'Rosa 12'` → `'12'`; `'12'` → `'12'`; `'BCO'` (normalizado `'BRANCO'`) com vetada `'Branco'` → `''`; `'Rosa Mosqueta'` com `'Rosa'` → fica; `'Tratamento Intensivo Diário 2'` → fica.

**Caso "Café" com vetada "Marrom Café": sai.** Hoje, com cor única, o guard já sobrescreve `variacao` pela cor (L441-442), então "Café" em `variacao` nunca chega ao título atual. O ingrediente vai em `modelo` (não tocado). Manter produziria "… Café … Café" (`variacao` não passa pela redundância, L575/L588). Custo: se a copy não puser "Café" em `modelo`, perde a palavra (registrado em `titulo_descartes`).

**`titulo-pos.ts`** — L101, `variacaoDiscrimina` fora da grade: sob veto `/^\d+(?:\s+\d+)*$/.test(validados.variacao.trim())`; sem veto, `corDiscrimina || semCorMasComVariacao` como hoje.

**`titulo-grade.ts`** — depois da L266: `if (fonte.coresVetadas?.length) out.variacao = '';`

**Chamador:** passa `cores` como hoje e acrescenta `coresVetadas`; o veto prevalece sobre a injeção dentro do pipeline.

### 1.2 Decisão pura — novo `supabase/functions/_shared/cor/decisao-beleza.ts` (`sem-atributo.ts` intocado)

```ts
export const RAIZ_BELEZA = 'MLB1246';

/** Cor única que o pipeline cravaria hoje, ou a já descartada reconhecida pelo nome. [] = nada a vetar. */
export function coresCandidatas(
  coresEfetivas: string[],   // a MESMA lista que vai em `cores` para diagnosticarTitulo
  variacoes: Array<{ cor: string | null; nome: string | null }>,
  nomePai: string,
): string[]

export function decidirCorBeleza(a: {
  schema: AtributoSchema[];
  raizId: string | null;
  operacao: string | null | undefined;
  candidatas: string[];
  /** TODAS as variações da família, excluídas da publicação inclusive. */
  variacoes: Array<{ cor: string | null; cor_origem: string | null }>;
}): { coresVetadas: string[]; descartarCampo: boolean }
```

- `coresCandidatas`: 1 efetiva → ela; 2+ → `[]`; 0 → para variações com cor indefinida (`ehCorIndefinida`), reextrai na ordem do worker (`process-familia/index.ts:161-169`): `extrairCorECodigo(nome ?? '')` como `` `${cor} ${codigo}` ``, senão `extrairCorDeVariacao(nome, nomePai)`; uma distinta → `[ela]`, senão `[]`.
- `decidirCorBeleza`: recorte = `schema.length > 0`, `!categoriaAceitaCor(schema)`, sem `HAIR_TONE`, `raizId === RAIZ_BELEZA`; fora → neutra. Dentro: `coresVetadas = candidatas`; `descartarCampo` = 1 candidata && CREATE && `variacoes.length === 1` && `cor_origem === 'descricao'` && cor real.

### 1.3 Raiz — novo `supabase/functions/_shared/categoria/raiz.ts`

```ts
export function comPrazo<T>(p: Promise<T>, ms: number, fallback: T): Promise<T>  // rejeição também vira fallback
export async function lerRaizCategoria(categoriaId: string, deps?: {...}): Promise<string | null>
```

- `ehCategoriaMlValida` antes de I/O. Cache `catraiz:{id}` com `comPrazo` (500 ms); valor aceito só se `/^MLB\d+$/`.
- `GET https://api.mercadolibre.com/categories/{id}` com `AbortSignal.timeout`; valor = **`path_from_root[0].id`**.
- Grava só id `/^MLB\d+$/`; falha nunca cacheada. Função inteira em `comPrazo` total (3 s) + `.catch(() => null)`. `comPrazo` copiado de `domain-discovery.ts:146-151`, engolindo rejeição.

### 1.4 Comportamento

| Categoria | Campo vision | Campo descricao | Campo manual | Título |
|---|---|---|---|---|
| Schema/raiz não lidos, ou raiz ≠ MLB1246 | como hoje | mantém | mantém | como hoje |
| Com COLOR, MAIN_COLOR ou HAIR_TONE | como hoje | mantém | mantém | como hoje |
| Beleza sem cor, worker CREATE, 1 variação | como hoje | **descarta** | mantém | **sem cor cravada** |
| Beleza sem cor, worker CREATE, 2+ variações | como hoje | mantém | mantém | **sem cor cravada** se 1 cor efetiva |
| Beleza sem cor, worker UPDATE | como hoje | mantém | mantém | herdado (`index.ts:241-254`) |
| Beleza sem cor, regeneração | não escreve | não escreve | não escreve | **sem cor cravada** se 1 cor efetiva |
| Kit, regeneração | — | — | — | como hoje |

## 2. Fiação

### 2.1 `process-familia/index.ts`
- **L131-254:** sem hunk.
- **L355/L374:** `let schemaFinal: AtributoSchema[] | null = null` antes do passo 5c; L355 `schemaFinal = schema`; L374 lambda `lerSchemaAtributos(token, id).then((s) => { if (id === categoriaMlId) schemaFinal = s; return s; })`.
- **L600-623:** sem alteração (`descartadas`/`coresDaFoto` só Vision).
- **Bloco novo depois da L623:**
  1. `const candidatas = coresCandidatas(coresUnicas, variacoesFinais, claimed.nome_pai)`.
  2. Vazia, `!token` ou `!categoriaMlId` → neutra, sem I/O.
  3. Schema = `schemaFinal` se lido e não vazio, senão `lerSchemaAtributos(token, categoriaMlId)`; raiz só se schema veio sem cor. Tudo num `comPrazo(…, 4000, neutra)`.
  4. `decidirCorBeleza({ schema, raizId, operacao: claimed.operacao, candidatas, variacoes: resolvidas })`.
- **L631-640:** `diagnosticarTitulo(slotsTitulo, { …, cores: coresUnicas, coresVetadas: decisao.coresVetadas })`.
- **Depois do try/catch do título (L655), antes do update de `familias` (L656):** se `decisao.descartarCampo`:
  ```ts
  const alvo = resolvidas[0];
  const { data: linhas, error } = await admin.from('variacoes')
    .update(corDescartada ? { cor: corDescartada } : { cor: null, cor_origem: null })
    .eq('id', alvo.id).eq('familia_id', job.familia_id)
    .eq('cor_origem', 'descricao').eq('cor', alvo.cor)
    .select('id');
  ```
  Erro → throw (como L609). 1 linha → descrição montada com cópia de `variacoesFinais` com `cor: corDescartada` (só L659). 0 linhas → `console.warn`, nada muda.
- Título validado antes de qualquer escrita nova; `TituloInviavelError` sai sem gravar.

### 2.2 `regenerar-copy-familia/index.ts`
- L46: + `categoria_ml_id, operacao, kit_multiplicador, kit_variacao_pedido`; variações + `cor_origem`.
- Mover `coresUnicas` e a decisão para antes de `gerarCopy` (L67):
  1. `candidatas = ehFamiliaDeKit(familia) ? [] : coresCandidatas(coresUnicas, variacoes, familia.nome_pai)`.
  2. Vazia ou `categoria_ml_id` inválido → neutra, sem conexão/token/schema/raiz.
  3. Senão `resolverConexao` → `getValidAccessTokenConexao` → `lerSchemaAtributos` → `lerRaizCategoria` em `comPrazo(cadeia().catch(() => neutra), 4000, neutra)`.
  4. `decidirCorBeleza(...)`; só `coresVetadas`.
- Em memória: com `coresVetadas` e 1 variação `descricao`, `gerarCopy` e `posProcessarDescricao` recebem essa variação com `cor: null`. `diagnosticarTitulo` recebe `cores: coresUnicas` original + `coresVetadas`.
- Escrita só em `familias` (L106-118). Nenhum `from('variacoes')`. Kit: fluxo de hoje, sem 422.

### 2.3 Não mudam
`sem-atributo.ts`, `domain-discovery.ts`, `schema.ts`, `gerar-texto-kit`, `titulo-particao.ts`, `update-familia-ml`, front.

## 3. Tarefas TDD

Teste isolado: `pnpm vitest run <arquivo>`. Cada tarefa termina com commit.

- **T1 — Golden do pipeline atual (antes de qualquer mudança).** `_shared/ai/__tests__/titulo-golden.test.ts` + snapshot: pares `(slots, fonte)` sem `coresVetadas`, `expect(diagnosticarTitulo(...)).toMatchSnapshot()` (título e descartes), só chaves reais de `TituloSlots`. Fixtures: lápis Avil mono `cores:['Preto']`; chaton 5 cores; alfinete "N.0 PRATA" `cores:['Prata']`; grade Zaven mono e multi; Coloração "Preto Azulado"; shampoo Rosa Mosqueta `variacao:'Rosa'` `cores:['Rosa']`; família sem cor com tamanho; `variacao:'Rosa 12'` `cores:['Rosa 12']`. Gerar no código atual e commitar antes de tocar `_shared/ai/`. **`vitest -u` proibido nesse arquivo depois.**
- **T2 — `lerRaizCategoria`** (`_shared/categoria/__tests__/raiz.test.ts`): `path_from_root:[{id:'MLB1246'},{id:'MLB1265'}]` → `'MLB1246'` e grava `catraiz:MLB1265`; cache válido → sem fetch; cache inválido (`'Beleza e Cuidado Pessoal'`) → ignora; 404/JSON inválido/vazio/id fora do formato → null sem gravação; id de entrada inválido → null sem fetch; `cacheGet` rejeita ou pendura → segue para fetch no prazo; fetch rejeita/pendura → null no prazo total; `comPrazo` com rejeição → fallback.
- **T3 — `coresCandidatas`** (`_shared/cor/__tests__/decisao-beleza.test.ts`): `['Rosa']`→`['Rosa']`; `['Óleo']`→`['Óleo']`; `['Rosa','Azul']`→`[]`; `['Rosa']` + Outra com nome "Café" → `['Rosa']`; `[]` com cor null e nome "Shampoo Rosa Mosqueta" → uma cor; idem com 'Outra'; `[]` com nome "Shampoo 12 Rosa" → `['Rosa 12']`; duas indefinidas com cores diferentes → `[]`; sem cor extraível → `[]`; idempotente.
- **T4 — `decidirCorBeleza`** (tabela, `candidatas:['X']`): shampoo MLB1265 `[BRAND]`/MLB1246/CREATE/1 descricao → `['X']`, true; manual → `['X']`, false; origem null → `['X']`, false; sabonete Daludi → `['X']`, true; lápis MLB1368 → neutra; chaton MLB1368 5 var → neutra; `[COLOR]` → neutra; `[MAIN_COLOR]` → neutra; `[HAIR_TONE]` → neutra; schema `[]` → neutra; raiz null → neutra; UPDATE → `['X']`, false; 2 linhas (1 excluída) → `['X']`, false; cor já 'Outra' → `['X']`, false; `candidatas: []` → neutra.
- **T5 — Veto em `variacao`** (`_shared/ai/__tests__/titulo-veto-cor.test.ts`, via `posProcessarTitulo`, helpers de `titulo-identidade.test.ts:6-9`): Rosa Mosqueta com `cores:['Rosa']` e com `[]` → contém "Rosa Mosqueta", sem " Rosa" final; `nomePai:'Shampoo Rosa Mosqueta'`, `{produto:'Shampoo', variacao:'Rosa'}` → `'Shampoo'`; `{modelo:'Óleo de Banho', variacao:'Óleo'}` → contém "Óleo de Banho", sem " Óleo" final; `'Marrom Café'` → sem "Marrom"; `modelo:'Natuplant Café', variacao:'Café'`, vetada `'Marrom Café'` → "Café" uma vez; `'BCO'` com `'Branco'` → sem "Branco"; `'12'` com `'Rosa 12'` → "12"; `'Rosa 12'` → "12" sem "Rosa"; `'Rosa Mosqueta'` com `'Rosa'` → fica; `modelo:'Rosa'` → permanece. Verificar também o golden.
- **T6 — `variacaoDiscrimina` sob veto:** `{produto:'Condicionador Hidratante Concentrado', medida:'1000ml', variacao:'Tratamento Intensivo Diário 2'}`, vetada `'Rosa'` → não lança, ≤60, sem "Rosa"; sem o "2" → não lança; `variacao:'12'` com título estourando por outros slots → "12" fica.
- **T7 — Veto na grade:** `grade:true`, `cores:['Preto']`, vetada `'Preto'` → sem "Preto", sem erro; sem vetada → com "Preto". Rodar também `titulo-grade.test.ts` e golden.
- **T8 — Regeneração** (`regenerar-copy-familia/__tests__/veto-cor.test.ts`, molde `process-familia/__tests__/trava-kit.test.ts`): Beleza `Rosa/descricao` → `diagnosticarTitulo` com `cores:['Rosa']` + `coresVetadas:['Rosa']`, `gerarCopy` com `cor: null`, nenhum update em `variacoes`; 2 variações (Rosa/descricao + Outra nome "Café") → `['Rosa']`, `gerarCopy` com cores originais; cor já null com nome → cor extraída, duas chamadas iguais; COLOR → sem veto; lápis MLB1368 → sem veto; kit (`kit_variacao_pedido` / `kit_multiplicador`) → 200, `resolverConexao` não chamado, argumentos iguais aos de hoje; família sem cor → `resolverConexao` não chamado; schema pendurado → 200 no prazo sem veto; token rejeita → 200 sem veto.
- **T9 — Worker** (`process-familia/__tests__/veto-cor.test.ts`): CREATE "Shampoo Natuplant Rosa Mosqueta" Beleza → `coresVetadas:['Rosa']`, update com 4 filtros depois de `diagnosticarTitulo`; update 0 linhas → não lança, descrição com cor lida; `TituloInviavelError` → nenhum update; "Shampoo 12 Rosa" com `variacao:'Rosa 12'` → título com "12", `removerCorDosSlots` não chamado com `'Rosa 12'`; 2 variações → `['Rosa']`, nenhum update novo; categoria anterior Beleza → final COLOR: sem veto/update; anterior COLOR → final Beleza: veto presente; lápis e chaton → sem veto/update; raiz pendurada → processa sem veto; UPDATE → retorna antes, sem `diagnosticarTitulo`; kit → recusa de hoje. `git diff main -- process-familia/index.ts` sem hunk em L131-254 e L600-623.
- **T10 — Gate:** `git diff --stat main -- 'supabase/functions/**/__tests__/**'` só arquivos novos; `git diff --stat main -- supabase/functions/_shared/cor/sem-atributo.ts` vazio; `pnpm build` e `pnpm preflight` verdes.
- **T11 — Censo** (`scripts/censo-cor-beleza/index.ts` + `slots.json`, molde `scripts/censo-descartes/index.ts`, `npx --no-install tsx`). Etapa A (só SELECT): todas as orgs; JSON cru `/categories/{id}/attributes` e `/categories/{id}`; não importa `decidirCorBeleza` nem `parseAtributosSchema`; Redis `attrs:v2`/`catraiz` se houver credencial; controle `Outra/vision` (campo não muda). Etapa B (só afetadas): 1 chamada de IA por família para `titulo_slots` em `slots.json` (reutilizado); `diagnosticarTitulo` real sem e com `coresVetadas`; colisão contra `titulo_ml` da org e demais títulos novos. Bloqueio: afetada fora de MLB1246 ou com COLOR/MAIN_COLOR/HAIR_TONE; campo mudando em 2+ variações, UPDATE ou manual; mudança no controle; kit afetado; colisão na org; divergência cache × API. Saída por org em `docs/TASKS.md`.
- **T12 — Aprovação escrita do Diego** do censo. Sem isso, sem merge.
- **T13 — Docs, revisão, deploy.** ADR-0044 "Emenda (2026-12-02)" (tabela 1.4, regra de `variacao`, caso "Café", `coresVetadas`, limites); `docs/reference/edge-functions.md` (~L455, ~L491, ~L843); `docs/TASKS.md`; skill `docs-update-checklist`. Revisão Codex + Grok do diff. Deploy: `_shared` alterados (`ai/titulo-guards.ts`, `ai/titulo-pos.ts`, `ai/titulo-grade.ts`, `cor/decisao-beleza.ts`, `categoria/raiz.ts`); importadores por grep: `process-familia`, `regenerar-copy-familia`, `gerar-texto-kit`, `publicar-split-ml`; confirmar o fecho com `deno info` em todas as funções antes; conferir versão ativa.
- **T14 — Fumaça:** 3 famílias Hairfly; mono-cor Avil com COLOR, lápis MLB430146, grade Zaven mantêm a cor; nenhuma `variacoes.cor` mudou por regeneração.

## 4. Riscos, limites e rollback

- **Anúncio já publicado não perde a cor:** o update não envia título e a descrição sincronizada remonta com a cor do banco (`update-familia-ml/processar.ts:635`). Regenerar muda só `titulo_ml`/`descricao_ml` locais. Consequência aceita da decisão 4 (Diego corrige pelo Atualizar).
- Campo e texto divergentes após regeneração.
- Título pobre se a copy põe a cor em `variacao` e não põe o nome comercial em `modelo`.
- Partição de split (`titulo-particao.ts:82`) sem a opção: continua cravando.
- Título duplicado em Beleza — censo bloqueia.
- Raiz por id fixo — reorganização do ML desliga a trava.
- Schema `[]` cacheado 30 dias (`schema.ts:73-81`) desliga a trava para a categoria até expirar.
- Latência: até 4 s extras só para família com cor única candidata; o prazo não cancela renovação de token em andamento.
- Rollback: `git revert` + redeploy do mesmo conjunto. null reextrai no reprocesso (`process-familia/index.ts:158`); 'Outra' pede correção manual. Alcance: Beleza, CREATE, 1 variação.

## 5. Revisor de código deve atacar

1. Golden de T1 passa sem atualização de snapshot?
2. `variacaoAntesDaCor` capturada depois das L419-425 e antes do bloco de cor?
3. Update novo do worker com 4 filtros e depois do título validado?
4. `coresDaFoto`/`descartadas` só Vision?
5. Bloco novo usa `categoriaMlId` final; `schemaFinal` reusado só com id conferido?
6. Regeneração consulta conexão para kit ou família sem candidata?
7. Algum `await` da cadeia fora do `comPrazo`?
8. Censo não importa `decidirCorBeleza` nem `parseAtributosSchema`.
