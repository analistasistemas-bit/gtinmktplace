# ADR-0215 — Correção do operador na geração de imagem por IA

**Status:** Aceito (2026-12-05) para a fatia 1, kits: no ar (main `43ab4ac1`, migrations `kit_imagem_correcao_operador` e `kit_capa_reservar_v1_drop`, edges `gerar-foto-kit` v23, `gerar-capa-kit-virtual` v9, `gerar-capa-kit-unidades` v14). Fatia 2, galeria da cor: no ar em 2026-12-05 (migration `galeria_imagem_correcao_operador`, edges `galeria-gerar` v21, `galeria-worker` v20, `galeria-imagens` v7; revisão Codex gpt-6.2-sol high em 3 rodadas + Fable 5.2 na 4ª, APROVAR; adendo 13). Decisões do Diego no grilling de 05/12; revisão Codex gpt-6.2-sol high do ADR (3 rodadas) e da implementação (4 rodadas, APROVAR).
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
   pedir uma nova geração individual de uma imagem que já viu (aprovada ou não), dizendo o que corrigir. Vale nos quatro fluxos.
2. **Só ajusta, nunca derruba regra.** Entra como dado, dentro do bloco DATA, num campo próprio (ver 9). As regras
   fixas (produto fiel à referência, sem texto ou logo inventado, fundo, plano da galeria) continuam vencendo.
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

## Regras de implementação (revisão Codex gpt-6.2-sol high, 2026-12-05)

8. **Correção presa ao pedido.** O texto normalizado é gravado na reserva do pedido (`request_id` nos kits,
   `pedido_id` na galeria, inclusive dentro da RPC sob lock). Mesmo ID com o mesmo texto retoma o pedido; mesmo ID
   com texto diferente → `409`, sem gerar nem cobrar. A tela congela o texto nas retentativas e na recuperação da
   prévia. No kit com variação, a edge só apaga a reserva `pendente` da tentativa corrente: o ID só fica livre se
   nenhuma tentativa anterior dele permanecer; havendo, o texto gravado continua valendo para ele.
9. **Campo próprio, não `DATA.corrigir`.** Os prompts mandam corrigir *todos* os itens de `DATA.corrigir`; a
   correção do operador vai num campo separado (`DATA.sugestao_operador`), com instrução explícita de atender só o
   que não conflita com as regras fixas e ignorar o resto. Validação de tipo e tamanho no servidor. Na galeria, entra
   na montagem do pedido (`_shared/galeria/plano.ts`). A precedência das regras é regra do pedido ao modelo; o
   controle final é a aprovação humana (a galeria pula a conferência de texto quando o plano não pede texto).
10. **Quais ações abrem o campo.** Só nova geração individual a partir de uma prévia existente, inclusive aprovada:
    "Gerar outra" (galeria) e "Gerar de novo" (kits), já preenchido com o texto gravado naquela prévia e, na galeria,
    com a confirmação de preço de sempre. Sem campo em "Tentar de novo" após falha técnica (repete o pedido com o
    texto congelado) e em "Recarregar prévia" (recupera o mesmo pedido). Repetir o mesmo ID só serve quando o
    resultado do envio é incerto (timeout, recarga); na galeria, depois de falha terminal (`falhou`) o mesmo ID devolve a linha
    antiga sem gerar (`galeria_reservar_pedido` retorna as linhas existentes); nas duas capas de kit, repetir o ID
    após falha técnica pode avançar para outra tentativa do mesmo ID. Regra única para os quatro fluxos: "Tentar de
    novo" após falha confirmada cria outro ID, levando o texto congelado. Na API, a correção exige a imagem de origem
    e valida organização, anúncio/composição, cor e posição; pedido com correção leva um único item.
11. **Tetos e cobrança não mudam de chave.** Editar a correção não abre teto novo: seguem as 3 tentativas por pedido
    nos kits, as 6 reservas em 24 h por composição (capa virtual) e por base/`n` (capa com unidades), incluindo
    falhas, e as 3 gerações por roteiro/cor/posição na galeria. A plataforma absorve as tentativas descartadas (como
    hoje). Na galeria, o critério de vaga não muda: por roteiro/cor/posição, contam as linhas do gerador fora de `falhou`
    mais as `falhou` com erro `imagem_invalida` (reportada pelo cliente, já paga ao provedor); as demais `falhou`
    (falha técnica) não ocupam vaga; a regeração interna do OpenRouter por divergência de
    texto, na mesma linha, recebe a mesma correção e não ocupa vaga nova. Kit cobra ao gravar `gerada`, mesmo descartada pelo operador; galeria cobra uma vez na exibição confirmada,
    ao preço do pedido.
12. **Quem lê o texto.** Uma coluna anulável por tabela: `kit_variacao_imagens` (sem leitura direta pelo cliente) e
    `galeria_imagens` (SELECT para membros da org, que já guarda o prompt final). O texto tem a mesma leitura e a mesma
    retenção da imagem e do prompt guardado. Galeria: a correção viaja no JSON `p_pedido` que a RPC já recebe, sem
    mudar a assinatura. RPCs tipadas dos kits (ex.: `kit_capa_unidades_reservar`): função nova versionada em vez de
    parâmetro com `DEFAULT` (que muda a assinatura e deixa chamadas antigas ambíguas enquanto as duas coexistem); a
    antiga sai depois do deploy das edges. Testes: isolamento entre orgs; nos kits, zero linhas em
    `platform_image_deliveries` na reprovação automática (a prévia continua disponível) e uma única entrega após
    repetição do mesmo ID; na galeria, uma cobrança por exibição confirmada, inclusive quando o operador descarta.

13. **Adendo da fatia 2 (Diego, 05/12, revisão Fable 5.2):** na galeria, uma falha causada pelo próprio texto não
    pode travar a posição (o "Tentar de novo" repetiria o texto congelado para sempre e esconderia a prévia anterior).
    O diálogo do "Tentar de novo" com correção oferece **"Gerar sem a correção"**: tira o texto do pedido (pedido novo,
    sem correção, mesma confirmação de preço). O texto continua congelado por padrão e nunca é editável ali; a opção
    some durante a repetição incerta do mesmo ID. Na galeria, a correção entra no prompt por
    `_shared/galeria/prompt.ts` (`comSugestao`, bloco `DATA` próprio depois do prompt do plano), não em `plano.ts`.

14. **Nota de implementação (2026-12-05, sem mudança de regra):** na galeria, o envio incerto fica guardado na aba
    (`sessionStorage`, 15 min) com `pedido_id`, cores, posições e o texto congelado; reabrir a mesma cor/posição, ou um
    lote que a contenha, repete esse mesmo ID após nova confirmação do operador (nunca sozinho). O registro termina
    quando o `listar` mostra o `pedido_id` ou numa recusa anterior à reserva. A confirmação de exibição de toda imagem
    validada na aba vai a uma fila por anúncio que repete até a resposta ok, mesmo que a imagem saia da lista
    (`desatualizada`); a cobrança continua uma por imagem, na exibição, ao preço do pedido.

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
