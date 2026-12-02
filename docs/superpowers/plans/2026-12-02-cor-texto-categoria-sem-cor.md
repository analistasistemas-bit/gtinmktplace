# Plano — Cor de texto em categoria sem cor (emenda ADR-0044, fase 1)

> Planejador: Fable 5.2 (autorizado pelo Diego em 2026-12-02). Grilling com o Diego em 2026-12-02.
> Status: **aguardando aprovação do Diego**. Nada implementado.

## Decisões do Diego (fechadas)

1. Fase 1 = só correção genérica da cor; regra por ramo (cosmético: emoji 🧵, box sem linha, "Cachos Cachos") é a fase 2, com ADR própria.
2. Categoria do ML sem atributo de cor: título nunca recebe cor cravada (qualquer origem). Campo cor da variação: `descricao` descartada como `vision`; `manual` mantida.
3. `HAIR_TONE` (Coloração) fica como hoje (ver achado C).
4. Trava em `process-familia` **e** `regenerar-copy-familia`. Sem backfill; publicados o Diego corrige pelo fluxo Atualizar.
5. Fora de escopo: repetição parcial de cor em categoria COM cor (caminho Avil), emoji, box.
6. Não-regressão obrigatória para **Avil, Zaven e Daludi Shop**.

## 0. Achados que mudam o desenho

**A. Descartar o campo e passar `cores: []` não basta.** `_shared/ai/titulo-guards.ts:451` (ADR-0198) só zera `variacao` quando a cor **não** está no nome. Em "Shampoo Natuplant Rosa Mosqueta 300ml", "Rosa" está no nome, então o slot sobrevive e `variacao` nunca é removido por redundância (`NUNCA_REDUNDANTE`, L575). No CREATE a copy é escrita vendo a cor (`process-familia/index.ts:261-276`), porque a categoria só sai no passo 5c. O `removerCorDosSlots` existente não ajuda: `semRespaldo` (`_shared/cor/sem-atributo.ts:46-55`) poupa cor que está na fonte. Falta um passo que tire de `variacao` o que for só cor.

**B. `titulo_slots` não é persistido** (só `titulo_ml` e `titulo_descartes`). Não dá para retestar sem chamar a IA de novo. A prova vira censo determinístico (seção 5).

**C. Decisão 3 literal muda a Coloração.** Hoje, em MLB264861 (sem `COLOR`), a cor de Vision já é descartada. Pôr `HAIR_TONE` dentro de `categoriaAceitaCor` faria a cor da caixa da tintura voltar a ser cravada. O plano preserva a intenção ("Coloração exatamente como hoje"): `categoriaAceitaCor` fica intocada e `HAIR_TONE` só isenta as regras novas (descricao, manual, veto de título).

## 1. Desenho

Toda a mudança fica em `_shared/cor/sem-atributo.ts` e nos dois call sites. **`_shared/ai/**` não é tocado** (guards, pós, montagem, grade); isso sustenta a prova da Avil e da Zaven.

```ts
/** Regra de cor da categoria. Schema vazio ou com COLOR/MAIN_COLOR → nada muda. */
export function regraCorCategoria(schema: AtributoSchema[]): { descarta: string[]; vetaTitulo: boolean } {
  if (categoriaAceitaCor(schema)) return { descarta: [], vetaTitulo: false };
  // HAIR_TONE ("Tom"): cor do nome/manual é o tom do produto; só a da foto segue descartada.
  if (schema.some((a) => a.id === 'HAIR_TONE')) return { descarta: ['vision'], vetaTitulo: false };
  return { descarta: ['vision', 'descricao'], vetaTitulo: true };
}

/** Categoria sem cor: tira cor sem respaldo dos slots e zera `variacao` quando ela é só cor. */
export function removerCorDoTitulo<T extends { variacao?: string }>(slots: T, cores: string[], fonteNome: string): T {
  const s = removerCorDosSlots(slots, cores, fonteNome);
  const corPalavras = new Set(cores.flatMap((c) => palavras(semAcento(c))));
  const v = palavras(semAcento(s.variacao ?? ''));
  return v.length && v.every((p) => corPalavras.has(p)) ? { ...s, variacao: '' } : s;
}
```

`removerCorDoSlot` não muda (único import de `criar-kit-variacao/processar.ts:17`, uso L295).

| Schema | Campo vision | Campo descricao | Campo manual | Título |
|---|---|---|---|---|
| vazio (não lido) | mantém | mantém | mantém | como hoje |
| COLOR/MAIN_COLOR (Avil, Zaven) | mantém | mantém | mantém | como hoje |
| HAIR_TONE sem COLOR (Coloração) | descarta (hoje) | mantém | mantém | como hoje |
| sem cor (shampoo, máscara, sérum) | descarta (hoje) | **descarta** | mantém | **sem cor cravada** |

## 2. Mapa de mudanças

