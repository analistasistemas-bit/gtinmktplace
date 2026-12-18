// ADR-0088 Fase 2 — mini-saga de MUDANÇA DE COMPOSIÇÃO (adicionar/retirar cor) de uma família UP
// já publicada. Simétrica à saga de criação (publicar-grupo.ts): idempotente para REEXECUÇÃO
// SEQUENCIAL (um retry retoma do estado real das linhas), NÃO para concorrência simultânea.
//
// Segue LITERALMENTE a seção "Mudança de composição" da ADR-0088 (linhas ~397-425):
//   1. antes de qualquer chamada remota: persistir na raiz o NOVO skus_esperados E ligar
//      mudando_composicao=true (atômico);
//   2. mutação remota: cor nova genuína → reservar/criacao_incerta/buscarPorSku/criar; cor
//      readicionada (linha retirado=true) → REATIVAR o item existente (nunca CREATE); cor retirada
//      → pausar;
//   3. confirmar por GET (cor nova/readicionada active + family_id da partição; cor retirada paused);
//   4. só então: retirado=true nas retiradas (após pausa confirmada) e limpar mudando_composicao.
//
// A saga é PURA: recebe as portas por parâmetro (testável com fakes). O adapter real vive em
// atualizar-familia-up.ts. Diferente de publicar-grupo: NÃO pausa as cores vivas ao falhar uma cor
// nova (a família já está publicada — derrubar N cores vivas por 1 erro é pior que isolar a cor).

import type { StatusFilho } from './publicar-grupo.ts';
import type { BuscaSku } from '../ml/buscar-item.ts';
import type { AtributoItem } from '../canais/contrato.ts';
import { atributosDivergentes } from './atributos-divergentes.ts';
import { ehFull, MSG_FULL_OPERADOR } from '../ml/full.ts';

export type { StatusFilho };

/** Estados terminais/administrativos de um filho não-retirado que a mini-saga NÃO pode reativar em
 *  silêncio (Fix 2). `pausado`-não-retirado é tratado à parte (o flag `retirado` distingue readd). */
const BLOQUEIO_REATIVACAO: ReadonlySet<StatusFilho> = new Set<StatusFilho>([
  'erro', 'compensacao_pendente', 'remocao_pendente',
]);

export interface FilhoComp {
  sku: string;
  status: StatusFilho;
  retirado: boolean;
  itemExternoId: string | null;
  familyId: string | null;
}

/** Confirmação por GET que EXPÕE o `status` cru do ML ('active'/'paused'/null) — diferente do
 *  `ConfirmacaoRemota` da saga de criação (que só traz ok/family_id), porque aqui a mini-saga
 *  precisa distinguir "ativou" de "pausou" por GET (nunca assumir pelo PUT sem erro HTTP). */
export interface ConfirmacaoComp {
  ok: boolean;              // GET ok, seller confere e family_id presente
  status: string | null;   // status cru do ML ('active'/'paused') — null se GET falhou
  /** true = GET SUCEDEU mas é o item ERRADO (seller divergente): estado remoto inesperado,
   *  TERMINAL (nunca retentável). Distinto de ok:false transitório (GET falhou/family_id ainda
   *  não computado), que é retentável. Sem isto os dois casos colapsam num retry infinito. */
  inesperado?: boolean;
  familyId?: string;
  userProductId?: string;
  permalink?: string;
}

