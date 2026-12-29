# Promoções: aba "Por produto" (design curto)

**Data:** 2026-12-29 · **Status:** aprovado pelo Diego em 29/12, com os 5 ajustes da revisão do Codex Sol 6.2 high · **ADRs:** 0170, 0174, 0194

## Intenção

Pelo menu Promoções, responder "em quais promoções este produto está e em quais pode entrar?". Hoje a informação
está espalhada: "Em promoção" só tem participações, "Sugestões" só tem convites de quem vende pouco, e a página do
SKU mostra as campanhas sem lucro nem ação.

## Caminhos considerados

1. **Aba "Por produto" (escolhido pelo Diego em 29/12):** um lugar só, organizado por anúncio.
2. Convites na busca de "Em promoção": a tela é agrupada por campanha; o produto sairia espalhado em vários blocos.
3. Botão em Publicados: não resolve pelo menu Promoções. Pode vir depois, com link para a aba já filtrada.

## O que a aba faz

A aba consulta e leva ao detalhe da campanha; **não envia nada ao Mercado Livre**.

- Fica entre "Em promoção" e "Sugestões": `/promocoes?aba=produto&q=<busca>`. A busca fica na URL.
- Busca por nome, MLB (inclusive o normal do par de catálogo), SKU ou código do produto, a partir de 2 caracteres. Os
  dados só carregam com busca válida.
- Um bloco por **produto PAI** (cores de User Products juntas); anúncio sem vínculo fica sozinho. Dois grupos:
  **Participando** e **Convidado**. 20 produtos por página.
- Cada linha é campanha + `ml_item_id` real: campanha (link), tipo, prazo de adesão ou fim, cor/SKU, MLB ("via
  catálogo" quando for o caso), preço, desconto, lucro estimado por venda, semáforo e data da última leitura.
- Só campanhas ativas e futuras, sem cupom. Convite abaixo de R$ 19 fica oculto.
- Relâmpago com convite para outro horário aparece nos dois grupos; no convite, sem preço, lucro nem semáforo, porque a
  projeção gravada é da oferta atual. Oculto se o teto da faixa do convite for menor que R$ 19.
- **Aderir** e **Sair** são links para o detalhe da campanha na visão certa, filtrado pelo MLB. Só para quem pode
  executar operação. Tipo não operável: link "Gerenciar no Mercado Livre".
- Avisos: erro nunca vira lista vazia; campanha com leitura falha ou pendente avisa que pode faltar resultado; sem o
  mapa de produtos, agrupa por anúncio e avisa.

## Fora do escopo

- Envio direto da aba: as proteções do detalhe (cancela se os dados mudarem) valem só lá.
- Seleção em massa, simulação e alterar preço: continuam no detalhe da campanha, a um clique pelo nome dela.
- Campanhas encerradas (seguem na página do SKU) e consulta ao vivo ao Mercado Livre.
- Botão em Publicados.

## Como é feito

Só frontend, sem migration, edge function ou chamada nova ao Mercado Livre. Uma função pura indexa e agrupa, um hook lê
participações e convites, e um componente mostra. Emenda ao ADR-0170 antes do código.

## Verificação

Testes da função pura e da tela, `pnpm preflight`, print real em desktop e celular. Tarefa **moderada**: a aba não aciona
operação no marketplace. Revisão do Grok antes do merge.