**`supabase/functions/_shared/cor/sem-atributo.ts`** — acrescentar as duas funções. Nada existente muda.

**`supabase/functions/process-familia/index.ts`**
- L203-214: `descartaCorDaFoto` passa a devolver `regraCorCategoria(schema)`. Sem token/categoria/erro → schema `[]` → regra neutra. `categoriaChecada` (L206, 212) igual.
- L203: predicado `corDaFoto` vira `descartavel = (v) => regra.descarta.includes(v.cor_origem)`.
- L215: gate `resolvidasBrutas.some(corDaFoto)` vira "tem alguma cor real". Efeito na Avil: uma leitura a mais de schema (Redis, TTL 30d, `_shared/categoria/schema.ts:69-83`) com resultado neutro — único efeito observável em categoria com COLOR.
- L216-220: forma inalterada; `corSemAtributo` decide null ou 'Outra'.
- L600-603 (CREATE): mesmo `descartavel` com a regra de `categoriaMlId`; gate vira "tem cor real" (o veto precisa da regra mesmo só com cor manual).
- L614-618: guardar `coresReaisBrutas` (antes do descarte, qualquer origem). Se `regra.vetaTitulo` → `slotsTitulo = removerCorDoTitulo(copy.titulo_slots, coresReaisBrutas, nomes)`; senão o ramo atual byte a byte.
- L619-622: descrição sem mudança de código.
- L635: `cores: regra.vetaTitulo && coresUnicas.length === 1 ? [] : coresUnicas`.
- Reprocesso com categoria já checada no passo 3: reusar a regra lida lá (o veto vale por causa da cor manual).

**`supabase/functions/regenerar-copy-familia/index.ts`**
- L46: select ganha `categoria_ml_id, tipo_aviamento, operacao`; variações `id, cor_origem`.
- Antes de L57: obter a regra (seção 3).
- L57-65: variação com origem em `regra.descarta` → `cor = corSemAtributo(n, tipo_aviamento, operacao)` (n = total de variações, igual `process-familia:218`); persistir em `variacoes` (null zera `cor_origem`, como `process-familia:607`); erro de escrita → 500.
- L78-91: mesmo `removerCorDoTitulo` e `cores: []`.

**Multivariação:** com 2+ cores o guard nunca crava e zera `variacao` (`titulo-guards.ts:432, 443-450`; grade `titulo-grade.ts:264`). O veto só troca o ramo quando sobra exatamente uma cor real.

**UPDATE:** `process-familia` retorna cedo (L241-254); título herdado não é regenerado. Só o campo muda, mesmo caminho da cor de Vision. Em categoria com COLOR nada muda.

**Kits:** `process-familia` recusa kit (L85-90); `criar-kit-variacao` só importa `removerCorDoSlot` (recompila); variação de kit tem `cor_origem: null` (`criar-kit-variacao/processar.ts:381`, `criar-kit-vinculado/processar.ts:257`); `gerar-texto-kit/index.ts:162` e `_shared/split/titulo-particao.ts:82` ficam fora.

**Grade (Zaven, ADR-0184):** nenhum arquivo do caminho da grade muda. Em categoria de roupa com `COLOR` a regra é neutra e o título sai byte-idêntico. Grade em categoria sem cor: `titulo-grade.ts:266` zera `variacao` com `cores: []`, sem risco novo de `TituloInviavelError`. Detecção de grade (`copywriter-prompt.ts:414-426`) não depende de cor.

## 3. Schema na regeneração

Padrão de `atributos-familia/index.ts:29, 73-76`: `resolverConexao(adminClient(), orgId, 'mercado_livre')` → `getValidAccessTokenConexao` → `lerSchemaAtributos(token, categoria_ml_id)` (cache Redis). Tudo em try/catch → `[]` → regra neutra. Nunca erro ao operador por isso.

## 4. Tarefas TDD

Testes em `supabase/functions/_shared/cor/__tests__/sem-atributo.test.ts` (helper `attr` L6-9).