export interface PortasComposicao {
  listar(): Promise<FilhoComp[]>;
  /** Grava skus_esperados + mudando_composicao=true na raiz, atômico (passo 1). */
  iniciarComposicao(skusEsperados: string[]): Promise<void>;
  /** mudando_composicao=false na raiz (passo 4 / corolário do erro terminal). */
  limparComposicao(): Promise<void>;
  reservar(sku: string): Promise<void>;                       // insert-if-absent (pendente)
  salvarStatus(sku: string, status: StatusFilho): Promise<void>;
  salvarCriado(sku: string, itemExternoId: string): Promise<void>;   // status=criado + id
  salvarConfirmacao(sku: string, dados: { familyId: string; userProductId?: string; permalink?: string }): Promise<void>;
  marcarAtivo(sku: string): Promise<void>;                    // status=ativo, retirado=false
  marcarRetirado(sku: string): Promise<void>;                 // status=pausado, retirado=true
  buscarPorSku(sku: string): Promise<BuscaSku>;
  criarPlano(sku: string): Promise<{ itemExternoId: string; permalink: string }>;
  confirmar(itemExternoId: string): Promise<ConfirmacaoComp>;
  ativar(itemExternoId: string): Promise<void>;
  pausar(itemExternoId: string): Promise<void>;
  repor(
    itemExternoId: string,
    patch: { available_quantity?: number; price?: number; attributes?: AtributoItem[] },
  ): Promise<void>;
  /**
   * ADR-0160 (I4) — grava `variacoes.preco_publicado_ml` do SKU, logo APÓS o PUT daquele item.
   *
   * O UPDATE de família UP nunca escrevia esta coluna (o worker retorna em `rodarUP` antes do bloco
   * que a grava no caminho Legacy), então o badge "preço alterado" ficava aceso para sempre depois
   * do primeiro reprice — comparava o preço novo com o preço confirmado no CREATE.
   *
   * Gravar por item, e não em bloco no fim, importa para o retry: se a saga esgotar as tentativas
   * com 3 de 9 PUTs feitos, o banco reflete exatamente os 3 que subiram. Em bloco, o banco ficaria
   * 100% desatualizado com o ML 33% novo.
   */
  confirmarPreco(sku: string, preco: number): Promise<void>;
  /** Ficha CRUA (com `value_id`) de um filho já publicado, para o diff de atributos do
   *  ADR-0157. Uma leitura por família — os filhos compartilham `atributos_ml`, então o
   *  delta calculado sobre um deles vale para todos. null = não deu para ler; nesse caso
   *  nenhum atributo vai no PUT (nunca reescrever ficha às cegas). */
  lerFichaPublicada(): Promise<unknown>;
  /** ADR-0223: `shipping.logistic_type` por item (multiget). `'erro'` = não deu para ler (bloco falhou,
   *  `code != 200` ou id ausente); `null` = lido sem logística. `apagados` recebe os ids com 404 (seguem 'erro'). */
  lerLogisticas(itemIds: string[], apagados?: Set<string>): Promise<Record<string, string | null | 'erro'>>;
}

const erroComStatus = (msg: string, status: number): Error => {
  const e = new Error(msg) as Error & { status?: number };
  e.status = status;
  return e;
};

/** ADR-0223: logística ilegível = sem escrita. 404 comprovado (apagado no ML) não pede para tentar de novo. */
function erroLeituraLogistica(ids: string[], apagados: Set<string>): Error {
  const sumidos = ids.filter((id) => apagados.has(id));
  const indisponiveis = ids.filter((id) => !apagados.has(id));
  const partes = [
    ...(sumidos.length > 0 ? [`${sumidos.join(', ')} não existe mais no Mercado Livre (anúncio apagado): nada foi enviado a esse item.`] : []),
    ...(indisponiveis.length > 0 ? [`Não foi possível ler a logística de ${indisponiveis.join(', ')} no Mercado Livre: nada foi enviado a esse item. Tente de novo.`] : []),
  ];
  return erroComStatus(`${partes.join(' ')} (503)`, 503);
}

