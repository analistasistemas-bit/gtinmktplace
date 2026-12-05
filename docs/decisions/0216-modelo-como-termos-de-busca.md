# ADR-0216 — Modelo (MODEL) do anúncio como termos de busca

**Status:** Aceito (2026-12-05), implementado na branch `worktree-modelo-termos-busca`. Design decidido pelo Diego em sessão de grilling (6 decisões abaixo); revisado pelo Codex gpt-6.2-sol high em 05/12 (seção "Revisão Codex"); implementação pendente.
**Decisores:** Diego
**Relacionadas:** [ADR-0099](0099-titulo-padrao-mercado-livre.md) (título), [ADR-0186](0186-marca-propria-por-organizacao.md) e [ADR-0188](0188-marca-por-produto.md) (marca — sem mudança), [ADR-0088](0088-publicacao-user-products-multi-item.md) (desagrupamento de família User Products no UPDATE), [ADR-0026](0026-generalizacao-categorizacao-atributos-por-ia.md) (IA para atributos).
**Classificação:** CRÍTICA (muda o que é enviado ao ML na publicação, caminho crítico do PubliAI). Revisão independente antes do merge.

## Contexto

O atributo `MODEL` ("Modelo", obrigatório em muitas categorias) recebe hoje o nome cru da planilha
(`montarAtributosBase` e `montarAtributosML` em `_shared/categoria/atributos.ts`), ex.:
`ART P/FES FITA ARM ENF DE NATAL 6,3CM`. É texto de ERP, abreviado, sem nenhuma palavra que o comprador busca.

O treinamento do Mercado Livre orienta usar o Modelo como campo semântico de busca: palavras-chave que levam o
anúncio às primeiras páginas. A marca (`BRAND`) já segue o recomendado (marca do produto → fornecedor → marca da
organização) e não muda aqui.

## Decisão

1. **Conteúdo:** o Modelo traz termos de busca que **não** estão no título — sinônimos, uso, ocasião
   (ex.: título "Fita Natalina Aramada Búfalo 6,3cm X 9,14m Luxo" → Modelo "Laço Árvore Guirlanda Enfeite").
2. **Fonte:** buscas mais feitas da categoria no ML (`GET /trends/MLB/{categoria}`) + IA, que escolhe só os
   termos verdadeiros para o produto (nome + descrição). Nada de termo inventado sem base quando há dado real.
3. **Escopo:** todo CREATE novo. Em anúncio publicado, primeiro um teste em 1 anúncio escolhido pelo Diego
   (risco de desagrupar família User Products, ADR-0088); só depois de comprovado, um botão "Atualizar modelo"
   **por anúncio**. Nunca atualização em massa automática.
4. **Revisão humana:** campo "Modelo (termos de busca)" editável na Revisão, já preenchido, com as buscas da
   categoria como dica e a origem do valor. Não bloqueia: sem edição, publica o sugerido.
5. **Regras do texto (validadas por código, não só pelo prompt):** 3 a 5 termos; até 60 caracteres; nenhuma
   marca (a própria vai em `BRAND`; marca de terceiro sempre removida); nenhuma palavra do título; sem cor e sem
   medida (são da variação); só termos verdadeiros para o produto.
6. **Falha degrada em cascata, nunca bloqueia e nunca volta ao texto do ERP:**
   buscas do ML + IA → IA só com o produto (sem buscas) → título do anúncio sem a marca. A regra "nenhuma
   palavra do título" vale só para os dois primeiros degraus; o terceiro é a reserva explícita.
7. **O schema da categoria vence as regras do texto:** só preenche quando o `MODEL` da categoria é texto livre e
   editável (sem lista fechada, sem `read_only`/`fixed`). O tamanho máximo é o `value_max_length` do schema
   quando for menor que 60. Categoria que expõe `MODEL` também recebe os termos nos caminhos curados de
   aviamento (ex.: fita, que hoje não envia `MODEL`).
8. **Um valor por família, gravado e reutilizado:** o Modelo é gerado uma vez por família antes do primeiro
   POST, gravado no produto e reaproveitado em retentativas, irmãos User Products e kits derivados (o kit herda
   o Modelo da base; não troca mais pelo título). Atributo que define a família (`PARENT_PK`) não pode divergir
   entre membros (ADR-0088).
