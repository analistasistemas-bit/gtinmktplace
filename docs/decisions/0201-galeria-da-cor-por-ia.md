# ADR-0201 — Galeria da cor por IA: gerada e aplicada em Publicados

- **Status:** proposto (desenho fechado em sessão de perguntas; falta medição de modelos; plano escrito e aprovado em `docs/superpowers/plans/2026-11-08-galeria-da-cor.md`, v23)
- **Data:** 2026-11-08
- **Alterado por:** ADR-0203 (itens §2, §3, §9, §10 e §12 substituídos; o restante segue valendo)
- **Decisores:** Diego
- **Refina:** ADR-0200 (gerador de imagem e modelo por organização), ADR-0074 (modelo de IA por organização), ADR-0060 (ação em anúncio no ar restrita a admin)
- **Glossário:** `CONTEXT.md`, seção "Imagens do anúncio por IA"

## Contexto

Clientes pedem as sete imagens de anúncio (capa, contexto de uso, quebra de objeção, benefícios, especificações,
como usar, detalhes) que hoje Diego produz fora do PubliAI com um agente de IA, a partir da foto do produto e da
descrição do anúncio. O cliente que pedir paga por imagem.

## Decisão

1. **Galeria por cor.** Cada cor da família tem a sua galeria de até sete imagens; a mesma escolha de missões vale
   para todas as cores. Sugestão: as sete até 3 cores, as quatro primeiras acima disso; o operador ajusta e vê o total
   de imagens e o custo antes de confirmar.
2. **Um roteiro por família.** A IA escreve o roteiro (missão, cenário, headline, subheadline e fatos de cada imagem);
   o operador revisa e edita antes de qualquer imagem. Cada galeria sai do roteiro com a foto da própria cor como
   referência e o nome da cor nos textos. O roteiro não é cobrado do cliente.
3. **Fatos só dos dados da família.** A leitura da etiqueta pela IA só confere. Divergência trava a geração, mostra o
   recorte da etiqueta com o valor dela como sugestão (regra "obedeça o rótulo") e a escolha corrige os dados da
   família. A capa (imagem 1) nunca recebe texto, selo ou headline.
4. **Só em Publicados.** A galeria nasce para anúncio já publicado; a Revisão não muda e a publicação nunca espera
   imagem. Gerar, aprovar e aplicar são passos separados: aprovar só guarda; aplicar é comando explícito.
5. **Aplicar** substitui as fotos da cor (padrão; a capa gerada vira a primeira foto) ou adiciona depois das atuais.
   O limite de fotos da categoria é conferido antes do envio; as fotos anteriores ficam guardadas para reverter.
   Anúncio com cores no mesmo item recebe todas as variações no envio (o ML apaga as omitidas); User Products recebe
   um envio por item. Anúncio de catálogo fica fora.
6. **Cobrança:** toda imagem gerada com sucesso e exibida é faturável, inclusive cada nova geração; falha técnica do
   provedor não cobra. Um preço por imagem por organização (`image_unit_cents`), independente do modelo.
7. **Modelo:** o admin da plataforma escolhe provedor e modelo por organização (Nano Banana via OpenRouter ou modelos
   da Higgsfield). Cada modelo entra por um cadastro curto (endpoint, campo de referência, máximo de referências,
   parâmetros fixos, custo) e só é liberado após uma geração real; só entram modelos que aceitam foto de referência.
   Liberados na medição de 08/11 (3 produtos reais × 3 missões): **Nano Banana 2.1 (padrão)**, **Grok Imagine 2** e
   **Qwen Image 3 Edit** (Higgsfield). Fora: Marketing Studio (apagou texto de etiqueta), Ideogram 4 e Soul 2 i2i
   (trocaram o produto).
8. **Permissão:** gerar e aprovar, qualquer usuário da organização com o módulo `imagem_ia`; aplicar e reverter, só
   admin da organização.
9. **Texto composto pelo sistema:** o modelo gera a cena sem texto de marketing; o PubliAI escreve headline,
   benefícios, especificações e legendas por cima, com layout fixo por missão. Elimina erro de letra (no uso real,
   cerca de 1 em cada 7 imagens geradas com texto vinha com defeito) e gerações pagas só para corrigir texto.
10. **Verificação por visão só alerta:** toda imagem é conferida e recebe alertas (cor, produto, texto na cena),
    mas nada é escondido nem gerado de novo sozinho; o operador decide e a imagem exibida é faturável. Esconder
    reprovadas foi descartado: a verificação do kit reprovou imagem boa no teste de 08/11.