export interface EntradaComposicao {
  skusDesejados: string[];
  estoquePorSku: Record<string, number>;
  /** ADR-0129 adendo 18/12: irmãs já ativas no Adicionar variação. Ficam sem `available_quantity` (o absoluto local
   *  desfaria venda ainda não processada); com preço `null`, sem PUT nenhum. */
  semQuantidadePara?: Set<string>;
  /**
   * ADR-0160 — preço por SKU, simétrico a `estoquePorSku`. Substituiu o escalar `precoFamilia`.
   *
   * Sob User Products cada cor é um item ML próprio, então preço uniforme nunca foi exigência do
   * canal aqui — era herança do modelo Legacy (um item, N variações, preço único). O escalar
   * achatava em silêncio qualquer preço diferenciado.
   *
   * Semântica das três formas, deliberadamente distintas:
   * - número  → empurra este preço neste item;
   * - `null`  → preserva o preço vivo do item (o reconciliador de convergência repõe estoque sem
   *             tocar em preço);
   * - chave AUSENTE em `!somenteEstoque` → lacuna de dado, falha alto (I6). Cair para
   *             "não envia" transformaria preço faltando num no-op mudo.
   */
  precoPorSku: Record<string, number | null>;
  somenteEstoque: boolean;
  /** `familias.atributos_ml`. ADR-0157: o que diverge da ficha publicada entra no PUT da
   *  reposição. Em `somenteEstoque` nada de atributo sai daqui (o modo preserva o anúncio). */
  atributosFamilia?: unknown;
  /** family_id das cores existentes (validação da cor nova). null → sem validação (sem cor viva). */
  familyIdEsperado: string | null;
  /** ADR-0200: SKUs de kit com variação. Quantidade deles só a saga escreve; ausente = nenhum. */
  participantes?: ReadonlySet<string>;
}

export type ResultadoComposicao =
  // `mantidosKit` (ADR-0200): participantes ausentes do conjunto desejado que NÃO foram retirados (aviso ao lote).
  // `skusComQuantidade` (ADR-0223): SKUs cujo PUT levou `available_quantity` (fora kit participante e filho Full).
  // `estoqueNoFull` (ADR-0223): algum filho Full ficou sem a quantidade (o estoque é do ML) — aviso ao lote.
  // `falhaLeitura` (ADR-0223): reposição pura com filho de logística ilegível/404 — sem PUT nele, irmãos escritos
  // (em `skusComQuantidade`); quem chama conclui como retentável/erro sem perder a conferência dos irmãos.
  | { tipo: 'sem_mudanca'; skusComQuantidade: string[]; mantidosKit?: string[]; estoqueNoFull?: true; falhaLeitura?: Error } // nenhuma mudança de composição — só reposição rodou
  | { tipo: 'concluido'; criadas: string[]; skusComQuantidade: string[]; mantidosKit?: string[]; estoqueNoFull?: true } // composição aplicada; `criadas` = cores GENUINAMENTE
                                        // novas (POST/adoção, não readd) — base do reenfileirar catálogo
  | { tipo: 'incompleto' }              // transiente (confirmação não obtida) — flag persiste, retoma depois
  // 3 membros separados (não `codigo: 'a' | 'b' | 'c'` num só) — com um `codigo` de tipo união dentro
  // de UM membro, o TS não discrimina esse membro contra `filho_em_estado_terminal` (a checagem
  // `resultado.codigo === 'x'` não elimina o membro inteiro), e o acesso a `.sku`/`.status` no branch
  // final do consumidor (atualizar-familia-up.ts) falhava o type-check mesmo com `tipo` já = 'erro'.
  | { tipo: 'erro'; codigo: 'familia_up_desagrupada' }
  | { tipo: 'erro'; codigo: 'busca_ambigua' }
  | { tipo: 'erro'; codigo: 'estado_remoto_inesperado' }
  | { tipo: 'erro'; codigo: 'filho_em_estado_terminal'; sku: string; status: StatusFilho }
  | { tipo: 'erro'; codigo: 'reposicao_sem_item'; skus: string[] };  // ADR-0195

/**
 * ADR-0157 — atributos a reenviar na reposição, calculados UMA vez por família.
 *
 * Os filhos de uma família UP saem todos do mesmo `atributos_ml`, então o delta medido contra a
 * ficha de um deles vale para os demais; mandar a um filho que já confere é inócuo (PUT
 * idempotente) e evita um GET por cor — numa família de 101 cores isso seriam 101 chamadas.
 *
 * Falha de leitura devolve lista vazia: sem saber o que está publicado, não se reescreve ficha.
 */
async function atributosDaReposicao(
  portas: PortasComposicao, entrada: EntradaComposicao,
): Promise<AtributoItem[]> {
  if (entrada.somenteEstoque || entrada.atributosFamilia == null) return [];
  let publicada: unknown;
  try {
    publicada = await portas.lerFichaPublicada();
  } catch {
    return [];
  }
  if (publicada == null) return [];
  return atributosDivergentes(entrada.atributosFamilia, publicada);
}

