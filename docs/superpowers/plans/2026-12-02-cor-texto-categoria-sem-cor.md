# Plano — Cor de texto em categoria de Beleza sem atributo de cor (emenda ADR-0044, fase 1)

> Planejador: Fable 5.2 (autorizado pelo Diego em 2026-12-02). Grilling com o Diego em 2026-12-02.
> Status: **aguardando aprovação do Diego**. Nada implementado.

## 0. Decisões fechadas e achados

**Decisões do Diego (1 a 6):**
1. Fase 1 é só a correção genérica; regra por ramo fica para a fase 2 com ADR própria.
2. Em categoria sem atributo de cor, o título nunca recebe cor cravada, de qualquer origem. Campo de origem `descricao` é descartado como o de `vision`; o de `manual` é mantido.
3. `HAIR_TONE` isenta a categoria das regras novas (Coloração fica como hoje).
4. A trava vale em `process-familia` e em `regenerar-copy-familia`. Sem backfill.
5. Fora de escopo: repetição parcial de cor em categoria com cor, emoji da descrição, box sem linha, "Cachos Cachos".
6. (a) As regras novas só valem quando a raiz da categoria (`path_from_root[0].id`) é `MLB1246` "Beleza e Cuidado Pessoal". Fora dela, tudo como hoje, inclusive o descarte de `vision` da emenda de 27/10. (b) Nunca alteram o campo cor de família com 2+ variações. Motivo: o censo T0 achou Avil em categoria sem cor (lápis MLB430146; chaton MLB47592 com 5 cores por família), ambas sob MLB1368.

**Achados:**
- **Descartar o campo e passar `cores: []` não basta.** `_shared/ai/titulo-guards.ts:451` só zera `variacao` quando a cor não está no nome ("Rosa" em "Rosa Mosqueta" sobrevive); `variacao` nunca sai por redundância (L575). No CREATE a copy é escrita vendo a cor (`process-familia/index.ts:261-276`). `removerCorDosSlots` poupa cor com respaldo na fonte (`_shared/cor/sem-atributo.ts:46-55`). Precisa de passo novo que zere `variacao` quando ela é só cor.
- **`titulo_slots` não é persistido** (só `titulo_ml` e `titulo_descartes`, migration `20260812182613`). O retroteste é um censo (seção 5).
- **`HAIR_TONE` dentro de `categoriaAceitaCor` faria a cor de Vision voltar à Coloração.** `categoriaAceitaCor` fica intocada; `HAIR_TONE` só isenta as regras novas.
- **A raiz da categoria não está persistida** (`familias` tem `categoria_ml_id`, `categoria_nome`). `buscarCaminhosCategorias` (`_shared/ml/domain-discovery.ts:162-200`) cacheia `catpath:{id}` mas devolve só nomes. `galeria-gerar/index.ts:49-58` e `gerar-foto-kit/index.ts:84-91` leem ids sem cache, locais à função.

## 1. Desenho

Mudança em: `_shared/cor/sem-atributo.ts`, arquivo novo `_shared/categoria/raiz.ts` e os dois call sites. **Nenhum arquivo de `_shared/ai/` é tocado.**

### 1.1 `supabase/functions/_shared/categoria/raiz.ts` (novo)

```ts
/** Id da categoria-raiz (`path_from_root[0].id`, GET público). Falha → null. Cacheado no Redis. */
export async function lerRaizCategoria(
  categoriaId: string,
  deps: { fetchFn?: typeof fetch; cacheGet?: typeof redisGet; cacheSet?: typeof redisSet } = {},
): Promise<string | null>
```

Molde de `buscarCaminhosCategorias`: guard `ehCategoriaMlValida`, chave `catraiz:{id}`, `AbortSignal.timeout(3_000)`, nunca lança, deps injetáveis. Arquivo novo para não alargar o redeploy. Comparar por nome ("Beleza e Cuidado Pessoal") foi descartado: renome no ML desligaria a trava em silêncio.

### 1.2 `supabase/functions/_shared/cor/sem-atributo.ts`