11. **Moda sem texto sobreposto:** nas categorias de Moda do ML (partes de cima e de baixo, vestidos e macacões,
    roupa íntima e de praia e afins) a galeria não leva texto em nenhuma imagem — as páginas oficiais do ML proíbem
    textos acrescentados e medidas na imagem. As missões viram fotos nos planos que o ML pede (frente, costas, corpo
    inteiro, em uso, detalhe do tecido); benefícios e ficha técnica ficam fora (já estão nos atributos). Demais
    categorias seguem com texto composto. Lista de categorias de Moda fixa em código, revisada quando o ML mudar.
12. **Fato confirmado vem de pessoa:** planilha e atributos editados pelo operador. Título, descrição e atributos
    escritos por IA aparecem como "sugerido" e só viram fato com um clique do operador (registrado por família).
    Aceitar tudo o que está no anúncio publicado foi descartado: a IA confirmaria a própria invenção.
13. **Retenção:** arquivos (Storage, bucket `imagens`, nunca no banco) de imagens aprovadas ou aplicadas ficam
    para sempre (reaplicar, reverter, auditar cobrança); não aprovadas são apagadas após 30 dias. A linha no banco,
    com custo e histórico, é preservada.
    **Anotação (2026-11-11): a regra dos 30 dias está ADIADA.** A retenção implementada (`galeria-retencao`) apaga só
    órfãos que nenhuma linha cita (cena órfã de posse perdida e final não citado, com mais de 1 dia). Apagar cena citada
    quebraria a exibição (`galeria_confirmar_exibicao` exige `cena_path`). Implementar exige status "expirada" na linha e
    decisão sobre `cena_path`. Decisão do Diego pendente.

## Alternativas descartadas

- **Gerar na Revisão, antes do CREATE** (sugerida também pelos revisores externos): atrasaria a publicação em dezenas
  de minutos por família e cobraria galeria de produto que talvez nunca venda. Pode voltar como fatia futura
  reaproveitando a mesma galeria.
- **Galeria única por família:** o comprador que escolhe outra cor veria imagens de uma cor só.
- **Cobrar só a imagem aprovada:** a Daludi absorveria cada geração descartada, sem teto.
- **Rótulo vence sozinho:** um erro de leitura da IA alteraria o anúncio sem revisão humana.

## Consequências

- O gatilho de cobrança atual (`platform_image_deliveries`, preso a `kit_variacao_imagens`) precisa aceitar uma
  segunda origem de imagem.
- Geração em segundo plano: uma família de 10 cores leva dezenas de minutos; não cabe numa chamada de edge.
- O gerador não entrega 1200×1540 exato: a imagem é recortada ao centro na proporção (capa com preenchimento branco)
  antes do envio.
- Envio das fotos por upload direto (`POST /pictures` multipart), que no uso real processa na hora; o envio por URL
  já ficou preso em processamento.
- Pendentes antes do plano: medição real de fidelidade e texto em português (Nano Banana × modelos Higgsfield) e
  conferência dos limites de fotos por categoria.

## Adendo técnico

Decisões de implementação registradas pelo plano `docs/superpowers/plans/2026-11-08-galeria-da-cor.md` (v23, aprovado), com os riscos aceitos.

