# Promoções: aba "Por produto" (design curto)

**Data:** 2026-12-29 · **Status:** aguardando aprovação do Diego · **ADRs:** 0170, 0174, 0194

## Intenção

Pelo menu Promoções, responder "em quais promoções este produto está e em quais pode entrar?". Hoje a informação
está espalhada: "Em promoção" só tem participações, "Sugestões" só tem convites de quem vende pouco, e a página do
SKU mostra as campanhas sem lucro nem ação.

## Caminhos considerados

1. **Aba "Por produto" (escolhido pelo Diego em 29/12):** um lugar só, organizado por anúncio.
2. Convites na busca de "Em promoção": a tela é agrupada por campanha; o produto sairia espalhado em vários blocos.
3. Botão em Publicados: não resolve pelo menu Promoções. Pode vir depois, com link para a aba já filtrada.

## O que a aba faz

- Fica entre "Em promoção" e "Sugestões": `/promocoes?aba=produto&q=<busca>`. A busca na URL permite recarregar e
  compartilhar o link.
- Busca por nome, MLB (inclusive o normal do par de catálogo) ou SKU, com a regra atual (`casaBusca`). Sem busca, a
  aba pede para digitar; não lista a loja inteira.
- Um bloco por anúncio (MLB exibido), com foto, título, MLB e preço atual. Dois grupos: **Participando** e
  **Pode aderir**.
- Cada linha: campanha (link para o detalhe), tipo, vigência, preço, desconto, lucro por venda e semáforo.
- Entram só campanhas ativas e futuras, sem cupom. Convite abaixo de R$ 19 fica oculto (`convidadoAbaixoDoPiso`).
- Relâmpago que participa num horário e tem convite para outro aparece nos dois grupos.
- **Aderir** e **Sair** abrem o `PreviewOperacao` atual, um anúncio e uma campanha por vez, só para quem pode
  executar operação (`usePodeExecutarOperacao`). Nada é enviado sem a confirmação humana.
- Tipo que o PubliAI não opera: sem botão, com o link "Gerenciar no Mercado Livre".
- Estados: carregando, erro (nunca vira lista vazia), busca sem anúncio e fim da sincronização, que recarrega os dados.
  O texto de busca vazia diz que só aparecem anúncios com campanha ativa ou futura na última sincronização.

## Fora do escopo

- Seleção em massa, simulação e alterar preço: continuam no detalhe da campanha, a um clique pelo nome dela.
- Campanhas encerradas (seguem na página do SKU) e consulta ao vivo ao Mercado Livre.
- Botão em Publicados.

## Como é feito

- Só frontend. Sem migration, edge function ou chamada nova ao Mercado Livre.
- Dados: `usePromocoes`, `useParticipacoes` e `fetchConvites`, já existentes.
- Novo: uma função pura que junta tudo por anúncio, um hook para os convites e o componente da aba.
- Emenda ao ADR-0170 antes do código.

## Verificação

- Testes da função pura: campanha encerrada e cupom fora, piso de R$ 19, par de catálogo, Relâmpago nos dois grupos.
- Testes da tela: busca pela URL, erro, usuário sem permissão, tipo não operável, item e ação certos no preview.
- Print real em desktop e celular. A validação para na tela de confirmação: nenhuma adesão real no teste.
- Tarefa **crítica** (aciona operação em marketplace): `pnpm preflight` e revisão independente antes do merge.