9. **Publicado nunca muda por tabela:** UPDATE de irmão, reposição e sincronização de ficha preservam o `MODEL`
   vivo do ML; se a leitura do ML falhar, não enviam `MODEL`. Só o botão "Atualizar modelo" (decisão 3) troca o
   valor de um anúncio publicado.
10. **Edição do operador revalidada no servidor** com as mesmas regras (5 e 7) na publicação. Ficam registrados
   a origem (degrau da cascata), o valor aprovado e o valor aceito pelo ML.

## Tela da Revisão (aprovada pelo Diego em 05/12)

Mesmo padrão do campo TÍTULO em `familia-expanded.tsx` (rótulo em caixa alta, `Input` que salva ao sair,
`StatusInline`, contador `n/limite`, avisos em texto pequeno). Fica **entre TÍTULO e DESCRIÇÃO**.

```
MODELO · TERMOS DE BUSCA          ↻ Sugerir de novo   ✓ salvo   33/60
[Laço Árvore Guirlanda Enfeite                          ]
Buscas da categoria:  (laço árvore natal ✓) (+ decoração natalina) (fita aramada: já no título)
Sugerido pela IA a partir das buscas da categoria.
```

- **Chips clicáveis:** clique adiciona o termo ou o remove, se já estiver no Modelo. Termo que quebra regra
  (já no título, marca, limite de termos ou de caracteres) fica desabilitado com o motivo no tooltip. Acessível
  por teclado, alvo ≥44px.
- **Origem visível:** degrau 1 em cinza; degrau 2 ("Sem buscas da categoria: sugerido só pela IA. Confira.") e
  degrau 3 ("IA indisponível: usando o título sem a marca.") em amarelo.
- **Erro específico e acionável**, sem salvar até corrigir: "Remova 'Búfalo': marca vai no campo Marca",
  "'Aramada' já está no título", "Máximo 5 termos". `aria-invalid` + `aria-describedby`.
- **Gerando:** campo desabilitado e "Gerando termos…" no lugar do status.
- **Categoria sem `MODEL` texto livre:** o bloco não aparece. **Kit derivado:** só leitura, "Herdado do produto
  base". **Publicado:** só leitura com o valor vivo do ML (botão "Atualizar modelo" após o teste da decisão 3).

## Consequências

- Mais alcance de busca sem mexer no título.
- Custo: 1 chamada `/trends` por categoria (cacheável) + 1 chamada de IA por família no CREATE.
- Kit com variação (`ajustarCorDoKit`) e irmãos UP herdam o Modelo da base; precisam continuar coerentes com a
  regra 5.
- Primeiro passo da implementação: confirmar que `/trends/MLB/{categoria}` responde para as categorias em uso;
  se não responder, o degrau 2 da cascata vira o caminho normal e este ADR é emendado.

## Revisão Codex (2026-12-05)

Codex gpt-6.2-sol (high, só leitura) recomendou devolver o ADR. Resumo e destino:

- **Alto — premissa:** a orientação oficial do ML trata o Modelo como dado do fabricante (ficha técnica,
  confirmação de catálogo); usar termos de busca pode gerar ficha incorreta ou revisão, e o ganho de ranking não
  tem evidência. **Diego manteve a decisão** (termos de busca em todas as organizações, conforme o treinamento
  do ML), ciente do risco. Mitigação: teste controlado da decisão 3 e acompanhamento de moderação.
- **Alto — família UP:** `MODEL` pode ser `PARENT_PK`; kit troca o valor pelo título; UPDATE de irmão e reposição
  podem enviar o valor local. **Aceito:** decisões 8 e 9.
- **Alto — schema:** lista fechada, `value_max_length` e campos fixos; o parser local descarta
  `value_max_length`; o caminho de fita não envia `MODEL`. **Aceito:** decisão 7.
- **Médio — `/trends`:** existe (até 50 termos semanais por categoria, autenticado); Codex sugeria usá-lo só em
  título/descrição. **Mantido** como fonte do Modelo; disponibilidade por categoria segue como primeiro passo.
- **Médio — cascata e revisão:** "título sem marca" contradiz a regra de não repetir o título; edição humana sem
  revalidação. **Aceito:** decisões 6 (emenda) e 10.

## Implementação (2026-12-05)