- **(a) Composição no navegador.** As edges têm 2 s de CPU, então a composição final não roda em worker. O arquivo final vem do navegador do operador da própria org; o servidor valida formato, dimensões e peso e guarda o hash. Risco aceito: o servidor não refaz a composição.
- **(b) Fila na linha e despachante.** O estado vive na linha como fila de trabalho; `galeria-despachante` (1 min) é o único retomador. Cada worker executa uma fase com claim e lease e não encadeia mensagens (a fase de envio de fotos sobe várias fotos no mesmo lease, ver (k)). A Higgsfield é consultada pelo despachante, com prazo de 12 min. Risco aceito: queda durante uma chamada paga permite no máximo 1 nova submissão (custo da Daludi; o cliente é cobrado uma vez).
- **(c) Cobrança na exibição confirmada.** O navegador confirma a exibição pela RPC atômica `galeria_confirmar_exibicao`, ao preço confirmado no pedido; a RPC chama `galeria_registrar_entrega` por imagem.
- **(d) Aplicar como saga.** Saga persistida com manifesto imutável e portão de aborto, na fila `publish-ml-${familias.user_id}`.
- **(e) Recortes sem gerador.** Os recortes não passam pelo gerador de imagem.
- **(f) Relógio das retomadas.** É o agendamento de 1 min do `galeria-despachante` no QStash; o `pg_cron` de (i) é só a rede de segurança em SQL e não publica no QStash.
- **(g) Trava de escrita por MLB.** `ml_item_travas` é compartilhada entre a galeria e os escritores comuns (`update-familia-ml`, `publicar-split-ml`), porque a fila `publish-ml-${user_id}` não serializa por anúncio desde a E7. Job adiado acorda fora da fila serial; o adiamento fica persistido em `ml_escritas_adiadas` e o despachante o retoma.
- **(h) Identidade da galeria = anúncio/partição.** A chave é `anuncio_externo_id`, resolvido no servidor a partir do `ml_item_id` da linha clicada em Publicados; nenhum ou mais de um anúncio → 409 `anuncio_ambiguo`. A família é só a versão dos dados: a vigente é a de maior `publicado_em` não nulo entre as famílias do `codigo_pai` que contêm SKU vivo deste anúncio/partição. Trabalho novo exige a vigente (`familia_nao_vigente` caso contrário); operações históricas (listar, `confirmar_exibicao`, consultar aplicação e `reverter`) aceitam qualquer família do mesmo anúncio.
- **(i) Relógio no banco como rede de segurança.** Um `pg_cron` (só SQL) encerra aplicação `em_andamento|abortando|revertendo` com `ciclo_ate` vencido (3 h por ciclo) e nenhum item com lease vigente: grava `reversao_incompleta` e solta as travas com a quarentena de 15 min desde o último PUT; nenhum PUT depois do estado terminal. Imagem órfã (`pendente|submetendo|gerando` com `criado_em + 60 min < now()` e lease nulo ou vencido) vai a `falhou` (`expirada`), sem nova chamada. Escrita adiada órfã (`adiado_desde + 260 min`, `assumida_ate` nulo ou vencido e nenhuma trava `escritor` vigente) vira `erro` só sobre família ainda `publicando`, com o lote recalculado por `lote_decidir_status` e a linha apagada, sem tocar `variacoes`. Risco aceito: a foto que ficar no anúncio aparece na tela como `reversao_incompleta`; soltar a trava é preferível a travá-lo para sempre.
- **(j) Cobrança por `galeria_registrar_entrega`.** Preço, `terms_id` e elegibilidade vêm congelados do pedido, sem `platform_resolve_terms`. O gatilho do kit (`platform_image_delivery_on_generated`) passa a chamar o helper `platform_imagem_competencia` (lock da org + laço de mês fechado) no lugar do trecho idêntico, uma cópia só; o resto do gatilho (preço do kit via `platform_resolve_terms`) não muda. A galeria usa o mesmo helper.
- **(k) Envio das fotos em lote dentro do lease (2026-11-12).** Medição em produção: 7 fotos em 1 anúncio levaram 7 min (confirmado 21:50:51, troca 21:58:01), porque o worker subia UMA foto por mensagem e só o despachante (tick de 1 min) publicava a próxima. Mudança no modelo "uma fase por mensagem" de (b), **só na fase de envio**: a mesma execução, com o lease e a posse já assumidos, sobe as fotos pendentes em laço. O que continua igual: (1) uma gravação condicionada à posse por foto (marca `enviando` ANTES do POST; `upload_id` DEPOIS), então queda no meio retoma da foto seguinte e foto com `enviando` sem id segue "upload incerto → falhou", nunca re-sobe; (2) o laço não começa foto nova com mais de 60 s de execução (`ORCAMENTO_SUBIDA_MS`, o lease é de 150 s) nem com o portão de avanço fechado pelo relógio (prazo vencido); posse anulada por aborto (`galeria_concluir_item`) ou gravação recusada encerra o laço (`perdeu_posse`); (3) `fase` avança uma vez, ao soltar o lease no fim do laço (mensagem velha ou duplicada continua "ocupado"/fase velha); (4) a troca no anúncio (PUT) segue passo único por item, em mensagem própria, com claim novo e portão relido, só depois de TODAS as fotos enviadas e prontas, sob a trava `ml_item_travas`; (5) desfazer, aborto por prazo, compensação e migrations não mudam. O laço só enxerga o relógio (prazo) e a posse: aborto por irmão chega pela posse anulada; aborto por prazo via `galeria_manter_aplicacao` não anula item com lease vigente, então só o relógio do laço o para; roteiro trocado só é visto na mensagem do PUT. Registrado: o 429 no upload era tratado como recusa e compensava a aplicação (corrigido em (m)); a CPU (2 s por execução, ADR-0173) passa a somar as fotos de uma mensagem — o worker agora registra o tempo por mensagem para medir no primeiro teste real. Efeito esperado: ~8 mensagens por item viram 2 (envio + troca), ≈1–1,5 min por anúncio. A fila `publish-ml-<user>` segue serial (ADR-0034): o tempo total de uma cor em N anúncios é o trabalho serial (≈ N × 25 s estimados) e não encurta com este laço; o prazo fixo de 30 min comporta ~70 anúncios nessa conta. Prazo proporcional ao trabalho (exigiria migration em `galeria_confirmar_aplicacao`) fica adiado até a medição real mostrar upload bem acima de 3 s por foto.
- **(l) Aba "Imagens IA" em Publicados (2026-11-12).** Visão do que está pronto e não foi aplicado, para o operador não depender de memória: uma linha por anúncio e cor com imagens aprovadas do roteiro vigente que nenhuma aplicação `aplicada`/`em_andamento` cobre (o manifesto da aplicação é a fonte; revertida/falha/preparada não cobrem, então a imagem volta a aparecer), mais as geradas à espera de aprovação e o estado "Aplicando". Só leitura (edge `galeria-pendentes`, sem migration); a aba só existe com o módulo `imagem_ia` e o rótulo traz o total de prontas.
- **(m) 429 no upload não derruba a aplicação (2026-11-12).** O 429 do `POST /pictures/items/upload` é recusa do ML antes de criar a foto (diferente de timeout e 5xx, que continuam "incerto" e "recusado"). Em vez de `falhou` + compensação, o laço de envio para, tira a marca `enviando` da foto, registra `tentativas` (por foto, no manifesto do item), avança `fase`, solta o lease e a mesma foto é tentada no tick seguinte (~1 min). Mais de `MAX_429_POR_FOTO` (5) recusas na mesma foto → `falhou: upload_429` e o aborto/compensação de sempre. O prazo da aplicação continua valendo (o portão fecha em `pular`). Sem migration. **Fora do escopo, decisão adiada:** prazo proporcional ao número de anúncios (exige migration em `galeria_confirmar_aplicacao`; fórmula proposta 30 min + ~30 s por anúncio, teto 100 min por causa do ciclo de 3 h e da compensação de 60 min) — decidir depois da medição real do tempo por foto.
- **(n) 429 na troca (PUT) não derruba a aplicação (2026-12-10).** Caso real: as 7 fotos subiram e o `PUT /items` recebeu `429 local_rate_limited`; a saga tratava todo 4xx como recusa definitiva e encerrava com `put_recusado_429`. O 429 é barrado pelo limite de requisições antes de escrever no anúncio. Agora o item volta a `subindo`, sem `put_em`, `corpo_planejado`, `base_esperada` nem `destino`, avança `fase` e solta o lease: o próximo tick (~1 min) relê o anúncio, refaz o plano e tenta de novo, sem subir foto outra vez. O limite é o prazo da aplicação (30 min); vencido, o item fica `pulado` e os irmãos são compensados, como sempre. Exceção: 429 ao refazer um PUT incerto mantém `aplicando` e restaura o plano e a data (`put_em`) do PUT incerto, porque ele ainda pode ter efeito e quem decide é a reconciliação por GET; pelo mesmo motivo, se as fotos novas aparecem na cor entre os dois GETs do refazer, o item volta à reconciliação em vez de falhar. Os outros 4xx continuam recusa definitiva. Sem migration.
- **(o) "Todas as cores" mostra o que falta (2026-12-10).** A aplicação continua por cor, com prévia e confirmação. Em "Todas as cores" a tela lista as cores com imagem aprovada, o que falta aplicar em cada uma e um botão que abre a cor na seção "Colocar no anúncio". Um aviso lista as imagens que esperam aprovação, inclusive as com aviso de texto, que o "Aprovar todas" pula.
- **(p) "Aplicar todas" em "Todas as cores" (2026-12-10).** Um botão aplica de uma vez as cores com imagem aprovada ainda não aplicada, sempre em Substituir (Adicionar segue só no fluxo por cor: o manifesto congela todas as aprovadas e duplicaria fotos em cor parcialmente aplicada). A tela prepara cor a cor, em sequência, mostra uma prévia única e envia um pedido só (`confirmar_lote`, com os ids das prévias exibidas); a edge confirma cada aplicação pela RPC de sempre e publica os itens, dentro de `EdgeRuntime.waitUntil`, então fechar a aba depois do envio não interrompe. Cada cor continua sendo uma aplicação própria, com manifesto, trava, prazo e aborto isolados; não há lote no banco, fila nova nem migration. Falha de um id não para os outros e repetir o pedido é seguro (id fora de `preparada` conta como enviado). A família vigente e os fatos são relidos antes de cada id. O lote só vale para MLB User Products sem variações: aplicação com variação-alvo ou MLB que não é filho da linha é recusada por id (`formato_sem_lote`) e segue pelo fluxo por cor. A cor só fica confirmável depois de o navegador carregar as fotos novas e as que saem. MLB repetido entre as cores do lote recusa o lote inteiro, na tela e no servidor; a relação MLB↔cor do anúncio inteiro não é verificada, porque aplicar uma cor que divide MLB com outra fora do lote é o que o fluxo por cor já faz. Teto de 12 MLBs por rodada, na tela e no servidor: limite operacional a medir (prazo de 30 min por cor, fila serial, ≈30 s por MLB). Duas abas podem intercalar rodadas; a trava por MLB protege a escrita e o risco é só de prazo. Risco aceito: queda da edge no meio do laço deixa as demais `preparada`, e a lista mostra "para aplicar". A ação `estado` deixa de listar `preparada` e devolve até 100 aplicações. Adiado: prazo proporcional (emenda (m)) e lote persistido no servidor.

