# ADR-0004: Atribuição de cor — descrição primeiro, IA Vision como fallback

**Status:** Aceito
**Data:** 2026-05-26
**Decisores:** Diego

## Contexto

A planilha do sistema interno não contém uma coluna explícita com a **cor textual** dos filhos (variações). O que existe é o **código de cor do fornecedor** no campo `NOME` (ex: "LINHA P/COST.XIK 120 2000J 455"), que é um número opaco do ponto de vista do comprador.

O Mercado Livre **exige o atributo COLOR como obrigatório** na categoria de Linhas de Costura (e na maioria das categorias de aviamentos/têxtil). Sem isso, a publicação é rejeitada.

A cor real existe na **foto do produto** (cada filho tem uma única foto, nomeada `00CODIGO.jpeg`). Modelos de vision modernos (GPT-4o Vision, Gemini Vision) são excelentes em identificar cor de imagem.

## Decisão

A atribuição de cor segue uma estratégia em camadas:

1. **Camada 1 — parser de texto:** o sistema primeiro tenta extrair a cor da `descricao_detalhado` ou do `NOME` do filho. Usa regex/dicionário para nomes de cor comuns em português (preto, branco, vermelho, azul royal, verde bandeira, neon, cru, etc.).

2. **Camada 2 — IA Vision (fallback):** se a camada 1 não achar cor, o sistema chama GPT-4o Vision com a foto do produto e um prompt curto pedindo o nome de cor em português. Custo ~$0.005 por imagem.

3. **Camada 3 — operador valida:** a cor inferida (de qualquer camada) chega pré-preenchida na tela de revisão; o operador valida com 1 clique ou edita.

O sistema **só chama a IA Vision quando a cor não está explícita na descrição** — economiza chamadas, mas mantém qualidade.

A origem da cor é gravada no campo `variacoes.cor_origem` (enum: `descricao`, `vision`, `manual`) para auditoria e métrica de qualidade do parser de texto.

## Alternativas consideradas

- **Opção A: Tabela de-para manual por fornecedor (código → cor)**
  - Pros: determinístico; nomes consistentes com a marca do fornecedor
  - Cons: trabalho inicial pesado para cada novo fornecedor (alguns têm centenas de cores); precisa manter atualizada; quebra quando o fornecedor adiciona nova cor
  - Rejeitada como caminho principal (mantida como possibilidade futura caso a auditoria mostre que Vision erra muito em fornecedores específicos)

- **Opção B: Operador digita toda a cor manualmente na tela de revisão**
  - Pros: simples de implementar; controle total do operador
  - Cons: trabalho repetitivo, ~50 cliques por lote; subverte o objetivo do projeto (automação)
  - Rejeitada como fluxo principal

- **Opção C: IA Vision para TUDO (sem parser de texto)**
  - Pros: simplicidade do código
  - Cons: chama Vision mesmo quando o nome já está no texto ("VERMELHO" na descrição); desperdício de $$ e latência
  - Rejeitada porque a camada 1 (parser) é trivial de implementar e economiza muito

- **Opção D: Descrição → Vision → operador valida (escolhida)**
  - Pros: usa IA só onde realmente precisa; operador valida sempre; auditável via `cor_origem`
  - Cons: dependência de modelo Vision; ~$0.005/imagem analisada
  - Aceita

## Consequências

**Boas:**
- Custo mínimo de IA: para a maioria dos lotes onde a descrição já tem o nome da cor, Vision não é chamado
- Operador valida em 1 clique 90% do tempo (quando IA acerta) — UX rápida
- Auditável: dá pra responder "essa cor veio de onde?" via SQL no campo `cor_origem`
- Permite evoluir: se um fornecedor específico der muitos erros, podemos plugar a Opção A (tabela de-para) só pra ele sem refactor

**Tradeoffs aceitos:**
- Dependência de modelo Vision com qualidade variável em tons próximos (vermelho cardinal vs vermelho fogo)
- Custo de Vision escala com volume de produtos sem cor textual
- Parser de texto precisa de manutenção conforme fornecedores usem termos novos

**Como reverter:**
- Pode-se desligar a Vision e cair em modo "manual" (operador preenche tudo) sem mudar o schema
- Pode-se trocar de GPT-4o Vision para Gemini Vision sem mudar o resto do sistema (camada de IA isolada por contrato)

## Adendo (2026-06-05) — Código da cor no NOME

Quando o NOME traz `{número} {cor}` (ex.: `1354 VERMELHO TOMATE`), uma camada anterior ao
dicionário (`extrairCorECodigo`) extrai o **código** e o **nome literal** da cor — abreviações
comuns expandidas (AZ→Azul, VD→Verde, AMA→Amarelo, CL→Claro, ESC→Escuro, BCA→Branco, PTO→Preto)
e title-case — embutindo em `variacoes.cor` como `"{Cor} {código}"` (ex.: `Vermelho Tomate 1354`).
Sem esse padrão, mantém-se o dicionário canônico. Vale no CREATE; falsos positivos
(ex.: `10 BCA` → `Branco 10`) são corrigidos pelo operador na Revisão.