- **T0 — Gate de dados (antes de codar):** censo da seção 5. Avil/Zaven/Daludi Shop com linhas → parar e levar ao Diego.
- **T1 — `regraCorCategoria`** (`it.each`): `[]` neutra; `[BRAND, COLOR]` e `[MAIN_COLOR]` neutra; `[BRAND, HAIR_TONE]` → `{descarta:['vision'], vetaTitulo:false}`; `[BRAND, TOTAL_CONTENT_VOLUME]` → `{descarta:['vision','descricao'], vetaTitulo:true}`; `'manual'` nunca em `descarta`.
- **T2 — `removerCorDoTitulo`:** Rosa Mosqueta (`variacao:'Rosa'` → `''`, `modelo` intacto); Café Marrom (`variacao:'Café Marrom'` → `''`); `'Marrom'` com cor `'Café Marrom'` → `''`; `variacao:'Rosa Mosqueta'` com cor `'Rosa'` fica; `'300ml'` fica; cores `[]` → mesmo objeto (`toBe`).
- **T3 — Ponta a ponta** (`_shared/ai/__tests__/titulo-categoria-sem-cor.test.ts`, helpers de `titulo-identidade.test.ts:6-9`): shampoo descricao sem " Rosa" final; controle Avil (sem trava, termina em "Rosa"); condicionador manual sem "Marrom" e "Café" uma vez; Coloração "Preto Azulado" mantida; aviamento "ALFINETE N.0 PRATA" mantém "Prata"; multivariação 2 cores manuais igual a hoje; grade `cores:['Preto']` regra neutra mantém "Preto"; grade `cores:[]` com `variacao:'Preto'` sai sem "Preto" e sem erro.
- **T4/T5 — Fiação** em `process-familia` e `regenerar-copy-familia`: `pnpm preflight` + leitura do diff; ramo `!regra.vetaTitulo` textualmente o código atual.
- **T5b — Censo com o código final** salvo ao lado deste plano.
- **T5c — Revisão manual do Diego** da lista inteira, aprovação por escrito. Sem aprovação, sem merge nem deploy.
- **T6 — Fumaça real:** regenerar as 3 famílias Hairfly do relato; regenerar uma mono-cor da Avil e uma grade da Zaven com cor única e conferir que a cor continua.

## 5. Não-regressão (todas as orgs)

**Estrutural:** `git diff --stat main -- supabase/functions/_shared/ai/` vazio; linhas novas só atrás de `regra.vetaTitulo`/`regra.descarta`; suíte de título existente (inclui `titulo-grade.test.ts`) passa sem alteração.

**Censo (só SELECT, sem IA):** toda variação com cor real de todas as orgs (org, família, categoria, título, cor, origem, n variações) → para cada categoria, JSON cru de `https://api.mercadolibre.com/categories/{id}/attributes` (oráculo independente, **não** usar `regraCorCategoria`) → prever campo e título. Saída por org, com totais.

**Bloqueio:** qualquer linha em categoria com `COLOR`/`MAIN_COLOR`/`HAIR_TONE`, ou mudança de campo em origem `manual`, bloqueia. Destacar grade, kit e pares de irmãs que ficariam com título igual (duplicado no ML).

**Limite:** produção lê schema do Redis (TTL 30d); o censo lê ao vivo.

## 6. Docs e deploy

- `docs/decisions/0044-cor-no-titulo-mono-cor.md`: "Emenda (2026-12-02)" — revoga "cor `descricao` e manual não mudam" da emenda de 27/10; registra a tabela, `HAIR_TONE`, regeneração, sem backfill.
- `docs/reference/edge-functions.md` (process-familia ~L455, regenerar-copy-familia ~L843); `docs/TASKS.md` com censo e versões do deploy; skill `docs-update-checklist`.
- Deploy: `process-familia`, `regenerar-copy-familia`, `criar-kit-variacao` (recompila). Conferir versão ativa. Sem migration, sem front.

## 7. Riscos e rollback

- **Duplicado no ML:** irmãs que só diferem na cor, em categoria sem cor, ficam com título igual. Censo mede.
- **Regeneração grava 'Outra'/null em família publicada:** efeito no próximo `update-familia-ml` só lido no filtro de descrição (`update-familia-ml/processar.ts:635`). Saída se o revisor achar problema: não persistir quando há `ml_item_id`.
- **Categoria trocada à mão:** trava só no próximo reprocesso/regeneração.
- **Regenerar kit:** `regenerar-copy-familia` não recusa kit (já era assim).
- **Rollback:** `git revert` + redeploy das 3. Cores gravadas como 'Outra'/null não voltam sozinhas (produto simples reextrai no reprocesso; demais, correção manual).

## 8. Revisor independente (Codex) deve atacar

1. Ramo `!regra.vetaTitulo` byte-idêntico nos dois arquivos; gates L215/L600 agora leem schema para mais famílias.
2. `categoriaChecada` × veto no reprocesso (categoria checada no passo 3, cor manual no passo 6).
3. `removerCorDoTitulo` zerando `variacao` legítima (cor "Rosa 12", camada 0, `process-familia:163`, com `variacao:'12'`).
4. `cores: []` com `variacao` não vazia liga `semCorMasComVariacao` (`titulo-pos.ts:98`) → slot incortável → `TituloInviavelError` novo?
5. Escrita em `variacoes` na regeneração (RLS do cliente do usuário) e ordem vs update de `familias`.
6. Nenhum arquivo de `_shared/ai/` no diff; `titulo-grade.test.ts` passa sem alteração.
7. Script do censo usa JSON cru da API, não a própria regra (senão o critério é circular).
8. A tela permite regenerar copy de kit com variação em categoria sem cor?