- **(q) Republicar não perde a galeria (2026-12-11).** "Corrigir e republicar" apaga `anuncios_externos` e recria o anúncio da mesma família; a galeria ficava órfã (só histórico) e o anúncio novo abria vazio, com as imagens aprovadas e já cobradas fora de alcance. Ao apagar, o `BEFORE DELETE` que já existe marca as linhas da galeria com `anuncio_origem_id` (antes do SET NULL da FK) e grava a chave do anúncio apagado (org, canal, `codigo_pai`, partição) em `galeria_orfas` (sem acesso de cliente). A adoção fica fora da publicação: `galeria_adotar_orfas(org, anúncio, família vigente)`, só service_role e idempotente, roda quando as edges da galeria carregam o anúncio. Só adota em anúncio já publicado (com MLB), sem roteiro, da origem mais recente com a mesma chave e partição, e só linhas da família vigente: roteiros, imagens e pedidos; referências, fatos e leituras de etiqueta entram sem sobrescrever o que o destino já tiver. Depois de "Remover" (família apagada) nada é adotado, porque roteiro de família que não existe nunca vale. Aplicações e vínculos imagem↔MLB ficam como histórico (apontam MLBs que não existem mais) e, no anúncio novo, as imagens aprovadas aparecem "para aplicar". Se os dados mudaram (ex.: categoria nova), vale a regra de sempre do roteiro vigente. Falha na adoção derruba a carga da galeria (a próxima tenta de novo), para "Gerar" não criar roteiro novo por cima da órfã. Condição da garantia: a republicação mantém a família do roteiro; se a família vigente do anúncio novo for outra (ex.: a republicação apagou a cópia que tinha o roteiro), nada é adotado. Risco residual aceito: a guarda "anúncio publicado" lê `item_externo_id`, que um membro da org pode gravar; a adoção só move dados da própria org entre linhas do mesmo produto, mesma partição e mesma família. A cobrança não muda: imagem já exibida não é cobrada de novo.
- **(r) Anúncio em revisão no ML (2026-12-11).** Item `under_review` recusa o PUT de fotos (400 `field_not_updatable`). O GET de elegibilidade lê o `status` e o plano de ida recusa com `em_revisao`, no preparo e antes do PUT; a tela diz que o anúncio está em revisão e que as imagens aprovadas continuam salvas. A volta (desfazer) segue o caminho de sempre.

**Emenda 2026-12-05:** a correção do operador ao gerar de novo a imagem por IA está no [ADR-0215](0215-correcao-do-operador-na-imagem-ia.md).

## Emenda — 2026-12-17 (ADR-0227): tentativa interrompida não volta para a fila

Uma linha de escrita adiada que foi **assumida** por um worker e cuja posse venceu não é reenfileirada. O worker pode ter
escrito no ML (PUT de estoque absoluto) e caído antes de gravar o status e apagar a linha; reenfileirar repetiria o PUT.
O despachante marca a família `erro` *"Atualização interrompida… Confira o anúncio antes de clicar em Reenviar"*,
reavalia o lote e apaga a linha. O worker também não reassume linha com posse vencida (responde sem escrever e deixa
para o despachante). Linha nunca assumida segue o fluxo normal.