## Adendo (2026-06-12) — Camada 1 não lê a descrição detalhada

A decisão original (item 1) listava a `descricao_detalhado` como fonte do dicionário de
cores. Na prática a `DESCRICAO_DETALHADO` evoluiu para **prosa de marketing longa**, cheia
de cores **incidentais** que não nomeiam a cor do produto — ex.: a linha de bobina branca
"LINHA 100% POLIESTER 150 15000MT" (`MLB6953626078`) tinha na descrição *"...a linha de cima
(que faz o desenho **colorido**)..."*, e `colorido` (sinônimo de `Multicolor`) foi atribuído
como cor da variação. Além disso, a `descricao_pai` é **por família** (igual para todas as
variações), então **nunca** consegue distinguir cor por variação — só pode gerar falso
positivo ou pintar todas as cores iguais.

**Decisão:** a Camada 1 (dicionário) passa a usar **apenas campos curtos e estruturados** —
o nome da variação (`v.nome`) e o nome do pai (`nome_pai`), via helper puro
`extrairCorDeVariacao`. A descrição é **excluída de propósito**. Quando não há cor textual
nesses campos, a resolução cai no **Vision** (Camada 2), que lê a foto real — exatamente o
fallback projetado. Sinônimos do dicionário (inclusive `colorido`) são preservados; o que
muda é a **fonte**, não o léxico. Só afeta CREATE/reprocessamento daqui pra frente; o único
anúncio já publicado afetado (`MLB6953626078`) foi corrigido ao vivo (COLOR
`Multicolor`→`Branco` + seção "CORES DISPONÍVEIS").

## Adendo (2026-08-01) — Cadastro manual (ADR-0094): cor `manual`, sem camadas de IA

No cadastro manual (ADR-0094), a tabela de variações tem uma coluna "Cor / nome" única —
não existe campo de cor separado. `montarLinhasProduto` (`_shared/produto/validar.ts`)
grava esse valor em `variacoes.nome` (como sempre) **e também** em `variacoes.cor`, com
`cor_origem = 'manual'`, sempre que o campo vem preenchido. Vazio mantém `cor` nula, como
antes.

Motivo: nesse fluxo as três camadas descritas acima não davam conta. O padrão "{número}
{cor}" não casa com uma cor pura (ex.: "Invisível"); o dicionário de sinônimos não cobre
"invisível"/"incolor"/"transparente"; e **não dá para contar com a Vision** — a foto só é
anexada na etapa 2 do cadastro, DEPOIS do enfileiramento para `process-familia`. Na prática
o enfileiramento acontece primeiro, então `if (!v.imagem_path) return v` costuma ser
verdadeiro no momento da resolução, mas é uma corrida: a entrega do QStash tem latência, e
um operador rápido pode gravar `imagem_path` antes de o worker rodar. Não dá pra depender
disso — sem a cor explícita, o produto chegava à Revisão com cor nula na maioria das vezes,
e o operador tinha que digitar de novo.

O pipeline respeita a cor gravada sem qualquer mudança: `process-familia/index.ts` já faz
`if (v.cor) return v;` antes de tentar as camadas de inferência — cor pré-gravada
simplesmente pula a resolução automática, igual a qualquer outra origem.

## Adendo (2026-11-07) — Cor composta fora do dicionário

Lote de 07/11, `Coloração Creme Colore 7.7 - Marrom Dourado 125g`: `variacoes.cor` saiu
`Dourado`, e o título repetiu. O dicionário testa o sinônimo mais longo primeiro e "dourado"
(7 letras) ganha de "marrom" (6). O mesmo corte atingia `Castanho Escuro` → `Marrom`,
`Vermelho Intenso` → `Vermelho` e `Azul Turquesa` → `Turquesa`.

**Decisão:** antes de cair no sinônimo isolado, a Camada 1 procura matiz seguido de 1-2 tons
(`COR_COMPOSTA` em `_shared/cor/extrair.ts`) e devolve a expressão literal do nome. Composta
já cadastrada no dicionário continua canônica. `extrairCorDeVariacao` lê o nome da variação
antes do nome do pai, para a composta do pai não trocar a cor da variação.

Retroteste em 2.547 pares de origem `descricao`: compostas corrigidas, 4 linhas deixam de herdar a cor do pai (`PINK 167` com pai `BRANCA` era `Branco`), nenhum falso positivo.
Vale para CREATE e reprocessamento de variação sem cor; `if (v.cor) return v` preserva o que
já foi gravado, então nada publicado muda. A cor literal pode não ter `value_id` no ML
(`Dourado` tem, `Marrom Dourado` talvez não): o nome certo vale mais que o filtro de cor.