```ts
export const RAIZ_BELEZA = 'MLB1246';

/** Regra de cor da categoria. Fora de Beleza, com COLOR/MAIN_COLOR, ou sem leitura → como hoje. */
export function regraCorCategoria(
  schema: AtributoSchema[],
  raizId: string | null,
  nVariacoes: number,
): { descarta: string[]; vetaTitulo: boolean } {
  if (categoriaAceitaCor(schema)) return { descarta: [], vetaTitulo: false };
  const hoje = { descarta: ['vision'], vetaTitulo: false }; // emenda 27/10, intacta
  if (raizId !== RAIZ_BELEZA || schema.some((a) => a.id === 'HAIR_TONE')) return hoje;
  return { descarta: nVariacoes === 1 ? ['vision', 'descricao'] : ['vision'], vetaTitulo: true };
}

/** Tira a cor sem respaldo de todos os slots e zera `variacao` quando ela é só cor. */
export function removerCorDoTitulo<T extends { variacao?: string }>(slots: T, cores: string[], fonteNome: string): T {
  const s = removerCorDosSlots(slots, cores, fonteNome);
  const corPalavras = new Set(cores.flatMap((c) => palavras(semAcento(c))));
  const v = palavras(semAcento(s.variacao ?? ''));
  return v.length && v.every((p) => corPalavras.has(p)) ? { ...s, variacao: '' } : s;
}
```

`nVariacoes` = total de variações da família (mesmo número de `corSemAtributo`, `process-familia/index.ts:218`). Funções existentes não mudam; `removerCorDoSlot` (`criar-kit-variacao/processar.ts:17`) igual.

### 1.3 Comportamento

| Categoria | Campo vision | Campo descricao | Campo manual | Título |
|---|---|---|---|---|
| Schema não lido | mantém | mantém | mantém | como hoje |
| Com COLOR/MAIN_COLOR (qualquer raiz) | mantém | mantém | mantém | como hoje |
| Sem cor, raiz ≠ MLB1246 ou não lida | descarta (hoje) | mantém | mantém | como hoje |
| Sem cor, com HAIR_TONE | descarta (hoje) | mantém | mantém | como hoje |
| Sem cor, MLB1246, 1 variação | descarta (hoje) | **descarta** | mantém | **sem cor cravada** |
| Sem cor, MLB1246, 2+ variações | descarta (hoje) | mantém | mantém | **sem cor cravada** se sobrar uma cor só |

Com 2+ cores reais o guard já não crava (`titulo-guards.ts:432, 443-450`).

## 2. Mapa de mudanças

**`_shared/categoria/raiz.ts`** (novo): `lerRaizCategoria`.

**`_shared/cor/sem-atributo.ts`**: `RAIZ_BELEZA`, `regraCorCategoria`, `removerCorDoTitulo`.

**`process-familia/index.ts`**
- L203-214: `descartaCorDaFoto` devolve a regra; lê schema como hoje; só com `!categoriaAceitaCor(schema)` chama `lerRaizCategoria` (categoria com COLOR não lê raiz). `categoriaChecada` (L206, 212) igual.
- L203: predicado vira `descartavel = (v) => regra.descarta.includes(v.cor_origem)`.
- L215: gate `some(corDaFoto)` vira "tem alguma cor real". Efeito fora de Beleza: uma leitura de schema a mais (Redis, TTL 30d) e, sem cor, uma de raiz; resultado = regra de hoje.
- L216-220: forma inalterada.
- L600-603 (CREATE): mesmo predicado com a regra de `categoriaMlId`; gate "tem cor real".
- L614-618: guardar `coresReaisBrutas` (antes do descarte, qualquer origem). Com `regra.vetaTitulo` → `removerCorDoTitulo(copy.titulo_slots, coresReaisBrutas, nomes)`; sem veto, ramo atual byte a byte.
- L619-622: descrição sem mudança.
- L635: `cores: regra.vetaTitulo && coresUnicas.length === 1 ? [] : coresUnicas`.
- Reprocesso: passo 6 reusa a regra do passo 3.

**`regenerar-copy-familia/index.ts`**
- L46: select ganha `categoria_ml_id, tipo_aviamento, operacao`; variações `id, cor_origem`.
- Antes de L57: obter a regra (seção 3).
- L57-65: origem em `regra.descarta` → `corSemAtributo(n, tipo_aviamento, operacao)`, persistido em `variacoes` (null zera `cor_origem`, como `process-familia:607`); erro → 500.
- L78-91: mesmo `removerCorDoTitulo` e `cores: []`.

