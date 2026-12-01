# Reajuste de preço em anúncio com par de catálogo — design

**Data:** 2026-11-30 · **ADR:** emenda ao [ADR-0196](../../decisions/0196-alterar-preco-em-publicados-com-oferta-e-atacado.md) (Fatia 4, parte "catálogo") · **Risco:** crítico (escrita de preço em anúncio publicado)

## Intenção

O Diego quer alterar em Publicados ("Definir preço R$", "±%" e "±R$") o preço de anúncios que têm par de catálogo.
Caso real: Hairfly, `MLB5322348511` (normal, R$ 28,50) + `MLB7736509406` (catálogo, R$ 24,45 no site; é o que vende
e ganha o buy box), mesmo `user_product_id` `MLBU5371930296`, `item_relations` sem `variation_id`. Hoje o reajuste
recusa o par: `elegibilidade.ts:21` ("Anúncio de catálogo (ou com par de catálogo) fica fora do reajuste"). Sem isso,
o operador tem que mudar o preço direto no ML, e o próximo UPDATE do PubliAI desfaz.

## Decisões do Diego

1. **Os dois itens do par ficam com o preço definido.** O app grava o normal e confere o de catálogo; se o ML não
   repassou, grava o de catálogo também. (Opção A.)
2. **O par vira duas linhas da mesma operação.** O preview acrescenta o item de catálogo como uma linha própria,
   marcada "par de catálogo de MLB…", com o mesmo preço alvo e oferta, trava e semáforo próprios. (Abordagem 1.)
3. **Teste real pelo próprio app:** a 1ª operação é `MLB5322348511` → R$ 43,90, com preview revisado pelo Diego e
   Reverter disponível. Cumpre o pré-requisito 1 do ADR-0196 sem escrita fora do fluxo.

## Objetivos

- Selecionar o anúncio normal em Publicados e o preview trazer o par de catálogo automaticamente.
- Mesmo motor, preview gravado como `rascunho`, trava financeira, trava de oferta (ADR-0196, decisão 3) e Reverter.
- Anúncio que é ele mesmo de catálogo (`catalog_listing: true`, sem par; caso da conversão `flex` automática) também
  deixa de ser barrado: a escrita é a mesma de um item normal.

## Não objetivos