No mesmo dia, `Louro`, `Loiro` e `Chocolate` entraram no dicionário: sem a palavra, o nome caía no Vision e voltava `Outra`. `Louro` e `Loiro` ficam separados para manter a grafia do nome. Retroteste: 27 linhas com essas palavras, só as 3 colorações mudam. Essas palavras não contam como cor quando indicam finalidade (`para cabelo loiro`, `forma para chocolate`, `sabor chocolate`): o nome cai na cor real ou no Vision.

## Adendo (2026-12-11) — Código após `REF`

Lote de rendas Búfalo: `RENDA REF.0384-0234 OURO C/20MT` não casava com `{número} {cor}` (o código
vem colado ao `REF` e é alfanumérico), caía no dicionário (`ouro` → `Amarelo Ouro`) e todas as
variações da família ficavam com a mesma cor.

**Decisão:** antes da regra `{número} {cor}`, `extrairCorECodigo` procura `REF` + código + cor e
devolve `{Cor} {código}` (`Ouro 0384-0234`, `Prata JC-009S`, `Ouro JC 008`). O código é um token
com dígito, com no máximo um prefixo de até 3 letras (`JC 008`, `TC 002`); medida colada ou
separada (`5CM`, `5 CM`, `8ML`, `5X5CM`) é pulada; a primeira palavra depois do código tem de
ser cor conhecida (dicionário, matiz básico ou abreviação), senão vale a regra antiga. `BCO`
passa a expandir para `Branco`. Como as outras camadas, vale para CREATE e variação sem cor;
o lote que motivou a regra foi corrigido por UPDATE pontual (só origem `descricao`, não editada
pelo operador).

## Adendo (2026-12-21) — Pacote de cores sortidas

Lote de 21/12: `KIT LANT 6MM 3G COR SORTIDO C/12UND` saiu `Pink` e `KIT GLITTER 3G C/12UND` (a
descrição diz "12 unidades em cores sortidas") saiu `Dourado`, com a cor no título. A foto mostra o
pacote com potes de várias cores e um pote aberto em destaque; o Vision leu o pote aberto.
"Sortido" não era reconhecido no nome nem era resposta possível do Vision.

**Decisão:** nova cor `Sortido` (`_shared/cor/sortido.ts`): pacote com peças de cores diferentes.
`Multicolor` continua sendo uma peça com várias cores.

1. **Nome da variação** com "sortido/a(s)" → `Sortido`. Cor real no mesmo nome vence; "sortido" só no
   nome do pai não vale; "tamanhos/modelos/estampas sortidos" não é cor.
2. **Vision** só recebe a opção `Sortido` quando a descrição diz "cor(es) … sortida(s)". A descrição
   não define a cor (o adendo de 2026-06-12 continua valendo): ela libera a opção, e a foto de cada
   variação confirma.
3. **Título e descrição:** cor única `Sortido` entra no título como qualquer cor única (ADR-0044: é
   verdadeira e diferencia o anúncio). Família só com `Sortido` não recebe "Cor escolhida no anúncio";
   a copy diz "cores sortidas".

`Sortido` fica fora de `DICIONARIO_CORES`, que também alimenta o Modelo (ADR-0216) e o texto de kit.

**Alternativa medida e rejeitada:** oferecer `Sortido` ao Vision em toda foto. Em 40 fotos publicadas,
4 de uma cor só viraram `Sortido` (2 pompons pink, chaton prata, chaton dourado). Com a condição, 4
fotos em 3 rodadas deram 12 acertos, inclusive o kit Ouro da mesma família.

**Limites:** vale para CREATE e variação sem cor. A cor do Vision fica 90 dias em cache por SKU; SKU já
lido errado só muda com a edição da cor na Revisão, que limpa o cache.

## Adendo (2026-12-28) — Estampa escrita no nome

Lote de 28/12: quatro tecidos `… Est. Sombrinha-1`, `… Est. Carnaval-2` saíram com `Azul Claro` e
`Outra`. Nenhuma camada de texto conhecia estampa, e o Vision respondia a cor predominante da foto. O
ADR-0115 já lia o eixo do nome, mas só para a descrição.

**Decisão:** antes das camadas de cor, `extrairEstampa` (`_shared/ai/eixo-variacao.ts`) lê o sufixo
`Est. X` / `Estampa X` depois do nome do pai e grava `X` em `variacoes.cor`, com origem `descricao`.
Começando por número, vira `Estampa 5`. A abreviação `Est` só vale quando o nome do pai ou a
descrição falam de estampa. Se o nome do filho não repete o do pai, vale o `Est.X` do fim, com uma
palavra. "Estampa sortida" e `EST 12UND` não nomeiam uma estampa e seguem para as camadas seguintes. A seção
`ESTAMPAS DISPONÍVEIS` passa a usar o mesmo texto do campo. Vale para CREATE e variação sem cor.