async function reposicao(
  portas: PortasComposicao, entrada: EntradaComposicao, desejados: Set<string>,
  logisticas: Record<string, string | null | 'erro'>,
  /** ADR-0223: alvos com logística ilegível ficam sem PUT; os irmãos legíveis seguem e o erro sai no fim. */
  ilegiveis: Set<string> = new Set(), apagados: Set<string> = new Set(),
): Promise<{ skusComQuantidade: string[]; estoqueNoFull?: true; falhaLeitura?: Error }> {
  // Reposição de estoque/preço em TODOS os filhos que ficam ativos e não-retirados (os
  // recém-pausados/retirados já saem por retirado=true). ADR: {available_quantity, ...(somenteEstoque?{}:{price})}.
  const filhos = await portas.listar();
  const alvos = filhos.filter((f) => !f.retirado && f.itemExternoId && desejados.has(f.sku));
  const comQuantidade: string[] = [];
  let noFull = false;
  if (alvos.length === 0) return { skusComQuantidade: comQuantidade };
  // Só paga o GET da ficha quando há filho para repor (ADR-0157).
  const attrs = await atributosDaReposicao(portas, entrada);
  // I6 — checa TODOS os alvos antes de qualquer PUT. Validar dentro do laço deixaria os primeiros
  // itens já escritos quando o SKU sem preço aparecesse: metade da família num preço novo, metade
  // no antigo, sem transação que desfaça.
  if (!entrada.somenteEstoque) {
    const semPreco = alvos.filter((f) => !(f.sku in entrada.precoPorSku)).map((f) => f.sku);
    if (semPreco.length > 0) {
      const e = new Error(
        `Sem preço de publicação para ${semPreco.join(', ')} — "atualizar tudo" empurra preço e não `
        + 'há o que empurrar nessas cores. Nada foi enviado ao Mercado Livre. Defina o preço na '
        + 'Revisão, ou publique como "somente estoque". (400)',
      ) as Error & { status?: number };
      e.status = 400;
      throw e;
    }
  }
  const naoEscritos: string[] = [];
  for (const f of alvos) {
    if (ilegiveis.has(f.itemExternoId!)) { naoEscritos.push(f.itemExternoId!); continue; }
    const estoque = entrada.estoquePorSku[f.sku] ?? 0;
    // `numeric` do Postgres chega como string pelo supabase-js: sem Number() o PUT sairia com
    // `"price":"29.90"`.
    const precoBruto = entrada.precoPorSku[f.sku];
    const preco = precoBruto == null ? null : Number(precoBruto);
    const patch: { available_quantity?: number; price?: number; attributes?: AtributoItem[] } =
      entrada.somenteEstoque || preco == null
        ? { available_quantity: estoque }
        : { available_quantity: estoque, price: preco };
    if (attrs.length > 0) patch.attributes = attrs;
    if (entrada.participantes?.has(f.sku) || entrada.semQuantidadePara?.has(f.sku)) delete patch.available_quantity;
    // ADR-0223: o estoque do filho Full é do ML; preço e ficha seguem. Item criado nesta chamada não está no mapa (não é Full).
    if (ehFull(logisticas[f.itemExternoId!])) { delete patch.available_quantity; noFull = true; }
    if (Object.keys(patch).length === 0) continue;
    await portas.repor(f.itemExternoId!, patch);
    if (patch.available_quantity != null) comQuantidade.push(f.sku);
    // I4/I8: só confirma o que ACABOU de subir. Em `somenteEstoque` (preço ausente do patch) o
    // valor anterior continua sendo a verdade — nada a regravar, e nenhum GET extra para descobrir.
    if (patch.price != null) await portas.confirmarPreco(f.sku, patch.price);
  }
  return {
    skusComQuantidade: comQuantidade, ...(noFull ? { estoqueNoFull: true as const } : {}),
    ...(naoEscritos.length > 0 ? { falhaLeitura: erroLeituraLogistica(naoEscritos, apagados) } : {}),
  };
}