- Kit Virtual e Legacy com variações (o resto da Fatia 4): continuam fora, com os motivos atuais.
- Relação com `variation_id` (Legacy com variações: o catálogo cobre uma variação só): continua fora.
- Par com mais de um relacionado, ou relacionado que não é de catálogo: continua fora ("par de catálogo não
  suportado"). Na dúvida, bloqueia.
- Mudar UPDATE/publicação: o UPDATE continua escrevendo só o normal.

## Anti-objetivos (falha mesmo funcionando)

- Escrever um preço igual ou abaixo de qualquer oferta vigente ou agendada de **qualquer** dos dois itens.
- Gravar `preco_publicacao` duas vezes (uma por linha) ou deixar o Reverter brigar pelas mesmas variações.
- Normal aplicado e catálogo com falha sem que a tela mostre isso por linha.
- Esconder o par quando a leitura das relações falhar: leitura inconclusiva bloqueia o normal.

## Como funciona hoje (o que a mudança toca)

- `preview.ts` `montarPreview`: `expandir` (banco) → dedup por MLB → `ofertasBanco` → `avaliarItem` por MLB (lê o vivo
  no ML via `ml.ts`, que já busca `catalog_listing,item_relations`; elegibilidade; avaliação financeira; passos).
- `ofertasBanco` (`deps.ts:208`) já leva as ofertas gravadas no catálogo para o normal (`ml_promocao_itens.anuncio_normal_id`).
- `criarAvaliador` projeta qualquer MLB lendo o item no ML e casando com o cadastro (o mesmo que a Central usa nas
  linhas de catálogo).
- `codigo_pai` é a identidade do item na reserva, na conclusão e nas barreiras (publicar/UPDATE recusam produto com
  reajuste ativo). `restaurar` (variações + `preco_publicacao`) é o que a RPC grava no banco.
- `executar.ts` processa item a item com Reverter por item; `propagarStatusRelacionadosML` (ADR-0060) é a referência
  de como o app já lê e trata `item_relations` na pausa.

## Design

1. **Achar o par (preview).** Depois de ler o vivo do normal: se tem exatamente um relacionado, sem `variation_id`,
   e o multiget confirma que ele é `catalog_listing: true`, o preview acrescenta uma linha para ele com `codigo_pai`
   e `sku` do normal e um marcador `par_de = <MLB normal>`. Relação com outra forma → normal fica `fora` com motivo.
   Leitura falhou → normal fica `fora` com a mensagem de inconclusiva.
2. **Elegibilidade.** `catalog_listing`/`tem_relacoes` deixam de barrar quando o par foi resolvido no passo 1 (ou o
   item é de catálogo sem relações). As outras regras valem para cada linha.
3. **Mesmo alvo.** A linha do catálogo recebe o preço alvo calculado para o normal (no ±% e ±R$, sobre o vivo do
   **normal**, não sobre o do catálogo), para os dois terminarem iguais.
4. **Oferta e financeiro por linha.** Cada linha tem suas ofertas, sua trava, seus passos e seu semáforo (o catálogo
   tem frete grátis e o normal não, então o líquido muda).
5. **Par é unidade na ida.** Se uma das duas linhas ficar `fora`, a outra também fica (motivo "par de catálogo:
   <motivo da outra>"), como já se faz com a família no atacado. Com o normal executável, a inclusão da linha-par é a
   do normal; com o normal `sem_alteracao` (já no preço), a linha-par é incluída sozinha (corrigir só o catálogo).
   Consentimento de risco (🔴/⚪) é por linha. Só operação de preço (±%, ±R$, Definir) cria linha-par; atacado puro
   não cria, e linha-par nunca participa da conclusão do atacado (`reajuste_atacado_concluir` a ignora).
   Relacionado já selecionado como item próprio → as duas linhas `fora` ("Selecione só o anúncio normal do par").
   O limite de 500 linhas vale depois de acrescentar as linhas-par.
6. **Linha-par (sem cadastro próprio).** O MLB de catálogo não existe no cadastro (`familias`,
   `anuncios_externos_itens`, `ml_variation_id`), então hoje casaria `SEM_CASAMENTO` no preview e
   `reajuste_item_reservar` recalcularia `codigo_pai` nulo. A linha do catálogo é marcada `par_de = <MLB normal>`
   (coluna nova no item da operação) e:
   - no preview, não casa variações (pula `variacoesDoMlb`) e herda `codigo_pai`/`sku` do normal;
   - `reajuste_item_reservar` resolve o `codigo_pai` pelo `par_de` (o normal) quando a linha é par;
   - não grava banco: `restaurar` vazio e o executor pula `reajuste_persistir` (e o preview do Reverter não exige
     conjunto de variações) quando a linha é par. O normal grava `preco_publicacao` como hoje.
   Isso exige migration (coluna + RPCs `reajuste_item_reservar`, `reajuste_persistir`/confirmação conforme o
   caminho real) via `supabase migration new` + `db push`. Faixas de atacado: só no normal.
7. **Execução (revisão Codex).** Dependência durável no claim (`reajuste_reivindicar`), na ida e no Reverter: a
   linha-par só é reivindicada depois que o normal da mesma operação terminou. Normal ainda em voo → a linha-par fica
   `conferindo` com nova tentativa em 1 min ("Aguardando o anúncio normal do par"). Na ida, normal terminou sem
   aplicar (`erro`/`mudou`/`bloqueado`) → linha-par `bloqueado` ("Par de catálogo: o anúncio normal não foi
   alterado"). O catálogo relê o vivo: já no alvo (ML repassou) → confirmado sem PUT, `etapa = ml_confirmado` antes de
   concluir, mensagem "Preço já repassado pelo ML". Trava de oferta antes de **cada** PUT de qualquer linha do par usa
   as ofertas dos **dois** lados (vivo + banco), porque o preço pode propagar.
8. **Reverter (consultor Grok, P1 = A).** Mesma ordem: normal primeiro. Cada linha volta ao seu `preco_anterior` (os
   do par podem ser diferentes, como hoje 28,50 × 24,45). Revisão Codex rodada 2: a linha-par (ida e Reverter) só grava se o
   normal da mesma operação terminou aplicado e, logo antes do PUT, o vivo do normal é o que a operação deixou —
   senão um PUT no catálogo poderia propagar e sobrescrever uma edição do normal. Se o vivo do catálogo estiver igual ao do normal e
   diferente do esperado (o ML arrastou), a linha termina `mudou` com "O ML sincroniza o par: o catálogo acompanhou o
   normal (R$ X)", sem escrita. Reverter de origem ainda em execução é recusado.
9. **Seleção.** Publicados só lista o normal (o catálogo não está no cadastro). Item que é ele mesmo de catálogo e
   está no cadastro (conversão `flex`) é uma linha normal. Dedup por MLB evita linha dupla.
10. **Tela.** A linha do catálogo aparece logo abaixo do normal, com o selo "par de catálogo".
11. **Documentação.** Emenda ao ADR-0196 (Fatia 4 parcial) e ADR-0178 item 5 antes do código.

## Riscos medidos no teste real

- Se o ML sincroniza o preço do par, o Reverter do normal pode arrastar o catálogo para o preço do normal antes de o
  catálogo ser revertido; a comparação atômica do catálogo então vê conflito e a linha fica com aviso, sem escrita
  errada. O teste mede isso (mudar, conferir os dois, Reverter, conferir os dois de novo) e o resultado entra no ADR.
- O ML pode recusar a escrita de preço no normal de um par sincronizado: a linha falha com a mensagem do ML.

## Para o construtor decidir

- Onde exatamente acrescentar a linha (dentro de `montarPreview` após a primeira leitura do vivo, ou numa resolução
  de pares antes do `pool`), desde que o vivo seja lido uma vez só por MLB.
- Forma do marcador `par_de` no `ItemPreview` e na tela; mecanismo exato da ordenação (coluna ou chave composta).
- Já conferido: reserva é única por `(org_id, ml_item_id)` e `codigo_pai` não é único — dois MLBs do mesmo produto
  são aceitos.

## Calls do Claude (não decididos pelo Diego — conferir)

- Dependência no claim (normal antes da linha-par), nas duas direções.
- Reverter sem "par é unidade"; conflito termina a linha com motivo, sem retry.
- Teste real só da ida (consultor Grok, P2 = A); Reverter coberto por testes automatizados.
- Migration nova (coluna `par_de` + RPCs). Revisão crítica independente obrigatória (Codex/Opus) antes do merge.

## Abordagens consideradas

1. **Par como duas linhas da mesma operação** — escolhida. Reaproveita oferta, trava, semáforo e Reverter por item;
   o "ML já repassou" sai de graça pela releitura. Custo: duas linhas para um produto.
2. **Passo extra dentro do item normal** — descartada: tipo de passo novo no preview, executor, Reverter e RPCs, e
   semáforo juntando dois líquidos numa linha. Mudança bem maior em caminho crítico.
3. **Escrever só o normal e confiar no ML** — descartada pelo Diego (opção B): o buy box ficaria no preço antigo se o
   ML não sincronizar.
