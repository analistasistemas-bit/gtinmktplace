# Código do produto por organização: automático ou do ERP

**Data:** 2026-12-28 · **Status:** aguardando aprovação do Diego
**Relacionado:** ADR-0096 (código automático), ADR-0129 (adicionar variação), ADR-0191 (produto único), ADR-0212 (molde da configuração)

## Por quê

O ADR-0096 tirou o SKU do cadastro manual porque quem usa o módulo de estoque "não tem ERP". Isso
deixou de ser verdade: há organizações com ERP usando o cadastro manual, e o produto delas recebe um
código que o ERP não conhece. O código automático deve valer só para quem não tem código próprio.

## Objetivos

- Organização em modo ERP informa o código no cadastro manual e no cadastro pela nota de compra.
- As demais organizações não percebem mudança nenhuma.

**Fora de escopo:** renomear produtos já cadastrados; planilha (já usa o código do ERP); "Adicionar
variação" (já aceita código digitado); integração com ERP.

**Seria um fracasso:** estoque inicial ou foto na variação errada; código automático gerado em
silêncio numa organização em modo ERP; EAN gravado como SKU.

## Caminhos avaliados

1. **Configuração por organização — escolhido pelo Diego.** O modo é explícito e esquecer o código dá erro. Custa uma migration.
2. **Campo opcional para todas.** Sem migration, mas esquecer o campo gera código automático sem aviso.

## Configuração

- Coluna `configuracoes.codigo_produto_origem`: `automatico` (padrão) ou `erp`, com check.
- Escrita só pelo admin da plataforma: grant por coluna e trigger de proteção, no molde de `piso_planilha`.
- Tela: Organizações → organização → Configurações, card "Código do produto" abaixo de "Tipo de
  produto", com o `Select` padrão. Gravação auditada por ação nova na edge `usuarios`.
- Ao ligar o modo ERP, a mesma transação sobe `organizations.produto_seq` para no mínimo `99000000`.
  Kits continuam com código automático; sem esse salto, um kit poderia ocupar um número que o ERP
  ainda vai usar. Isto generaliza a D-4.2 do ADR-0096. Voltar para `automatico` não reduz a sequência.

## Cadastro em modo ERP

| Situação | Regra |
|---|---|
| SKU de cada variação | Obrigatório |
| Código do pai, uma variação | Opcional; vazio = igual ao SKU |
| Código do pai, duas ou mais | Obrigatório e diferente de todos os SKUs |
| Formato | 1 a 8 dígitos, completado com zeros à esquerda (`normalizarCodigo8`) |
| `99000000` em diante | Recusado: faixa dos códigos automáticos |
| Repetido no formulário ou na organização | Recusado, mostrando qual código repetiu |

O texto "Códigos gerados automaticamente ao salvar" só aparece no modo automático.

## Servidor (`cadastrar-produto`)

- Lê o modo no banco, nunca confia na tela. Falha de leitura = 500, sem assumir `automatico`.
- Modo ERP sem código, ou modo automático com código: 400 pedindo para recarregar a página.
- Modo ERP não chama `proximo_codigo_produto`.
- Cadastro em grade (tipo de produto roupa/calçado) segue automático nos dois modos.

**Ligação entre variação e código.** Hoje estoque inicial, conferência de reenvio e fotos casam pela
posição, supondo que a ordem dos códigos é a ordem do formulário. Código digitado quebra isso. Com
código no payload, a edge passa a localizar cada variação pelo código e devolve `variacoes` na ordem
do formulário, o que mantém correto o casamento das fotos no front. Sem código, nada muda.

**Reenvio (`chave_cadastro`).** Códigos diferentes dos gravados caem no 409 que já existe ("diverge do
que está salvo"), antes de qualquer efeito.

## Testes

- Códigos digitados fora de ordem: estoque, foto e reenvio na variação certa.
- Cada linha da tabela de regras; produto único com pai igual ao SKU.
- Modo automático idêntico ao atual; falha ao ler o modo não grava nada.
- Banco: admin da organização não altera a coluna; ligar o modo sobe a sequência e nunca a reduz.
- Tela real: cadastro nos dois modos, em organização de teste.

## Entrega

1. Emenda no ADR-0096 antes do código.
2. Migration, depois edges `usuarios` e `cadastrar-produto`, depois front.
3. Ligar o modo ERP nas organizações indicadas pelo Diego pela tela da Central, depois do deploy.
   Não vai em migration: o repositório é público.

Classificação crítica (migration): exige revisor independente antes do merge.

## Limite conhecido

Dois cadastros simultâneos com o mesmo código digitado podem passar juntos, porque o banco não tem
unicidade por organização. "Adicionar variação" já convive com esse limite; não será tratado aqui.

## Decisões minhas, para o Diego conferir

- Pai opcional com uma variação.
- Faixa `99…` recusada na digitação e reservada em toda organização com ERP.
- Grade continua automática.