**Não mudam:** grade (Zaven, `titulo-grade.ts:264-266`; roupa fora de MLB1246; censo: zero linhas Zaven); UPDATE (`process-familia` retorna cedo L241-254); kits (`process-familia` recusa kit L85-90; `gerar-texto-kit/index.ts:162` e `_shared/split/titulo-particao.ts:82` fora; variação de kit `cor_origem: null`).

## 3. Schema e raiz na regeneração

Padrão de `atributos-familia/index.ts:29, 73-76`: `resolverConexao(adminClient(), orgId, 'mercado_livre')` → `getValidAccessTokenConexao` → `lerSchemaAtributos` (Redis) → só se sem cor, `lerRaizCategoria` (público). Falha em 1-3 → schema `[]` → neutra; falha em 4 → raiz null → como hoje. Nunca erro ao operador.

## 4. Tarefas TDD

- **T0 — Censo inicial:** rodado (seção 5).
- **T1 — `lerRaizCategoria`** (`_shared/categoria/__tests__/raiz.test.ts`): `path_from_root[0].id='MLB1246'` → retorna e grava cache; cache presente → sem fetch; 404/JSON inválido/vazio/fetch lança → null; id fora de `MLB\d+` → null sem fetch.
- **T2 — `regraCorCategoria`** (`it.each`, helper `attr`):

| Caso | schema | raiz | nVar | Esperado |
|---|---|---|---|---|
| Schema não lido | `[]` | qualquer | 1 | `[]`, false |
| Aviamento Avil | `[BRAND, COLOR]` | MLB1368 | 1 | `[]`, false |
| Beleza com COLOR | `[COLOR]` | MLB1246 | 1 | `[]`, false |
| Lápis Avil MLB430146 | `[BRAND]` | MLB1368 | 1 | `['vision']`, false |
| Chaton Avil MLB47592 | `[BRAND]` | MLB1368 | 5 | `['vision']`, false |
| Raiz não lida | `[BRAND]` | null | 1 | `['vision']`, false |
| Coloração MLB264861 | `[BRAND, HAIR_TONE]` | MLB1246 | 1 | `['vision']`, false |
| Shampoo MLB1265 | `[BRAND]` | MLB1246 | 1 | `['vision','descricao']`, true |
| Sabonete Daludi MLB198494 | `[BRAND]` | MLB1246 | 1 | `['vision','descricao']`, true |
| Beleza multivariação | `[BRAND]` | MLB1246 | 2 | `['vision']`, true |

`'manual'` nunca em `descarta`.
- **T3 — `removerCorDoTitulo`:** Rosa Mosqueta (`variacao:'Rosa'` → `''`, `modelo` intacto); Café Marrom (→ `''`); `'Marrom'` com `'Café Marrom'` → `''`; `'Rosa Mosqueta'` com `'Rosa'` fica; `'300ml'` fica; cores `[]` → mesmo objeto.
- **T4 — Título ponta a ponta** (`_shared/ai/__tests__/titulo-categoria-sem-cor.test.ts`): shampoo sem " Rosa" final; controle sem trava termina em "Rosa"; condicionador sem "Marrom", "Café" uma vez; sabonete Daludi contém "Óleo de Banho" sem " Óleo" final; lápis Avil mantém "Preto"; chaton 5 cores igual a hoje; Coloração mantém "Preto Azulado"; grade `cores:['Preto']` mantém "Preto".
- **T5/T6 — Fiação** `process-familia` e `regenerar-copy-familia`: `pnpm preflight` + diff; ramo sem veto textualmente o atual.
- **T7 — Censo final + revisão do Diego.** Bloqueia merge e deploy.
- **T8 — Fumaça pós-deploy:** regenerar as 3 Hairfly do relato; regenerar mono-cor Avil com COLOR, o lápis MLB430146 e uma grade Zaven — os três mantêm a cor.

## 5. Retroteste — censo em todas as organizações

**Estrutural:** `git diff --stat main -- supabase/functions/_shared/ai/` vazio; linhas novas só atrás de `regra.*`; suíte de título (inclui `titulo-grade.test.ts`) passa sem alteração.

