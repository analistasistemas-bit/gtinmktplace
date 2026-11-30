# Kit duplicado bloqueado + botão "Encerrar kit" — design curto

**Data:** 2026-11-29 · **Aprovado por:** Diego (opção A)

## Por quê
Diego criou um Kit Virtual com a mesma composição de um já publicado (Tanox, 29/11) e não achou
como excluir: a única saída era o ↻ "Refazer kit", que encerra e reabre a criação.

## Objetivos
1. Linha de Kit Virtual em Publicados ganha botão **"Encerrar kit"** (só encerra no ML, não reabre
   nada). "Refazer kit" continua como está.
2. Recusar a criação de kit duplicado:
   - **Kit Virtual:** mesmo conjunto `{user_product_id × quantidade}` de um kit não encerrado e já
     no ML (`ml_item_id` preenchido), outra `chave_cadastro`.
   - **Kit com variação:** mesmo `codigo_pai_base` + mesmo `pecas_por_kit` de um kit não encerrado.
   - **Kit vinculado:** já recusa (`kit_duplicado`, `listarKitsVivos`) — sem mudança.
3. Kit encerrado nunca conta (encerrar e recriar segue possível; o Refazer depende disso).

## Não-objetivos
Desligar criação de kits por org; trava no banco (unique/trigger); encerrar em lote.

## Abordagens
- **Checagem na edge, antes de qualquer escrita/rede (escolhida):** porta de leitura nova
  (`kitsVivos` / `kitIgualVivo`) + comparação pura em `processar.ts`, testada. Fail-closed em falha de leitura.
- Unique index no banco: composição de Kit Virtual mora em outra tabela (N linhas) — exigiria coluna
  de assinatura + migration; caro para o ganho.
- Só no front: contornável e não protege reenvio.

## Teto conhecido (aceito após revisão Codex, 3 rodadas)
- Duas criações simultâneas com chaves diferentes podem passar juntas (sem lock). Exige dois cliques
  em diálogos distintos no mesmo segundo; upgrade = coluna de assinatura + unique parcial.
- Kit Virtual só conta `publicado` (o que Publicados mostra e onde existe "Encerrar kit"). Kit preso
  em `publicando`/`erro` com `ml_item_id` (falha rara de recuperação) não bloqueia — bloquear mandaria
  encerrar um kit invisível; o reenvio da chave dele o recupera para `publicado`.
- Candidatos = kits publicados que contêm o 1º componente (uma consulta, join interno); acima de 1.000
  kits com o mesmo 1º componente a página corta — irreal na operação.
- A checagem do Kit Virtual roda após `reivindicarKit`: a recusa deixa a linha nova em `erro` (mesmo
  padrão de `recusaKitVariacao`).

## Mensagem
"Já existe um kit igual a este (MLB…/código …). Encerre o atual antes de criar outro." — status 409.
