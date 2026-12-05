# ADR-0216 — Modelo (MODEL) do anúncio como termos de busca

**Status:** Proposto (2026-12-05). Design decidido pelo Diego em sessão de grilling (6 decisões abaixo); implementação pendente.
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
   buscas do ML + IA → IA só com o produto (sem buscas) → título do anúncio sem a marca.

## Consequências

- Mais alcance de busca sem mexer no título.
- Custo: 1 chamada `/trends` por categoria (cacheável) + 1 chamada de IA por família no CREATE.
- Kit com variação (`ajustarCorDoKit`) e irmãos UP herdam o Modelo da base; precisam continuar coerentes com a
  regra 5.
- Primeiro passo da implementação: confirmar que `/trends/MLB/{categoria}` responde para as categorias em uso;
  se não responder, o degrau 2 da cascata vira o caminho normal e este ADR é emendado.

## Alternativas descartadas

- **Resumo do título / título sem marca como regra:** seguro, mas repete o que o título já indexa.
- **Modelo real do fabricante:** a planilha quase nunca traz; vira só reserva implícita da IA quando o nome o contém.
- **Manter nome da planilha:** zero ganho de busca.
- **Atualizar todos os publicados:** risco de desagrupar família vendendo.
- **Aprovação obrigatória / trava na Revisão:** segura lote por falha externa.