**Censo (só SELECT, sem IA):** toda variação com cor real, todas as orgs (org, família, `codigo_pai`, `nome_pai`, `operacao`, `ml_item_id`, categoria, `titulo_ml`, `tipo_aviamento`, `grade_tamanho`, cor, `cor_origem`, total de variações). Oráculo = JSON cru de `GET /categories/{id}/attributes` e `GET /categories/{id}` (`path_from_root[0].id`), **sem** usar `regraCorCategoria`. Prever campo (descricao, MLB1246, sem COLOR/MAIN_COLOR/HAIR_TONE, 1 variação → null ou 'Outra') e título (sobra 1 cor; marcar quando `titulo_ml` contém a cor). Saída por org com totais.

**Bloqueio (qualquer um):** linha com raiz ≠ MLB1246; linha em categoria com COLOR/MAIN_COLOR/HAIR_TONE; campo mudando em família com 2+ variações; campo mudando em origem `manual`.

**T0 (2026-12-02):** Zaven 0 linhas. Avil: MLB430146 e MLB47592 sob MLB1368 → com a decisão 6 ficam neutras; censo final tem de dar 0 linhas Avil. Afetadas esperadas (todas MLB1246): Hairfly (MLB1265, MLB32130, MLB388017, MLB264874), Daludi Shop (MLB198494), DSA (MLB264874, MLB264880, MLB1262, MLB199648). Coloração MLB264861: 13 famílias intactas (HAIR_TONE).

**Revisão manual:** o Diego lê a lista final por org e aprova por escrito. Olhar irmãs que ficariam com título igual, e kit/grade na lista.

**Limite:** produção lê schema/raiz do Redis; censo lê ao vivo.

## 6. Docs e deploy

- `docs/decisions/0044-cor-no-titulo-mono-cor.md`: "Emenda (2026-12-02)" com a tabela 1.3, recorte MLB1246, regra de 1 variação, HAIR_TONE, regeneração, sem backfill; "cor do nome/descrição e manual não mudam" (27/10) deixa de valer só dentro de Beleza.
- `docs/reference/edge-functions.md` (process-familia ~L455, regenerar-copy-familia ~L843); `docs/TASKS.md` com censo final e versões; skill `docs-update-checklist`.
- Deploy: `process-familia`, `regenerar-copy-familia`, `criar-kit-variacao` (recompila). Conferir versão ativa. Sem migration, sem front.

## 7. Riscos e rollback

- Título duplicado em Beleza (irmãs que só diferem na cor) — revisão T7.
- Raiz por id fixo: se o ML reorganizar a árvore, a trava desliga e volta ao comportamento de hoje (nada quebra fora da Hairfly).
- Regeneração grava 'Outra'/null em família publicada; efeito no `update-familia-ml` só lido no filtro de descrição (`update-familia-ml/processar.ts:635`). Saída: não persistir quando há `ml_item_id`.
- Categoria trocada à mão não regenera título.
- Rollback: `git revert` + redeploy das 3. Cor gravada como 'Outra'/null não volta sozinha (simples reextrai no reprocesso, `process-familia:158`). Alcance: só Beleza com 1 variação.

## 8. Revisor independente (Codex) deve atacar

1. Ramo sem veto byte-idêntico nos dois arquivos; gates L215/L600.
2. Categoria com COLOR nunca chama `lerRaizCategoria`.
3. `categoriaChecada` × veto no reprocesso com cor manual no passo 6.
4. `nVariacoes` = total da família (inclui excluídas da publicação), igual ao de `corSemAtributo`, nos dois call sites.
5. `removerCorDoTitulo` zerando `variacao` legítima (cor "Rosa 12", `process-familia:163`, `variacao:'12'`).
6. `cores: []` com `variacao` não vazia liga `semCorMasComVariacao` (`titulo-pos.ts:98`) → `TituloInviavelError` novo em Beleza?
7. Escrita em `variacoes` na regeneração (RLS) e ordem vs update de `familias`.
8. `regenerar-copy-familia` não recusa kit: a tela permite regenerar kit em Beleza?
9. Censo usa JSON cru da API como oráculo, não `regraCorCategoria`.
10. `lerRaizCategoria`: guard de formato antes da URL; timeout em toda espera.
