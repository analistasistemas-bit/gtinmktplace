# ADR-0215 — Correção do operador na geração de imagem por IA

**Status:** Proposto (2026-12-05). Decisões tomadas pelo Diego em sessão de grilling em 05/12; falta plano e implementação.
**Decisores:** Diego
**Refina:** [ADR-0200](0200-kit-com-variacao.md) (foto da combinação), [ADR-0201](0201-galeria-da-cor-por-ia.md) / [ADR-0203](0203-galeria-imagem-inteira-do-gerador.md) (galeria da cor), [ADR-0205](0205-kit-vinculado-capa-ia-n-unidades.md) (capa com N unidades), [ADR-0206](0206-kit-virtual-capa-ia-texto-recebe.md) (capa do kit virtual).
**Classificação:** CRÍTICA (guardar a correção pede migration em tabelas ligadas à cobrança de imagem). Revisão independente obrigatória antes do merge.

## Contexto

O sistema gera imagem por IA em quatro fluxos: galeria da cor (`galeria-gerar` → `galeria-worker`), foto da
combinação do kit com variação (`gerar-foto-kit`), capa do kit virtual (`gerar-capa-kit-virtual`) e capa do kit com
N unidades (`gerar-capa-kit-unidades`). Quando o operador não aprova a imagem, hoje só pode gerar outra igual, sem
dizer o que estava errado. Nos três fluxos de kit, os motivos da verificação automática já voltam ao gerador como
dado (`motivos` / `motivosAnteriores` → `DATA.corrigir`); a galeria não tem nada parecido.

## Decisão

1. **Correção do operador** (termo em `CONTEXT.md`): texto livre, até 300 caracteres, que o operador escreve ao
   pedir de novo uma imagem que não aprovou, dizendo o que corrigir. Vale nos quatro fluxos.
2. **Só ajusta, nunca derruba regra.** Entra como dado ao lado dos motivos automáticos (nos kits, em
   `DATA.corrigir`), dentro do bloco DATA. As regras fixas (produto fiel à referência, sem texto ou logo inventado,
   fundo, plano da galeria) continuam vencendo.
3. **Vida curta e visível.** Vale para a próxima geração, incluindo as tentativas automáticas do mesmo pedido
   (até 3 nos kits). Na rodada seguinte o campo abre com o último texto, que o operador mantém, edita ou apaga.
   Nada se acumula sem ele ver.
4. **Só no "gerar de novo" de uma imagem.** Ações em lote ("Gerar todas", "Gerar de novo todas (N)") ficam sem o
   campo.
5. **Verificação automática não muda.** Ela continua conferindo só as regras fixas; quem julga se a correção foi
   atendida é o operador, olhando a imagem.
6. **Guardada com a imagem.** Cada imagem registra a correção que a gerou, e o cartão mostra "Gerada com a
   correção: …".
7. **Cobrança não muda.** Gerar de novo com correção cobra igual a gerar de novo sem ela: galeria cobra cada imagem
   exibida; nos kits, a reprovada pela verificação automática segue sem cobrança.

## Ordem de entrega

- **Fatia 1, kits** (`gerar-foto-kit`, `gerar-capa-kit-virtual`, `gerar-capa-kit-unidades` + telas): reaproveita o
  caminho dos motivos.
- **Fatia 2, galeria da cor:** o pedido precisa levar a correção por `galeria-gerar`, pela linha da imagem e pelo
  worker até o prompt (`_shared/galeria/prompt.ts`).

## Alternativas recusadas

- **Correção vencendo as regras fixas:** abriria espaço para texto ou produto inventado no anúncio ("nunca
  inventar dados de produto") e para imagens pagas que a verificação reprovaria.
- **Correções acumulando sozinhas:** o pedido cresceria sem o operador ver, e uma correção antiga poderia atrapalhar
  a nova.
- **Verificador conferindo a correção:** mais gerações cobradas por reprovação, e a leitura de texto livre pelo
  verificador pode errar.
- **Campo no lote:** a correção é específica de uma imagem; o mesmo texto chegaria a imagens que não precisam dele.

## Consequências

- O operador ganha um jeito de dirigir a nova tentativa sem editar o plano da galeria nem o pedido ao gerador.
- Migration para guardar a correção nas linhas de imagem dos quatro fluxos (ADR-0043: só `supabase migration new` +
  `db push`).
- Texto do operador é dado, nunca instrução: limpo, cortado em 300 caracteres e dentro do bloco DATA, como os motivos.