- `/trends` confirmado (HTTP 200) nas categorias de fitas, máscara capilar e linhas; até ~50 termos por
  semana, com nome de produto de concorrente no meio: o filtro de marca é obrigatório. Cache de 1 dia.
- Censo do schema: `MODEL` é texto livre (255), `PARENT_PK` em todas as categorias lidas; nas de cosmético
  (MLB32130, MLB1265) é `hidden`, então **Hair Fly não recebe** o Modelo de busca nessas categorias (decisão 7).
- Coluna `familias.modelo_busca` (`{origem, buscas, max}`); o valor fica no `MODEL` de `atributos_ml`.
  Família sem a coluna (antes do ADR, kit, categoria sem Modelo livre) segue exatamente como antes, e o campo
  não aparece na Revisão.
- Travas da revisão Codex: UPDATE nunca manda `MODEL` no delta; cor nova numa família pós-ADR usa só o `MODEL`
  vivo do irmão (ficha não lida → 503, retenta); edição só com `pronto`/`erro`, sem item no ML, com UPDATE
  condicional ao status e à categoria; reprocesso e troca de categoria de CREATE parcial mantêm o Modelo;
  troca de categoria recalcula o Modelo; cache do schema `v3` (`maxLength`).
- Rodada 3 Codex: o Modelo só é editado com a família em `pronto` (em `erro` um CREATE parcial pode ter criado
  item sem o vínculo gravado; o reprocesso devolve a `pronto` e mantém o Modelo travado); troca de categoria é
  recusada (409) em família publicando ou com item no ML, e grava só se não entrou em publicação; a publicação
  não revalida o Modelo de CREATE parcial; o UPDATE por planilha herda `modelo_busca`.
- Troca de categoria com schema ilegível: a família fica sem Modelo de busca (`modelo_busca` null) e segue o
  comportamento anterior ao ADR (nome da planilha), como qualquer família antiga.
- Rodada 4 Codex: reprocesso confere item no ML em toda família (inclusive antiga); cor nova de família
  pós-ADR nunca usa o MODEL local (sem irmão ativo ou ficha sem MODEL → vai sem; se o ML exigir, falha visível);
  troca de categoria não apaga `modelo_busca` de kit/UPDATE.
- Limitação aceita (só qualidade, sem risco de família): o split (`publicar-split-ml`) e a publicação com falha
  na consulta de `anuncios_externos` não revalidam o Modelo contra o título editado depois.
- Revisão Fable 5.2: "já tem item no ML" = item criado de fato (`temItemNoML`: partição ou filho com
  `item_externo_id`, ou filho em estado que pode ter item) — a raiz UP nasce sem item antes da saga e fica se o
  1º POST falhar. Re-ingest (linha nova) de família travada mantém o MODEL calculado. O fornecedor só é marca
  proibida quando é o BRAND enviado; ligações do nome da marca não contam. A ação `salvar` genérica recusa MODEL
  de família com Modelo de busca (409). MODEL vazio nunca é gravado.
- Limitação aceita (Fable r2): re-ingest da planilha de um CREATE parcial pós-ADR (em vez de "Reenviar") monta
  linha nova com o MODEL do nome do ERP; as cores restantes podem sair com MODEL diferente das irmãs. O mesmo
  caminho já desagrupava antes do ADR (título novo). Emenda possível: copiar o MODEL da linha anterior.
- Kit com variação mantém o fallback para o título quando tirar a cor esvazia o Modelo (o kit é família nova,
  todos os membros recebem o mesmo valor).
- Limitação conhecida (decisão 10): o valor aceito pelo ML não é gravado; só o ajuste feito na publicação vai
  ao log (`modelo_busca_ajustado_na_publicacao`).

## Alternativas descartadas

- **Resumo do título / título sem marca como regra:** seguro, mas repete o que o título já indexa.
- **Modelo real do fabricante:** a planilha quase nunca traz; vira só reserva implícita da IA quando o nome o contém.
- **Manter nome da planilha:** zero ganho de busca.
- **Híbrido por marca** (termos só em marca própria; revenda com modelo real): proposto após a revisão Codex; Diego preferiu termos em todas as organizações.
- **Modelo sempre factual, termos só em título/descrição** (posição do Codex): mais seguro, abre mão da orientação do treinamento.
- **Atualizar todos os publicados:** risco de desagrupar família vendendo.
- **Aprovação obrigatória / trava na Revisão:** segura lote por falha externa.