/**
 * family_id de referência para validar cor nova: só de filho ATIVO não-retirado. Uma cor em `criado`
 * já tem family_id gravado (confirmada, ativação adiada para a retomada — adendo 2026-12-08 do
 * ADR-0088) e ainda não foi validada contra nada: usá-la como referência faria a cor certa cair em
 * `familia_up_desagrupada` (revisão Codex r2).
 */
export function familyIdDeReferencia(
  filhos: ReadonlyArray<{ retirado?: unknown; status?: unknown; family_id?: unknown }>,
): string | null {
  return (filhos.find((f) => !f.retirado && f.status === 'ativo' && f.family_id != null)?.family_id as string | undefined) ?? null;
}

export async function atualizarComposicao(
  portas: PortasComposicao,
  entrada: EntradaComposicao,
): Promise<ResultadoComposicao> {
  const desejados = entrada.skusDesejados;
  const desejadosSet = new Set(desejados);

  const filhos = await portas.listar();
  const naoRetirados = filhos.filter((f) => !f.retirado);

  // ADR-0104 §4: em `somente estoque` a composição do anúncio é INTOCÁVEL — nenhuma cor é
  // pausada por estar ausente da planilha, nenhuma cor nova é criada, `skus_esperados` não é
  // reescrito e `mudando_composicao` não é ligado. O guard entra aqui (não no chamador) para
  // cobrir qualquer caller futuro, mesma decisão do fix de rename de cor do lote #45.
  // Sem ele, o caminho UP divergia do Legacy: `montarVariacoesUpdate` mapeia sobre as variações
  // VIVAS do GET e reenvia a cor omitida intacta, enquanto aqui a composição vinha da planilha —
  // uma cor fora da planilha era PAUSADA no ML durante uma reposição pura de estoque, contra o
  // que o ADR-0089 promete ("não pausa nada automaticamente no ML").
  const soRepor = entrada.somenteEstoque;

  // paraRetirar: filho não-retirado cujo SKU saiu do conjunto desejado.
  // ADR-0200: participante de kit com variação nunca sai por aqui — só pelo Gerenciar kit. Fica intacto e é
  // devolvido em `mantidosKit` para o aviso do lote.
  const ausentes = soRepor ? [] : naoRetirados.filter((f) => !desejadosSet.has(f.sku));
  const mantidosKit = ausentes.filter((f) => entrada.participantes?.has(f.sku)).map((f) => f.sku);
  const paraRetirar = ausentes.filter((f) => !entrada.participantes?.has(f.sku));
  const comMantidos = mantidosKit.length > 0 ? { mantidosKit } : {};

  // Estados de um filho NÃO-retirado que NÃO podem ser reativados/retomados em silêncio: são
  // terminais/administrativos, exigem intervenção manual (a saga de CRIAÇÃO já produz `erro`/
  // `compensacao_pendente`; `remocao_pendente` e `pausado`-não-retirado são administrativos). Só
  // `pendente`/`criado`/`criacao_incerta` são retomáveis (ainda em transição de criação). Reativar
  // cegamente um filho terminal mascararia um erro que o operador precisa resolver primeiro.
  const filhoPorSku = new Map(filhos.map((f) => [f.sku, f]));
  for (const sku of desejados) {
    const f = filhoPorSku.get(sku);
    if (!f || f.retirado) continue;                          // sem filho vivo, ou retirado (readd) → ok
    if (f.status === 'ativo' && f.itemExternoId) continue;   // já ativo → nada a fazer
    if (BLOQUEIO_REATIVACAO.has(f.status) || (f.status === 'pausado' && !f.retirado)) {
      return { tipo: 'erro', codigo: 'filho_em_estado_terminal', sku: f.sku, status: f.status };
    }
  }

  // ADR-0195: em somente-estoque ninguém cria nem retoma filho, então SKU reservado sem item ativo
  // (ou nenhum alvo) não tem para onde ir. Seguir devolveria `sem_mudanca` e a família terminaria
  // `publicado` sem escrita. Falha antes de qualquer PUT, com as reservas intactas. Cor sem linha
  // filha continua ignorada enquanto houver alvo (ADR-0104 §4).
  if (soRepor) {
    const ativo = (sku: string) => {
      const f = filhoPorSku.get(sku);
      return !!f && !f.retirado && f.status === 'ativo' && !!f.itemExternoId;
    };
    const naoProntos = desejados.filter((sku) => {
      const f = filhoPorSku.get(sku);
      return !!f && !f.retirado && !ativo(sku);
    });
    // Cor fora do conjunto com item já no ML e criação não fechada ('criado'): fechar a família como
    // `publicado` a deixaria fora do push de estoque para sempre (incidente 02749572, 12/11/2026).
    for (const f of naoRetirados) {
      if (!desejadosSet.has(f.sku) && f.status === 'criado' && f.itemExternoId) naoProntos.push(f.sku);
    }
    if (naoProntos.length > 0) return { tipo: 'erro', codigo: 'reposicao_sem_item', skus: naoProntos };
    if (desejados.length > 0 && !desejados.some(ativo)) {
      return { tipo: 'erro', codigo: 'reposicao_sem_item', skus: desejados };
    }
  }

  // paraAdicionar: SKU desejado sem um filho não-retirado JÁ ATIVO. Usar 'ativo' (não só "tem id")
  // garante retomada: uma cor deixada em 'criado'/'criacao_incerta' por crash é reprocessada.
  const jaAtivos = new Set(naoRetirados.filter((f) => f.status === 'ativo' && f.itemExternoId).map((f) => f.sku));
  const paraAdicionar = soRepor ? [] : desejados.filter((sku) => !jaAtivos.has(sku));

  // ADR-0200: criar ou reativar item de SKU participante publicaria o saldo do snapshot fora da saga.
  const participantesNovos = paraAdicionar.filter((sku) => entrada.participantes?.has(sku));
  if (participantesNovos.length > 0) {
    const e = new Error(
      `${participantesNovos.join(', ')} participa(m) de kit com variação: criar ou reativar o anúncio dessa cor `
      + 'por aqui publicaria saldo fora da transferência do kit. Nada foi enviado ao Mercado Livre. (400)',
    ) as Error & { status?: number };
    e.status = 400;
    throw e;
  }

  // ADR-0223: logística de todo item conhecido antes de qualquer criação, ativação, pausa ou PUT. Cor retirada
  // que volta (readd) também entra: ativá-la mexeria no status do item.
  const idsConhecidos = filhos
    .filter((f) => f.itemExternoId && (!f.retirado || desejadosSet.has(f.sku)))
    .map((f) => f.itemExternoId!);
  const apagados = new Set<string>();
  const logisticas = idsConhecidos.length > 0 ? await portas.lerLogisticas(idsConhecidos, apagados) : {};
  const ilegiveis = idsConhecidos.filter((id) => logisticas[id] === undefined || logisticas[id] === 'erro');
  // Mudança de composição: validação conjunta, nada é alterado com qualquer leitura ilegível. Reposição pura: a falha
  // fica isolada no alvo ilegível (sem escrita nele), os irmãos legíveis seguem (ADR-0223 §1 UP).
  const mudaComposicao = paraRetirar.length > 0 || paraAdicionar.length > 0;
  if (mudaComposicao && ilegiveis.length > 0) throw erroLeituraLogistica(ilegiveis, apagados);
  const ehFullFilho = (sku: string): boolean => {
    const id = filhoPorSku.get(sku)?.itemExternoId;
    return !!id && ehFull(logisticas[id]);
  };
  // Retirar pausa o item; readd/retomada o ativa. Nenhum dos dois vale para Full (ADR-0223).
  if (paraRetirar.some((f) => ehFullFilho(f.sku)) || paraAdicionar.some(ehFullFilho)) {
    throw erroComStatus(`${MSG_FULL_OPERADOR} (400)`, 400);
  }

  if (paraRetirar.length === 0 && paraAdicionar.length === 0) {
    const rep = await reposicao(portas, entrada, desejadosSet, logisticas, new Set(ilegiveis), apagados);
    return { tipo: 'sem_mudanca', ...rep, ...comMantidos };
  }

  // 1. persistir o novo conjunto + ligar o marcador transitório ANTES de qualquer chamada remota.
  // `mantidosKit` fica fora de skus_esperados de propósito: a retomada (convergência) exige dado fonte de todo
  // esperado, e o participante ausente não tem. Ela não o retira porque recalcula os participantes da raiz.
  await portas.iniciarComposicao(desejados);

  const acharFilho = (sku: string) => filhos.find((f) => f.sku === sku);

  // Erro remoto TERMINAL (item errado / seller divergente, ou family_id divergente): isola a cor em
  // `erro` + limpa a flag + para. Espelha `estado_remoto_inesperado`/`familia_up_desagrupada` da saga
  // de criação (nunca retry cego). NÃO pausa as cores vivas (família já publicada).
  const erroRemotoInesperado = async (
    sku: string,
    codigo: 'estado_remoto_inesperado' | 'familia_up_desagrupada' = 'estado_remoto_inesperado',
  ): Promise<ResultadoComposicao> => {
    await portas.salvarStatus(sku, 'erro');
    await portas.limparComposicao();
    return { tipo: 'erro', codigo };
  };

  const criadas: string[] = [];       // cores GENUINAMENTE novas nesta chamada (não readd) — Fix 5.
  const familyIdsVistos = new Set<string>(); // Fix 6: sem referência viva, exigir 1 family_id entre as novas.

  // Valida um family_id confirmado contra a referência (viva, ou entre as próprias novas desta
  // chamada — Fix 6) e isola a cor em erro terminal se divergir. Chamado nas DUAS confirmações
  // (pré e pós-ativação, revisão v3): o GET pós-ativar() pode devolver um family_id diferente do
  // pré-ativação (reagrupamento no meio) e isso NÃO pode passar batido.
  const validarFamilyId = (sku: string, familyId: string): Promise<ResultadoComposicao> | null => {
    if (entrada.familyIdEsperado != null) {
      if (familyId !== entrada.familyIdEsperado) return erroRemotoInesperado(sku, 'familia_up_desagrupada');
    } else {
      familyIdsVistos.add(familyId);
      if (familyIdsVistos.size > 1) return erroRemotoInesperado(sku, 'familia_up_desagrupada');
    }
    return null;
  };

  // 2-3. adicionar cada cor (nova genuína ou readicionada) → item ativo confirmado.
  // Confirmação transiente (family_id ainda não computado, GET falhou, ativação não refletida)
  // NÃO interrompe o laço: a cor fica pendente e as próximas seguem sendo CRIADAS e confirmadas
  // (incidente 2026-12-08 — o ML leva ~2 min por item para computar o family_id; parar na 1ª cor
  // criava uma cor por janela de lag e esgotava o orçamento de retry). Depois de uma pendente,
  // nenhuma cor é ATIVADA nesta execução (revisão Codex r1): sem referência viva, a 1ª confirmada
  // viraria a referência às cegas; e as novas fecham juntas na execução final, entrando em
  // `criadas` (opt-in de catálogo). Erros terminais continuam parando na hora.
  let pendentes = 0;
  for (const sku of paraAdicionar) {
    const existente = acharFilho(sku);
    const readd = !!existente && existente.retirado && !!existente.itemExternoId;
    let itemId: string | null = existente?.itemExternoId ?? null;

    if (!readd && !itemId) {
      // cor genuinamente nova: reservar → criacao_incerta ANTES do POST → buscarPorSku → adotar/criar.
      await portas.reservar(sku);
      await portas.salvarStatus(sku, 'criacao_incerta');
      const busca = await portas.buscarPorSku(sku);
      if (busca.tipo === 'ambiguo' || busca.tipo === 'truncado') {
        await portas.salvarStatus(sku, 'erro');
        await portas.limparComposicao();
        return { tipo: 'erro', codigo: 'busca_ambigua' };
      }
      if (busca.tipo === 'um') {
        // ADR-0223: item achado por SKU é lido ANTES da pausa de staging; Full nunca é pausado.
        const lida = (await portas.lerLogisticas([busca.itemExternoId], apagados))[busca.itemExternoId];
        if (lida === undefined || lida === 'erro') throw erroLeituraLogistica([busca.itemExternoId], apagados);
        if (ehFull(lida)) throw erroComStatus(`${MSG_FULL_OPERADOR} (400)`, 400);
        logisticas[busca.itemExternoId] = lida;
      }
      itemId = busca.tipo === 'um' ? busca.itemExternoId : (await portas.criarPlano(sku)).itemExternoId;
      await portas.salvarCriado(sku, itemId);   // tira de criacao_incerta (status=criado + id)
      await portas.pausar(itemId);              // staging (ML cria ativo por padrão)
    }
    // Revisão v3 (Codex): `criadas` precisa contar TODA cor não-readd, mesmo se o POST aconteceu
    // numa tentativa ANTERIOR (crash antes de confirmar/ativar) — senão uma cor nunca vinculada ao
    // catálogo nunca dispara o opt-in se a 1ª tentativa não fechar (base do reenfileirar catálogo).
    if (!readd) criadas.push(sku);

    // Sem referência viva e com uma cor anterior pendente, não há contra o que validar: a cor fica
    // só criada/pausada e é confirmada na retomada, quando a 1ª confirmada vira a referência
    // (revisão Codex r3 — senão uma cor de outro agrupamento derrubava as certas).
    if (pendentes > 0 && entrada.familyIdEsperado == null) { pendentes++; continue; }

    // confirmar family_id ANTES de ativar (readd/criado estão pausados aqui).
    const conf = await portas.confirmar(itemId!);
    if (conf.inesperado) return erroRemotoInesperado(sku); // GET ok mas item errado → terminal.
    if (!conf.ok) { pendentes++; continue; }   // GET falhou / family_id ainda não computado → transiente.
    const erroFamilyId = await validarFamilyId(sku, conf.familyId!);
    if (erroFamilyId) return erroFamilyId;
    await portas.salvarConfirmacao(sku, {
      familyId: conf.familyId!, userProductId: conf.userProductId, permalink: conf.permalink,
    });
    if (pendentes > 0) { pendentes++; continue; }   // criada e confirmada; ativa na retomada.

    await portas.ativar(itemId!);
    const confAtivo = await portas.confirmar(itemId!);
    if (confAtivo.inesperado) return erroRemotoInesperado(sku);
    // Revalida o family_id da confirmação PÓS-ativação (revisão v3): o ML pode reagrupar entre as
    // duas chamadas de GET; nunca ativar/marcar a cor sem confirmar que o agrupamento se manteve.
    // Antes do teste de status (revisão Codex r1 #3): divergência é terminal mesmo se o GET ainda
    // não mostra `active`.
    if (confAtivo.ok) {
      const erroFamilyIdPosAtivacao = await validarFamilyId(sku, confAtivo.familyId!);
      if (erroFamilyIdPosAtivacao) return erroFamilyIdPosAtivacao;
    }
    if (!confAtivo.ok || confAtivo.status !== 'active') { pendentes++; continue; }
    await portas.marcarAtivo(sku);   // status=ativo, retirado=false (limpa readd)
  }

  // Retirada só depois que TODAS as adições fecham (mesma ordem de antes): a flag persiste e o
  // retry retoma — as cores já ativas saem de paraAdicionar, as criadas reusam o item (sem POST).
  if (pendentes > 0) return { tipo: 'incompleto' };

  // 2-3. retirar cada cor: pausar + confirmar pausado.
  const retiradosConfirmados: string[] = [];
  for (const f of paraRetirar) {
    if (!f.itemExternoId) { retiradosConfirmados.push(f.sku); continue; }  // nunca subiu → só marca.
    await portas.pausar(f.itemExternoId);
    const conf = await portas.confirmar(f.itemExternoId);
    if (conf.inesperado) return erroRemotoInesperado(f.sku); // item errado ao pausar → terminal.
    if (!conf.ok || conf.status !== 'paused') return { tipo: 'incompleto' };
    retiradosConfirmados.push(f.sku);
  }

  // 4. concluir: retirado=true (só após pausa confirmada) e limpar mudando_composicao.
  for (const sku of retiradosConfirmados) await portas.marcarRetirado(sku);
  await portas.limparComposicao();

  const rep = await reposicao(portas, entrada, desejadosSet, logisticas);
  return { tipo: 'concluido', criadas, ...rep, ...comMantidos };
}
