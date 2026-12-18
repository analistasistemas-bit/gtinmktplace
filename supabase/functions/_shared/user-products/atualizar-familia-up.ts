// ADR-0088 Fase 2 — UPDATE de uma família User Products (N itens filhos, um por cor). Orquestra a
// mini-saga de composição (atualizar-composicao.ts): monta as portas reais (Supabase + API do ML),
// roda a saga e mapeia o desfecho para a persistência (familias/raiz). Chamado por
// update-familia-ml/processar.ts quando a família tem linhas em `anuncios_externos_itens`.
//
// UPDATE UP é 100% GET-ao-vivo (não usa o cache de formato, ADR §"UPDATE permanece 100% GET"):
// a detecção de UP é a existência das linhas filhas; o family_id/status vêm por GET.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { recusaDefinitiva } from '../canais/mapeamento.ts';
import { gravarAposEscrita } from '../publicacao/prazo.ts';
import type { AtributoItem, ChannelConnector, ContextoCanal, FaixaAtacado } from '../canais/contrato.ts';
import type { ConexaoCanal } from '../canais/conexao.ts';
import { montarPayloadItem } from '../ml/publicar.ts';
import { criarClienteReajusteML } from '../operacoes/reajuste/ml.ts';
import { aplicarAtacadoPorItem, type ItemAtacado } from './atacado-por-item.ts';
import { buscarItemPorSku, buscarItemUP, type FetchLike } from '../ml/buscar-item.ts';
import { criarItemML, atualizarSecaoCores } from '../ml/criar-item.ts';
import { atualizarSecaoTamanhos, tamanhosDaGradeCopy } from '../ai/copywriter-prompt.ts';
import { atualizarStatusML, atualizarItemPlanoML } from '../ml/atualizar-item.ts';
import { lerSchemaAtributos } from '../categoria/schema.ts';
import { enfileirarVinculacaoCatalogo } from '../queue.ts';
import { decidirRetryTransitorio } from '../publicacao/retry.ts';
import { ehCorIndefinida } from '../cor/indefinida.ts';
import { resolverCorValueId } from '../cor/value-id.ts';
import { lerLogisticasML } from '../ml/logisticas.ts';
import { AVISO_ESTOQUE_FULL } from '../ml/full.ts';
import { atributosDeFicha, mesclarAtributos } from './atributos-irmao.ts';
import { forcarMarcaDoProduto } from '../categoria/marca-org.ts';
import { notificarCategoria } from '../notificacoes/config.ts';
import type { ItemConfirmar } from '../confirmacao/registrar.ts';
import { garantirChart, GENDER_VALUE, type ChartResolvido, type ChartSemGuia, type Genero } from '../ml/size-chart.ts';
import { gradeDaFamilia } from '../produto/tipos-produto-valores.ts';
import { kitLigado, skusParticipantes } from '../kit-variacao/politica.ts';
import { lerPrecoBaseVivo } from '../preco/preco-base-vivo.ts';
import {
  atualizarComposicao, type PortasComposicao, type FilhoComp, type ConfirmacaoComp, type ResultadoComposicao, familyIdDeReferencia } from './atualizar-composicao.ts';

const ITENS = 'anuncios_externos_itens';
const RAIZ = 'anuncios_externos';

export interface VariacaoUP {
  codigo: string; cor: string | null; estoque: number;
  preco_publicacao: number | string | null; gtin: string | null;
  imagem_path: string | null; ml_picture_id: string | null;
  altura_cm?: number | string | null; largura_cm?: number | string | null;
  comprimento_cm?: number | string | null; peso_gramas?: number | string | null;
  /** ADR-0078 F2 — config POR VARIAÇÃO (null = herda a família). ADR-0160 (I7): o caminho UP não
   *  sabe aplicá-las por cor, então a presença delas recusa o atacado em vez de ignorá-las. */
  exibir_com_desconto?: boolean | null;
  desconto_pct?: number | string | null;
  atacado?: unknown;
  /** ADR-0166. null/ausente = sem eixo de tamanho (INV-1). */
  tamanho?: string | null;
  /** ADR-0129 adendo 18/12: preço fixado na Revisão vale sobre o preço base vivo das irmãs. */
  preco_editado_pelo_operador?: boolean | null;
}

export interface RaizUP { id: string; titulo: string | null; criado_em?: string | null }

export interface AtualizarFamiliaUPArgs {
  admin: SupabaseClient;
  conn: ChannelConnector;
  ctx: ContextoCanal;
  conexao: ConexaoCanal;
  familia: {
    id: string; org_id: string; codigo_pai: string;
    categoria_ml_id: string | null; descricao_ml: string | null; atributos_ml?: unknown;
    capa_ml_picture_id: string | null; capa2_ml_picture_id: string | null; capa3_ml_picture_id: string | null;
    atacado?: unknown; atacado_status?: string | null;
    genero?: string | null;
    /** ADR-0216: presente = Modelo como termos de busca (pós-ADR); sem a ficha do irmão a cor nova não sai. */
    modelo_busca?: unknown;
    /** ADR-0182 D2. null = família legada (inferência só Letras/Calçado). */
    grade_tamanho?: string | null;
    /** ADR-0200: embed `EMBED_MODULOS` da leitura da família; ausente = módulo desligado. */
    organizations?: { modulos_habilitados: string[] | null } | null;
    /** ADR-0129 adendo 18/12: `novas` = cores que este lote manual adiciona (gravado pelas edges). */
    mudanca_estrutural?: unknown;
  };
  raiz: RaizUP;
  variacoes: VariacaoUP[];
  somenteEstoque: boolean;
  /** ADR-0186 — org com marca própria: BRAND/MANUFACTURER = marca da org na cor nova e na reposição.
   *  Obrigatório: chamador que esquecer herdaria o fornecedor do irmão (reconciliação). */
  marcaProduto: string | null;
  /**
   * ADR-0160 (I10) — fluxo "Adicionar variação" (ADR-0129): só a cor NOVA vai ao ML; as cores já
   * publicadas ficam intocadas.
   *
   * Distinto de `somenteEstoque`, e por isso um parâmetro separado: `somenteEstoque` também proíbe
   * mudar a composição (ADR-0104 §4), enquanto aqui adicionar cor é justamente o objetivo — o que
   * se preserva é o PREÇO (e os atributos) das irmãs.
   *
   * Sem isto, o caminho UP rodava com `somenteEstoque=false` e a reposição empurrava preço a todas
   * as cores vivas. Como o lote manual nasce por cópia e o `process-familia` recalcula
   * `preco_publicacao` das não-pinadas, um preço nunca revisado ia parar nas irmãs — num fluxo que
   * promete mexer só na cor nova.
   */
  preservarPublicadas?: boolean;
  /** Trava da oferta (emenda ADR-0196): SKUs cujo preço o reconciliador recusou. Ficam com o preço vivo em qualquer
   *  status; `preservarPublicadas` só cobre filhos já ativos. */
  semPrecoPara?: string[];
  /** Nº de tentativas do QStash (orçamento de retry do desfecho `incompleto`, Fix 4b). */
  tentativas: number;
  /** Reconciliador de convergência: converge pro `skus_esperados` JÁ GRAVADO na raiz (o snapshot
   *  da mudança de composição interrompida) em vez de `variacoes.map(codigo)` — o UPDATE comum
   *  nunca precisa disso (variacoes já É o desejado atual). Sem override, comportamento intacto. */
  skusDesejadosOverride?: string[];
  /** Injetável em teste; produção usa a saga real. */
  /** Injetável em teste; produção usa `garantirChart`. */
  garantirChartFn?: typeof garantirChart;
  /** Injetável em teste; produção usa `lerPrecoBaseVivo`. */
  lerPrecoBaseVivoFn?: typeof lerPrecoBaseVivo;
  executarSaga?: (portas: PortasComposicao, entrada: Parameters<typeof atualizarComposicao>[1]) => Promise<ResultadoComposicao>;
  now?: () => string;
  /** Incidente 17/12/2026: prazo interno do worker. `true` antes da 1ª escrita no ML = nada saiu, devolve retry. */
  prazoEstourado?: () => boolean;
  /** Incidente 17/12/2026: ainda há tempo para tentar gravar no banco antes do corte da edge (150 s). */
  podeGravar?: () => boolean;
  /** Injetável em teste: pausa entre as repetições de `gravarAposEscrita`. */
  esperar?: (ms: number) => Promise<void>;
}

export type ResultadoAtualizarUP =
  // enviados: ADR-0195, para a conferência. semStatus: `publicado` não gravou (sem tempo/banco fora) — o chamador
  // responde já, sem mais consultas, para a edge não morrer com a família `publicando` (a QStash repetiria a saga).
  | { estado: 'ok'; adicionadas: number; enviados?: ItemConfirmar[]; semStatus?: true }
  // enviados em retry/erro (ADR-0223): irmãos escritos antes de um filho ilegível — a conferência não os perde.
  | { estado: 'retry'; mensagem: string; enviados?: ItemConfirmar[] }
  // semItem: ADR-0195, cores sem anúncio. semStatus: escreveu no ML e o `erro` não gravou — o chamador responde já.
  | { estado: 'erro'; mensagem: string; semItem?: number; enviados?: ItemConfirmar[]; semStatus?: true };

const num = (v: number | string | null | undefined): number | null =>
  v == null ? null : Number(v);

export async function atualizarFamiliaUP(args: AtualizarFamiliaUPArgs): Promise<ResultadoAtualizarUP> {
  const { admin, conn, ctx, conexao, familia, raiz, variacoes, somenteEstoque } = args;
  // Tipo obrigatório barra chamador de produção (check:functions); o default só cobre fixture de teste.
  const marcaProduto = args.marcaProduto ?? null;
  // ADR-0186: a herança do irmão (abaixo) daria o fornecedor de volta — a marca da org vence.
  const atributosFamiliaMl = Array.isArray(familia.atributos_ml)
    ? forcarMarcaDoProduto(familia.atributos_ml as AtributoItem[], marcaProduto)
    : familia.atributos_ml;
  const executarSaga = args.executarSaga ?? atualizarComposicao;
  const now = args.now ?? (() => new Date().toISOString());
  const rootId = raiz.id;
  const familyName = raiz.titulo ?? '';
  // Fix 1: se a composição chegou a ligar mudando_composicao, qualquer exceção posterior (rede/
  // Supabase/etc.) precisa limpar a flag antes de propagar — senão o gate do caso 0 da agregação
  // esconde o erro pra sempre (família presa em `publicando`).
  let composicaoIniciada = false;

  const skusDesejados = args.skusDesejadosOverride ?? variacoes.map((v) => v.codigo);
  const estoquePorSku: Record<string, number> = {};
  for (const v of variacoes) estoquePorSku[v.codigo] = v.estoque;
  // ADR-0200: quantidade de SKU de kit com variação só a saga escreve. Vale também para a convergência,
  // que chega aqui. Falha de leitura lança antes de qualquer escrita no ML.
  // Task 7: também os SKUs já na raiz — participante que sumiu da planilha não é retirado (atualizarComposicao).
  const ligadoKit = kitLigado(familia);
  let skusDaRaiz: string[] = [];
  if (ligadoKit) {
    const { data, error } = await admin.from(ITENS).select('sku').eq('anuncio_externo_id', raiz.id);
    if (error) throw new Error(`${ITENS} (SKUs da raiz): ${error.message}`);
    skusDaRaiz = ((data ?? []) as Array<{ sku: string }>).map((r) => r.sku);
  }
  const participantes = await skusParticipantes(
    admin, familia.org_id, [...new Set([...skusDesejados, ...skusDaRaiz])], ligadoKit,
  );
  // ADR-0160: preço POR SKU. Antes daqui saía `variacoes.find(v => v.preco_publicacao != null)` —
  // o primeiro preço não-nulo virava "o preço da família" e era empurrado a todos os itens irmãos,
  // achatando qualquer diferenciação. Sob User Products cada cor é um item ML próprio: preço
  // uniforme nunca foi exigência do canal neste caminho.
  const precoPorSku: Record<string, number | null> = {};
  for (const v of variacoes) {
    precoPorSku[v.codigo] = v.preco_publicacao != null ? Number(v.preco_publicacao) : null;
  }
  // I7: cores cujo ATACADO difere do da família (ADR-0078 F2 grava config por variação quando os
  // preços divergem). O caminho UP só sabe aplicar a config família-level — honrar metade seria
  // publicar dinheiro diferente do configurado.
  //
  // Divergência é valor DIFERENTE, não "coluna preenchida". `ConfigGruposPreco` grava `[]` explícito
  // ao desmarcar o atacado (null ali significaria "herdar", que dispara LOUD no publish do split).
  // Com um teste de `!= null`, qualquer família que um dia passou por aquele editor ficaria com o
  // atacado recusado PARA SEMPRE ao migrar para UP — e sem saída, porque a UI esconde o editor de
  // faixas sob UP.
  const faixasCanonicas = (v: unknown): string => {
    if (!Array.isArray(v)) return '';
    return [...v as Array<{ min_unidades?: number; desconto_pct?: number }>]
      .map((f) => `${Number(f?.min_unidades ?? 0)}:${Number(f?.desconto_pct ?? 0)}`)
      .sort()
      .join('|');
  };
  const atacadoDaFamilia = faixasCanonicas(familia.atacado);
  const configPorCor = variacoes
    .filter((v) => v.atacado != null && faixasCanonicas(v.atacado) !== atacadoDaFamilia)
    .map((v) => v.codigo);

  // family_id esperado: das cores vivas (não-retiradas) já confirmadas — valida a cor nova.
  const { data: filhosRaw, error: filhosErr } = await admin.from(ITENS)
    .select('sku, status, retirado, item_externo_id, family_id').eq('anuncio_externo_id', rootId);
  // Lista vazia por falha esvaziaria `jaAtivos` (preço iria a todas as irmãs no Adicionar variação). Antes de
  // qualquer escrita: lança e o worker retenta.
  if (filhosErr) throw new Error(`${ITENS} (filhos da raiz): ${filhosErr.message}`);
  const filhos = (filhosRaw ?? []) as Array<Record<string, unknown>>;
  const familyIdEsperado = familyIdDeReferencia(filhos);
  const jaAtivos = new Set(filhos.filter((f) => !f.retirado && f.status === 'ativo' && f.item_externo_id).map((f) => f.sku as string));
  const adicionadas = skusDesejados.filter((sku) => !jaAtivos.has(sku)).length;

  // ADR-0160 (I10): no fluxo "Adicionar variação", as cores JÁ ativas viram no-op de preço — `null`
  // preserva o preço vivo de cada item. A cor nova mantém o seu, que é o ponto do fluxo. Só as
  // ativas: uma cor readicionada (retirada voltando) precisa do preço para reentrar precificada.
  // Adendo 18/12 (Codex r2 #3): sem estoque só as irmãs já no ar ANTES deste lote. Cor do lote (`novas`) ativada numa
  // tentativa que terminou `incompleto` ainda recebe o estoque na retomada; o preço dela fica o vivo (Codex r3 #2: já
  // nasceu com a base, e repreçar ativa pularia a trava da oferta).
  const doLote = new Set(((familia as { mudanca_estrutural?: { novas?: unknown } | null }).mudanca_estrutural?.novas as string[] | undefined) ?? []);
  const intocadas = new Set([...jaAtivos].filter((sku) => !doLote.has(sku)));
  if (args.preservarPublicadas) {
    for (const sku of jaAtivos) precoPorSku[sku] = null;
  }
  // "Somente estoque" não cria cor nem envia preço: nada a ler (Fable r4 #2).
  if (args.preservarPublicadas && !somenteEstoque) {
    // Adendo 18/12: a cor que entra (nova ou readicionada) nasce com o preço BASE vivo das irmãs, não com o local —
    // anúncio migrado para UP sem vínculo local fazia as edges caírem no `preco_publicacao` defasado (incidente
    // 12/11). Preço fixado na Revisão vale. Sem leitura: nada é enviado.
    const entram = variacoes.filter((v) => skusDesejados.includes(v.codigo) && !jaAtivos.has(v.codigo) && !v.preco_editado_pelo_operador);
    const idsIrmas = filhos.filter((f) => intocadas.has(f.sku as string)).map((f) => f.item_externo_id as string);
    if (entram.length > 0 && idsIrmas.length > 0) {
      // Token que não renova conta como leitura nula: cai no orçamento abaixo (Codex r3 #4).
      const token = await Promise.resolve().then(() => ctx.getToken()).catch((e) => { console.error('preco-base-vivo: token', e); return null; });
      const base = token ? await (args.lerPrecoBaseVivoFn ?? lerPrecoBaseVivo)(token, idsIrmas) : null;
      if (base == null) {
        // Codex r1 #3 / r2 #2: retry dentro do orçamento; esgotado, encerra como o `incompleto` esgotado (limpa a
        // composição, se aberta, e grava erro) — senão o reconciliador reivindicaria a raiz para sempre.
        const m = 'Não foi possível ler o preço das cores já no anúncio no Mercado Livre; nada foi enviado.';
        if (decidirRetryTransitorio({ retentavel: true }, args.tentativas) === 'retentar') return { estado: 'retry', mensagem: m };
        const { error: errLimpar } = await admin.from(RAIZ)
          .update({ mudando_composicao: false, reconciliacao_tentativas: 0, mudando_composicao_familia_id: null }).eq('id', rootId)
          .then((r: { error: { message: string } | null }) => r, (err: unknown) => ({ error: { message: String(err) } }));
        if (errLimpar) console.error(`limpar mudando_composicao (preço vivo ilegível) falhou (${rootId}):`, errLimpar.message);
        await admin.from('familias').update({ status: 'erro', erro_mensagem: m }).eq('id', familia.id);
        return { estado: 'erro', mensagem: m };
      }
      for (const v of entram) precoPorSku[v.codigo] = base;
    }
  }
  const semPrecoPara = new Set(args.semPrecoPara);
  for (const sku of semPrecoPara) precoPorSku[sku] = null;

  // aceitaEmptyGtin: lido do schema da categoria (como o CREATE/publish faz) p/ a cor nova.
  // `valoresCor` sai do MESMO schema: a cor nova precisa nascer com o `value_id` do dicionário
  // igual às irmãs criadas pelo publish (incidente 2026-09-20), senão entra na família com o nome
  // reescrito pelo ML e fora dos filtros de cor.
  let aceitaEmptyGtin: boolean | undefined;
  let valoresCor: { id: string; nome: string }[] = [];
  if (familia.categoria_ml_id) {
    try {
      const schema = await lerSchemaAtributos(await ctx.getToken(), familia.categoria_ml_id);
      if (schema.length) aceitaEmptyGtin = schema.some((s) => s.id === 'EMPTY_GTIN_REASON');
      valoresCor = schema.find((s) => s.id === 'COLOR')?.valores ?? [];
    } catch { /* fallback hard-coded do montarPayloadItem */ }
  }

  const criadoEm = raiz.criado_em ?? null;
  const desdeMs = criadoEm ? Date.parse(criadoEm) - 60 * 60 * 1000 : Date.now() - 24 * 60 * 60 * 1000;
  const fetchLike: FetchLike = (url, init) => fetch(url, init as RequestInit) as unknown as ReturnType<FetchLike>;

  const BUCKET = 'imagens';
  const signed = async (path: string): Promise<string> => {
    const { data, error } = await admin.storage.from(BUCKET).createSignedUrl(path, 60 * 60 * 2);
    if (error || !data) throw new Error(`Signed URL falhou para ${path}`);
    return data.signedUrl;
  };

  const varPorSku = new Map(variacoes.map((v) => [v.codigo, v]));

  // Ficha do irmão (ADR-0088 / incidente do lote 54): a cor nova precisa nascer com os MESMOS
  // atributos de identidade dos itens que já estão na família, senão o ML abre uma família nova e
  // o guard de `family_id` divergente trava o UPDATE inteiro. Ver `atributos-irmao.ts` para o que
  // é copiado e por que dimensões ficam de fora. Um GET por execução, memoizado; se falhar, segue
  // com `atributos_ml` (o comportamento anterior) em vez de derrubar o UPDATE.
  // Ficha CRUA (com `value_id`), memoizada: um único GET serve os dois consumidores — a herança
  // de identidade da cor nova (`atributosDeFicha`) e o diff de atributos da reposição (ADR-0157).
  // `undefined` = ainda não lida; `null` = leitura falhou ou não há irmão de quem ler.
  let fichaCrua: unknown | undefined;
  // family_name do irmão como está NO ML: na criação o ML pode normalizá-lo (incidente 19/10/2026,
  // MLB7845606234 — colapsou espaço duplo e tirou a cor: "…Mauricinho  Preto" → "…Mauricinho").
  // A cor nova com o título cru da raiz abria family_id novo. Vem no mesmo GET da ficha.
  let familyNameVivo: string | null = null;
  let fichaIrmaoFalhou = false;
  const lerFichaCrua = async (): Promise<unknown> => {
    if (fichaCrua !== undefined) return fichaCrua;
    const irmao = filhos.find((f) => !f.retirado && f.status === 'ativo' && f.item_externo_id);
    if (!irmao) return (fichaCrua = null);
    try {
      const url = `https://api.mercadolibre.com/items/${encodeURIComponent(String(irmao.item_externo_id))}?attributes=attributes,family_name`;
      const resp = await fetchLike(url, { headers: { Authorization: `Bearer ${await ctx.getToken()}` } });
      if (!resp.ok) throw new Error(`GET item irmão ${resp.status}`);
      const j = await resp.json() as { attributes?: unknown; family_name?: unknown };
      fichaCrua = j.attributes ?? null;
      familyNameVivo = typeof j.family_name === 'string' && j.family_name ? j.family_name : null;
    } catch (e) {
      console.error('ficha_irmao_falhou', String(irmao.item_externo_id), String(e));
      fichaCrua = null;
      fichaIrmaoFalhou = true;
    }
    return fichaCrua;
  };
  // Nome com que a cor nova é criada e buscada por SKU: o vivo do irmão; sem ele, o da raiz.
  const familyNameDaCorNova = async (): Promise<string> => {
    await lerFichaCrua();
    return familyNameVivo ?? familyName;
  };
  // ADR-0186: a marca da org é imposta na ficha CRUA, enquanto o nome ainda está lá — irmão que já
  // tem a marca da org mantém o value_id (identidade da família); o que tem o fornecedor é trocado.
  // A ficha crua em si segue intocada: é a referência do delta da reposição (ADR-0157).
  const lerFichaDoIrmao = async (): Promise<ReturnType<typeof atributosDeFicha>> => {
    const cru = await lerFichaCrua();
    return atributosDeFicha(Array.isArray(cru) ? forcarMarcaDoProduto(cru as AtributoItem[], marcaProduto) : cru);
  };

  const familiaInput = {
    titulo_ml: familyName, descricao_ml: familia.descricao_ml,
    categoria_ml_id: familia.categoria_ml_id, atributos_ml: familia.atributos_ml,
  };
  // ADR-0166 2026-09-24c: SKU novo de grade precisa do chart ANTES do payload. Resolvido uma vez
  // por execução (SIZE_GRID_ID é o mesmo para a família inteira). O chart nasce com o superset de
  // tamanhos (ADR-0167 D2), então isto é cache hit. Tamanho fora do chart em cache (superset
  // ampliado, ex.: GGG): garantirChart cria chart novo e substitui o cache (ADR-0167 D4); fora do
  // superset atual, falha alto.
  // ADR-0182 D7: CLOTHING_LOT_SIZE é por SKU — o do irmão/atributos_ml nunca vaza pro SKU novo.
  const IDS_TAMANHO = new Set(['SIZE', 'SIZE_GRID_ID', 'SIZE_GRID_ROW_ID', 'CLOTHING_LOT_SIZE']);
  // Mesma regra do CREATE (publicar-familia-up.ts IDS_SUBSTITUIDOS) para todo atributo
  // família-level que sai daqui com grade: SIZE* é por SKU, GENDER vem de familias.genero (o da
  // IA/irmão pode divergir — Codex #2). Sem gênero não há fonte de verdade: GENDER não vai.
  const comGeneroDaFamilia = <T extends { id?: string }>(attrs: T[]): Array<T | { id: string; value_id: string }> => [
    ...attrs.filter((a) => !a.id || (!IDS_TAMANHO.has(a.id) && a.id !== 'GENDER')),
    ...(familia.genero ? [{ id: 'GENDER', value_id: GENDER_VALUE[familia.genero as Genero].id }] : []),
  ];
  const temTamanho = variacoes.some((v) => !!v.tamanho?.trim());
  let chartPromessa: Promise<ChartResolvido | ChartSemGuia | null> | null = null;
  const resolverChart = (): Promise<ChartResolvido | ChartSemGuia | null> => (chartPromessa ??= (async () => {
    const tamanhos = [...new Set(variacoes.map((v) => v.tamanho?.trim()).filter((t): t is string => !!t))];
    if (tamanhos.length === 0) return null;
    // 400: erro de cadastro determinístico — sem status, `decidirRetryPorErro` o retentaria como
    // transitório, ocupando a fila serial da org à toa (mesmo padrão de update-familia-ml).
    const definitivo = (m: string) => Object.assign(new Error(m), { status: 400 });
    if (!familia.genero) {
      throw definitivo(`Família ${familia.id}: SKU com tamanho mas familias.genero ausente — o ML exige GENDER com o guia de tamanhos (ADR-0167 D6).`);
    }
    if (!familia.categoria_ml_id) throw definitivo(`Família ${familia.id}: sem categoria_ml_id para resolver o guia de tamanhos.`);
    // ADR-0182 D2: mesma regra do CREATE (publicar-familia-up.ts).
    const grade = gradeDaFamilia(familia.grade_tamanho ?? null, tamanhos);
    if (!grade) {
      throw definitivo(`Família ${familia.id}: tamanhos ${tamanhos.join(', ')} sem grade de tamanho definida (familias.grade_tamanho) — recadastre o produto escolhendo a grade.`);
    }
    return (args.garantirChartFn ?? garantirChart)(
      admin, await ctx.getToken(), conexao.id, familia.categoria_ml_id, familia.genero as Genero, tamanhos, grade,
    );
  })());

  // Incidente 17/12/2026 (rodada 3): a 1ª escrita no ML desta mensagem (criar, ativar, pausar ou repor) é o ponto sem
  // volta. Antes dela, prazo estourado = 503 (retry, nada enviado); depois, exceção vira `erro` (abaixo), nunca retry —
  // a reentrega repetiria o estoque absoluto. Só a recusa respondida (4xx fora 408, inclusive 429) não conta.
  let escreveuNoML = false;
  // Itens que receberam (ou podem ter recebido) o PUT de reposição nesta execução — base do "ficou sem atualizar".
  const repostos = new Set<string>();
  const esperar = args.esperar ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const faltaram = () => filhos
    .filter((f) => !f.retirado && f.item_externo_id && skusDesejados.includes(f.sku as string)
      && !repostos.has(f.item_externo_id as string))
    .map((f) => f.item_externo_id as string);
  // 429 respondido = recusa (nada escrito): espera o Retry-After (2 a 5 s; sem ele, 3 s) e repete só este envio.
  const pausa429 = (e: unknown): number => {
    const ra = Number((e as { retryAfter?: unknown }).retryAfter);
    return Math.min(5, Math.max(2, Number.isFinite(ra) && ra > 0 ? ra : 3)) * 1000;
  };
  /** Toda escrita da saga no ML. Ordem: token (1 leitura por mensagem, `ctx` do worker), prazo, envio. */
  const enviarAoML = async <T>(envio: (token: string) => Promise<T>, itemRepor?: string): Promise<T> => {
    for (;;) {
      const token = await ctx.getToken();
      if (args.prazoEstourado?.()) {
        if (!escreveuNoML) {
          throw Object.assign(new Error('Prazo interno do worker esgotado antes de enviar ao Mercado Livre; nada foi enviado.'), { status: 503 });
        }
        // Já escreveu e o prazo passou: para antes do corte da edge (que faria a QStash repetir tudo). Cai no catch da
        // saga, que grava `erro` "confira"; nunca retry.
        throw new Error('Prazo interno do worker esgotado no meio da atualização; ficaram sem atualizar: '
          + `${faltaram().join(', ') || itemRepor || 'a mudança de cores'}.`);
      }
      try {
        const r = await envio(token);
        escreveuNoML = true;
        if (itemRepor) repostos.add(itemRepor);
        return r;
      } catch (e) {
        const status = (e as { status?: number }).status;
        if (!recusaDefinitiva(status)) {
          escreveuNoML = true;
          if (itemRepor) repostos.add(itemRepor);
          throw e;
        }
        // 429 antes de qualquer escrita sobe (o worker devolve retry); depois dela, repete só este envio no prazo.
        if (status === 429 && escreveuNoML) { await esperar(pausa429(e)); continue; }
        throw e;
      }
    }
  };

  // criarPlano: mesma disciplina de foto do caminho Legacy `novas` — sobe a foto da cor nova
  // (idempotente via ml_picture_id), depois monta o payload plano com o family_name da partição.
  const criarPlano = async (sku: string): Promise<{ itemExternoId: string; permalink: string }> => {
    const v = varPorSku.get(sku)!;
    let picId = v.ml_picture_id;
    if (!picId && v.imagem_path) {
      picId = await conn.subirFoto(ctx, await signed(v.imagem_path));
      await admin.from('variacoes').update({ ml_picture_id: picId }).eq('familia_id', familia.id).eq('codigo', sku);
    }
    const dimensoes = {
      altura_cm: num(v.altura_cm), largura_cm: num(v.largura_cm),
      comprimento_cm: num(v.comprimento_cm), peso_gramas: num(v.peso_gramas),
    };
    const chart = v.tamanho ? await resolverChart() : null;
    const grid = chart && 'chartId' in chart ? chart : null;
    const linha = v.tamanho ? grid?.linhaPorTamanho.get(v.tamanho) ?? null : null;
    const fichaIrmao = await lerFichaDoIrmao();
    // ADR-0216 (revisão Codex): o MODEL (PARENT_PK) da cor nova é o VIVO do irmão, nunca o local.
    // Ficha não lida → retenta (503). Ficha lida sem MODEL → a cor nova também vai sem.
    // Só família pós-ADR (`modelo_busca`): as antigas seguem byte a byte como antes (INV-1).
    if (fichaIrmaoFalhou && familia.modelo_busca) {
      throw Object.assign(new Error('Ficha do anúncio irmão indisponível no ML: a cor nova será criada na próxima tentativa.'), { status: 503 });
    }
    // Sem irmão ativo ou ficha sem MODEL (Codex r4): nunca o local — se o ML exigir, falha visível em vez de PARENT_PK novo.
    const semModeloLocal = familia.modelo_busca && !fichaIrmao.some((a) => a.id === 'MODEL');
    const atributosMesclados = mesclarAtributos(
      semModeloLocal && Array.isArray(atributosFamiliaMl)
        ? (atributosFamiliaMl as { id?: string }[]).filter((a) => a.id !== 'MODEL')
        : atributosFamiliaMl,
      fichaIrmao,
    );
    // SIZE* vão por SKU em montarPayloadItem; se a família também os tiver em atributos_ml
    // (IA/Revisão) ou herdar do irmão, duplicariam — mesma limpeza de publicar-familia-up.ts
    // (IDS_SUBSTITUIDOS). GENDER: mesma regra do CREATE (publicar-familia-up.ts) —
    // familias.genero, escolhido pelo operador, é a fonte de verdade; o do irmão/IA pode divergir
    // ou faltar (Codex #2). Sem tamanho, a herança fica exatamente como antes (INV-1).
    const atributos = v.tamanho ? comGeneroDaFamilia(atributosMesclados) : atributosMesclados;
    const payload = montarPayloadItem(
      { ...familiaInput, titulo_ml: await familyNameDaCorNova(), atributos_ml: atributos } as never,
      [{
        // Adendo 18/12 (Codex r1 #1): o item nasce com o preço decidido acima (base viva das irmãs no Adicionar
        // variação), não com o local; `null` (preço retido) cai no local, como antes.
        codigo: v.codigo, cor: v.cor, estoque: v.estoque,
        preco_publicacao: typeof precoPorSku[v.codigo] === 'number' ? precoPorSku[v.codigo] : num(v.preco_publicacao),
        gtin: v.gtin, ml_picture_id: picId, corValueId: resolverCorValueId(v.cor, valoresCor),
        // Tamanho sem linha no chart → o guard de montarPayloadItem lança "sem guia de tamanhos".
        tamanho: v.tamanho ?? null, sizeLabel: linha?.sizeLabel ?? null,
        sizeGridId: grid?.chartId ?? null, sizeGridRowId: linha?.rowId ?? null,
        tamanhoSemGuia: v.tamanho && chart && 'semGuia' in chart ? chart.semGuia : null,
      }] as never,
      familia.capa_ml_picture_id, familia.capa2_ml_picture_id, familia.capa3_ml_picture_id,
      undefined, dimensoes, aceitaEmptyGtin, 'plano',
    );
    const r = await enviarAoML((token) => criarItemML(token, payload));
    return { itemExternoId: r.id, permalink: r.permalink };
  };

  const atualizarLinha = async (sku: string, patch: Record<string, unknown>) => {
    const { error } = await admin.from(ITENS).update(patch).eq('anuncio_externo_id', rootId).eq('sku', sku);
    if (error) throw new Error(`${ITENS} update (${sku}): ${error.message}`);
  };

  const portas: PortasComposicao = {
    async listar() {
      const { data, error } = await admin.from(ITENS)
        .select('sku, status, retirado, item_externo_id, family_id').eq('anuncio_externo_id', rootId);
      if (error) throw new Error(`${ITENS} select: ${error.message}`);
      return (data ?? []).map((r: Record<string, unknown>): FilhoComp => ({
        sku: r.sku as string, status: r.status as FilhoComp['status'],
        retirado: (r.retirado as boolean) ?? false,
        itemExternoId: (r.item_externo_id as string | null) ?? null,
        familyId: (r.family_id as string | null) ?? null,
      }));
    },
    async iniciarComposicao(skusEsperados) {
      composicaoIniciada = true;
      // mudando_composicao_familia_id (revisão Codex): referência durável à família QUE INICIOU
      // este episódio — a raiz não tem FK direta pra uma família específica (múltiplas linhas de
      // `familias` compartilham o mesmo codigo_pai, 1 por lote). Sem isto, o reconciliador de
      // convergência teria que ADIVINHAR a família por recência, podendo escolher a errada.
      const { error } = await admin.from(RAIZ)
        .update({ skus_esperados: skusEsperados, mudando_composicao: true, mudando_composicao_familia_id: familia.id })
        .eq('id', rootId);
      if (error) throw new Error(`${RAIZ} iniciarComposicao: ${error.message}`);
    },
    async limparComposicao() {
      // reconciliacao_tentativas é por-EPISÓDIO de mudando_composicao=true (achado durante o
      // design do reconciliador de convergência): sem zerar aqui, uma família que já gastou
      // rodadas numa composição anterior (sucesso ou esgotamento) começaria a PRÓXIMA mudança de
      // composição já com o contador antigo, esgotando o orçamento mais rápido que deveria.
      const { error } = await admin.from(RAIZ)
        .update({ mudando_composicao: false, reconciliacao_tentativas: 0, mudando_composicao_familia_id: null }).eq('id', rootId);
      if (error) throw new Error(`${RAIZ} limparComposicao: ${error.message}`);
    },
    async reservar(sku) {
      const { error } = await admin.from(ITENS).upsert(
        [{ anuncio_externo_id: rootId, org_id: familia.org_id, sku, status: 'pendente' }],
        { onConflict: 'anuncio_externo_id,sku', ignoreDuplicates: true },
      );
      if (error) throw new Error(`${ITENS} reservar (${sku}): ${error.message}`);
    },
    salvarStatus: (sku, status) => atualizarLinha(sku, { status }),
    salvarCriado: (sku, itemExternoId) => atualizarLinha(sku, { item_externo_id: itemExternoId, status: 'criado' }),
    salvarConfirmacao: (sku, dados) => atualizarLinha(sku, {
      family_id: dados.familyId, user_product_id: dados.userProductId ?? null, permalink: dados.permalink ?? null,
    }),
    marcarAtivo: (sku) => atualizarLinha(sku, { status: 'ativo', retirado: false }),
    marcarRetirado: (sku) => atualizarLinha(sku, { status: 'pausado', retirado: true }),
    async buscarPorSku(sku) {
      const crit = {
        accessToken: await ctx.getToken(), sellerId: conexao.contaExternaId ?? '',
        categoriaId: familia.categoria_ml_id ?? '', desdeMs,
      };
      const vivo = await familyNameDaCorNova();
      const r = await buscarItemPorSku(fetchLike, { ...crit, familyName: vivo }, sku);
      // Revisão Codex: item criado por uma tentativa anterior com o título cru da raiz não casa
      // com o nome vivo — sem esta segunda busca a saga faria outro POST (anúncio duplicado).
      // Readotado, a confirmação de family_id trava como antes.
      if (r.tipo !== 'nenhum' || vivo === familyName) return r;
      return buscarItemPorSku(fetchLike, { ...crit, familyName }, sku);
    },
    criarPlano,
    async confirmar(itemExternoId): Promise<ConfirmacaoComp> {
      const item = await buscarItemUP(fetchLike, { accessToken: await ctx.getToken() }, itemExternoId);
      const sellerEsperado = conexao.contaExternaId ?? '';
      // GET falhou (404/erro/null) → transiente (ok:false, retentável).
      if (!item) return { ok: false, status: null };
      // GET SUCEDEU mas é o item ERRADO (outro vendedor) → estado remoto inesperado, TERMINAL (Fix 4a).
      if (item.sellerId != null && item.sellerId !== sellerEsperado) {
        return { ok: false, status: item.status, inesperado: true };
      }
      // family_id ainda não computado pelo ML (lag conhecido de UP) → transiente, retoma no retry.
      if (!item.familyId) return { ok: false, status: item.status };
      return { ok: true, status: item.status, familyId: item.familyId, userProductId: item.userProductId, permalink: item.permalink };
    },
    ativar: (itemExternoId) => enviarAoML((t) => atualizarStatusML(t, itemExternoId, 'active')),
    pausar: (itemExternoId) => enviarAoML((t) => atualizarStatusML(t, itemExternoId, 'paused')),
    repor: (itemExternoId, patch) => enviarAoML((t) => atualizarItemPlanoML(t, itemExternoId, patch), itemExternoId),
    // ADR-0160 (I4): confirma o preço DAQUELE sku assim que o PUT dele passa. Base do badge
    // "preço alterado" (ADR-0078 F1), que no caminho UP nunca era alimentado.
    confirmarPreco: async (sku, preco) => {
      const { error } = await admin.from('variacoes')
        .update({ preco_publicado_ml: preco })
        .eq('familia_id', familia.id).eq('codigo', sku);
      // Não derruba a saga: o preço JÁ está no ML e desfazer não é opção. O badge fica desatualizado
      // até a próxima publicação — barato perto de abortar uma atualização que já surtiu efeito.
      if (error) console.error(`confirmarPreco UP (${familia.id}/${sku}):`, error.message);
    },
    lerFichaPublicada: lerFichaCrua,
    // ADR-0223: multiget em blocos de 20; bloco que falha, code != 200 ou id ausente → 'erro'.
    lerLogisticas: (itemIds, apagados) => lerLogisticasML(fetchLike, ctx.getToken, itemIds, apagados),
  };

  // ── efeitos pós-composição (Fix 5) ──────────────────────────────────────────────────────────
  const efeitosPosComposicao = async (criadas: string[], houveMudanca: boolean): Promise<void> => {
    // Catálogo (ADR-0021/0088 F2): só quando entrou cor GENUINAMENTE nova. Readd preserva
    // catalog_product_id/catalog_listing_id (marcarRetirado não os limpa; carregarFilhosCatalogoUP
    // filtra retirado=false, reincluindo no readd) e o worker é idempotente — logo readd não precisa
    // de novo opt-in. Best-effort.
    if (criadas.length > 0) {
      try { await enfileirarVinculacaoCatalogo(familia.id); }
      catch (e) { console.error(`enfileirar catálogo UP (update) falhou (${familia.id}):`, e); }
    }
    // ADR-0160: o gate deixou de ser só `houveMudanca`.
    //
    // Antes, um "Atualizar tudo" que mudasse APENAS o preço devolvia `sem_mudanca` (a composição
    // não mexeu) e saía por aqui — o preço novo subia em cada item e o PxQ continuava calculado
    // sobre o preço ANTIGO. Preço de atacado defasado é dinheiro errado, silencioso, e o caminho
    // Legacy nunca teve esse buraco (reaplica em todo update).
    //
    // A descrição continua presa a `houveMudanca`: ela só muda quando a lista de cores muda.
    if (!houveMudanca && somenteEstoque) return;

    const alertarFalhaLoud = async (msg: string): Promise<void> => {
      try { await notificarCategoria(admin, familia.org_id, 'integracao', msg); }
      catch (e) { console.error(`notificar falha (família ${familia.codigo_pai}) falhou:`, e); }
    };

    // Itens finais ativos (cada cor UP é um anúncio ML separado → efeitos POR item). Erro de
    // consulta NÃO pode virar "sucesso silencioso" — sem saber quais itens estão realmente ativos
    // não há como aplicar descrição/atacado com segurança; alerta LOUD e pula esta rodada por
    // completo (nada é persistido como se tivesse sincronizado).
    const { data: finaisRaw, error: finaisErr } = await admin.from(ITENS)
      .select('sku, item_externo_id, retirado, status').eq('anuncio_externo_id', rootId);
    if (finaisErr) {
      console.error(`efeitosPosComposicao: itens finais falhou (${rootId}):`, finaisErr.message);
      await alertarFalhaLoud(`⚠️ Família ${familia.codigo_pai}: descrição/atacado NÃO sincronizados nesta rodada\n\nA consulta dos itens ativos falhou após mudança de composição.\nErro: ${finaisErr.message}`);
      return;
    }
    const finaisComSku = ((finaisRaw ?? []) as Array<Record<string, unknown>>)
      .filter((f) => !f.retirado && f.status === 'ativo' && f.item_externo_id)
      .map((f) => ({ id: f.item_externo_id as string, sku: f.sku as string }));
    const finais = finaisComSku.map((f) => f.id);
    // `concluido` só é retornado quando TODA cor desejada está confirmada `ativo` (senão a saga
    // devolve `incompleto`/`erro`) — logo finais=[] aqui só é alcançável com skusDesejados=[], ou
    // seja, a família ficaria sem nenhuma cor. Suportado pela SAGA (não é um estado que ela proíbe),
    // mas o chamador real (update-familia-ml/processar.ts) hoje rejeita `variacoes.length === 0`
    // ANTES de chegar aqui (400 "Nenhuma cor incluída") — então esse ramo é inalcançável no caminho
    // atual, e é mantido como defesa caso essa validação do chamador mude no futuro. Caso legítimo
    // (família esvaziada), não anomalia: sem item ativo não há descrição/atacado pra sincronizar.
    if (finais.length === 0) {
      console.info(`efeitosPosComposicao: família ${familia.codigo_pai} sem itens ativos (todas as cores removidas) — descrição/atacado pulados.`);
      return;
    }

    // Descrição (recurso separado): a lista de cores mudou → recalcula a seção "CORES DISPONÍVEIS"
    // UMA VEZ (função pura, sem I/O) — é o mesmo texto lógico pros N itens, não há N listas
    // possíveis. Push é INCONDICIONAL pra todo item ativo (revisão Codex: um guard "só empurra se
    // o texto local mudou" impediria reparar um push anterior que falhou — na 2ª tentativa o texto
    // local já bateria com o novo e NENHUM item receberia o reenvio, nem o que ficou desatualizado).
    // A comparação só decide se vale a pena REESCREVER `familias.descricao_ml` (evita write redundante).
    // `descricao_ml` é o estado DESEJADO (não "confirmado-sincronizado"): persiste mesmo se 1 push
    // remoto falhar — manter a string antiga faria a próxima rodada reverter cores que já deram
    // certo nos outros itens.
    //
    // Estado durável (revisão Opus+Codex, 2 rodadas): notificação sozinha (texto livre, não
    // consultável) não satisfaz "nunca mascarar falha em silêncio" — espelha EXATAMENTE
    // `atacado_status`/`atacado_erro` (mesmo bloco, abaixo): agregado por-família (não por-item,
    // como o atacado), limpo no sucesso, gravado na falha. `notificarCategoria` continua rodando
    // TAMBÉM (alerta ativo — Telegram/in-app); a coluna é o estado reconciliável/consultável que
    // sobrevive a uma notificação nunca lida. Best-effort quanto a DERRUBAR a publicação já
    // concluída (mesmo espírito do bloco de catálogo/atacado) — nunca best-effort quanto a marcar.
    // ponytail: sem lock contra 2 composições concorrentes na mesma família — a saga inteira já
    // aceita last-writer-wins nesse cenário raro (operador-driven); o Reconciliador de convergência
    // (mudando_composicao/estado_desejado) NÃO cobre conteúdo de descrição — só esta coluna cobre.
    // ADR-0160: `houveMudanca` aqui, e não no topo da função. A seção "CORES DISPONÍVEIS" só muda
    // quando a lista de cores muda — um reprice puro (que agora chega até aqui, para reaplicar o
    // PxQ) não tem descrição nova a empurrar, e um push por item à toa custa N chamadas.
    if (houveMudanca && conn.capabilities.descricaoSeparada && familia.descricao_ml) {
      const cores = [...new Set(
        variacoes.map((v) => v.cor).filter((c): c is string => !ehCorIndefinida(c)),
      )];
      // ADR-0183: tamanho novo na grade também reescreve a linha "Tamanhos disponíveis" do 📏.
      const tamanhos = tamanhosDaGradeCopy(variacoes.map((v) => ({ codigo: v.codigo, cor: v.cor, preco: 0, tamanho: v.tamanho }))) ?? [];
      const novaDescricao = atualizarSecaoCores(atualizarSecaoTamanhos(familia.descricao_ml, tamanhos), cores);

      let todosOk = true;
      const falhas: string[] = [];
      for (const id of finais) {
        try { await conn.garantirDescricao(ctx, id, novaDescricao); }
        catch (e) {
          todosOk = false;
          falhas.push(id);
          console.error(`descrição UP (update) falhou (${id}):`, e);
        }
      }
      // Erro ao persistir o texto DESEJADO também conta pro estado agregado — se o push deu certo
      // em todos os N itens mas o texto-fonte não gravou, a próxima composição recalcularia a
      // seção de cores em cima do texto ANTIGO (a família ficaria "ok" mas com base errada).
      let persistErro: string | null = null;
      if (novaDescricao !== familia.descricao_ml) {
        const { error } = await admin.from('familias').update({ descricao_ml: novaDescricao }).eq('id', familia.id);
        if (error) {
          persistErro = error.message;
          console.error(`descrição UP (update): persistir familias.descricao_ml falhou (${familia.id}):`, error.message);
        }
      }
      const ok = todosOk && !persistErro;
      const partes = [
        !todosOk ? `não sincronizou em: ${falhas.join(', ')}` : null,
        persistErro ? `falha ao persistir o texto (${persistErro})` : null,
      ].filter((p): p is string => !!p);
      const { error: statusErr } = await admin.from('familias')
        .update({ descricao_status: ok ? null : 'erro', descricao_erro: ok ? null : partes.join('; ') })
        .eq('id', familia.id);
      if (!ok) {
        await alertarFalhaLoud(`⚠️ Descrição da família ${familia.codigo_pai}\n\n${partes.map((p) => `• ${p}`).join('\n')}\n\nA lista de cores publicada pode estar desatualizada.`);
      }
      // Revisão (Codex, 3ª rodada): a própria gravação do estado durável não pode falhar em silêncio — lança.
      // Incidente 17/12/2026: quem chama (abaixo) só loga. Retentar via QStash rodaria a saga de novo e repetiria
      // a reposição de estoque (valor absoluto) já feita, desfazendo vendas no meio.
      if (statusErr) {
        throw new Error(`descrição UP (update): persistir descricao_status falhou (${familia.id}): ${statusErr.message}`);
      }
    }

    // Atacado/PxQ: espelha a condição EXATA do Legacy (processar.ts) — reaplica com faixas
    // configuradas OU limpa (envia faixas vazias) quando já estava aplicado e as faixas somem;
    // atualiza atacado_status/atacado_erro (o caminho UP anterior nunca tocava esses campos).
    if (!somenteEstoque && conn.capabilities.atacado) {
      const faixas = Array.isArray(familia.atacado) ? (familia.atacado as FaixaAtacado[]) : [];
      const jaAplicado = familia.atacado_status === 'aplicado';
      const aplicandoFaixas = faixas.length > 0;
      if (aplicandoFaixas || jaAplicado) {
        if (aplicandoFaixas && configPorCor.length > 0) {
          // `aplicandoFaixas &&` é essencial: sem ele, uma família com `atacado_status='aplicado'` e
          // faixas REMOVIDAS (o operador desligou o atacado) caía aqui e nunca chegava ao ramo que
          // LIMPA o PxQ no ML. Resultado: o app diria "erro" e o Mercado Livre seguiria vendendo no
          // atacado — dinheiro vivo divergindo do que o operador configurou. Desligar tem que
          // limpar, mesmo havendo config por cor.
          // ADR-0160 (I7) — a Revisão grava config de atacado POR VARIAÇÃO (`variacoes.atacado`,
          // ADR-0078 F2) quando os preços divergem, mas o caminho UP lê só `familia.atacado`.
          // Sem esta trava o operador
          // configuraria atacado por faixa, o app publicaria com 200 e subiria o valor
          // família-level — dinheiro diferente do configurado, sem nenhum sinal.
          //
          // Sai daqui quando o atacado passar a ser por variação (fora do escopo desta entrega).
          // A saída é UMA só: desligar o atacado da família. Sob User Products a UI não renderiza o
          // editor de config por faixa (`familia-row.tsx`), então "deixe a configuração igual para
          // todas as cores" mandaria o operador a uma tela que não existe.
          const m = `Atacado não aplicado: as cores ${configPorCor.join(', ')} têm configuração de `
            + 'atacado própria, diferente da configuração da família, e neste anúncio o preço de '
            + 'atacado do Mercado Livre é único por família. Desligue o atacado desta família para '
            + 'que a configuração por cor deixe de valer.';
          await admin.from('familias').update({ atacado_status: 'erro', atacado_erro: m }).eq('id', familia.id);
        } else {
          // ADR-0196: a base é o preço do próprio item. I10: cor já ativa não tem preço aqui, nem SKU da trava da
          // oferta. Com faixas vivas fica como está; sem elas (ativada numa tentativa que falhou) entra pelo preço
          // vivo. Leitura inconclusiva → preço nulo → erro. Limpar alcança todos e não depende de preço.
          const itens: ItemAtacado[] = [];
          for (const { id, sku } of finaisComSku) {
            const precoRetido = semPrecoPara.has(sku) || (args.preservarPublicadas && jaAtivos.has(sku));
            if (!aplicandoFaixas || !precoRetido) {
              itens.push({ id, preco: precoPorSku[sku] ?? null });
              continue;
            }
            try {
              const ml = criarClienteReajusteML(await ctx.getToken());
              const vivas = await ml.lerFaixas(id);
              if (!vivas?.length) itens.push({ id, preco: vivas ? (await ml.lerVivo(id)).preco : null });
            } catch (e) {
              console.error(`atacado UP (update): leitura falhou (${id}):`, e);
              itens.push({ id, preco: null });
            }
          }
          const erro = await aplicarAtacadoPorItem(conn, ctx, itens, faixas);
          await admin.from('familias')
            .update(erro ? { atacado_status: 'erro', atacado_erro: erro }
              : { atacado_status: aplicandoFaixas ? 'aplicado' : null, atacado_erro: null })
            .eq('id', familia.id);
        }
      }
    }
  };

  // ADR-0195: cada filho ativo é um item, sem teto e sem GET pré-PUT (`anterior` null). A saga já
  // terminou: falha aqui só perde a conferência, nunca a publicação.
  const itensEnviados = async (comQuantidade: readonly string[]): Promise<ItemConfirmar[] | undefined> => {
    try {
      const { data, error } = await admin.from(ITENS)
        .select('sku, item_externo_id, retirado, status').eq('anuncio_externo_id', rootId);
      if (error) throw new Error(error.message);
      // ADR-0223: só o que o PUT levou com quantidade (filho Full e participante de kit ficam de fora).
      const desejados = new Set(skusDesejados.filter((sku) => comQuantidade.includes(sku)));
      return ((data ?? []) as Array<Record<string, unknown>>)
        .filter((f) => !f.retirado && f.status === 'ativo' && f.item_externo_id && desejados.has(f.sku as string)
          && !participantes.has(f.sku as string))
        .map((f) => ({
          itemExternoId: f.item_externo_id as string,
          modelo: 'item' as const,
          enviado: { [f.sku as string]: { qtd: estoquePorSku[f.sku as string] ?? 0, anterior: null, variacao_id: null } },
          capados: 0,
        }));
    } catch (e) {
      console.error(`itens da conferência falharam (${familia.id}):`, (e as Error).message);
      return undefined;
    }
  };

  // Prazo interno (incidente 17/12): a saga é a primeira escrita no ML. Estourado aqui, nada saiu: retry.
  if (args.prazoEstourado?.()) {
    return { estado: 'retry', mensagem: 'Prazo interno do worker esgotado antes de enviar ao Mercado Livre; nada foi enviado.' };
  }

  let resultado: ResultadoComposicao;
  try {
    resultado = await executarSaga(portas, {
      skusDesejados, estoquePorSku, precoPorSku, somenteEstoque, familyIdEsperado, participantes,
      // "Somente estoque" reenviado num lote manual repõe as irmãs: é o pedido (Codex r3 #3).
      ...(args.preservarPublicadas && !somenteEstoque ? { semQuantidadePara: intocadas } : {}),
      // I10: "adicionar variação" também não reescreve a ficha das irmãs (ADR-0157 manda os
      // atributos divergentes na reposição). Preservar preço e reescrever atributos seria meia
      // promessa — o fluxo diz que só a cor nova é tocada.
      // ADR-0182: com grade, o delta da reposição segue a mesma regra do CREATE (comGeneroDaFamilia)
      // — senão o GENDER da IA e o SIZE* família-level iriam a TODOS os filhos (achado pré-merge).
      atributosFamilia: args.preservarPublicadas
        ? undefined
        : temTamanho && Array.isArray(atributosFamiliaMl)
          ? comGeneroDaFamilia(atributosFamiliaMl as Array<{ id?: string }>)
          : atributosFamiliaMl,
    });
  } catch (e) {
    // Incidente 17/12/2026: exceção depois de uma reposição no ML não volta como retry (repetiria o estoque absoluto).
    // A família vira erro para o operador conferir; o erro é gravado ANTES da limpeza da flag (é o que impede a QStash
    // de repetir a saga se a edge cair). Sem tempo ou sem banco: responde já (varredura ADR-0226).
    let erroAposEscrita: string | null = null;
    if (escreveuNoML) {
      erroAposEscrita = 'Atualização interrompida depois de enviar ao Mercado Livre: o anúncio pode ter recebido parte ou '
        + `toda a alteração. Confira o anúncio antes de clicar em Reenviar. (${e instanceof Error ? e.message : String(e)})`;
      console.error(`saga UP falhou após repor no ML (${familia.id}):`, e);
      const gravou = await gravarAposEscrita(
        () => admin.from('familias').update({ status: 'erro', erro_mensagem: erroAposEscrita }).eq('id', familia.id),
        `status erro UP (${familia.id})`, args.esperar, args.podeGravar,
      );
      if (!gravou) return { estado: 'erro', mensagem: erroAposEscrita, semStatus: true };
    }
    // Fix 1: exceção não tratada com a composição já iniciada — limpa a flag (best-effort, nunca
    // falha por causa disso) ANTES de re-propagar. Deliberadamente NÃO marca filhos `erro`: um erro
    // transitório é retentável (o worker aplica o orçamento) e marcar `erro` bloquearia o próprio
    // retry que resolveria (Fix 2 recusa reativar filho terminal). Re-lança para o worker decidir.
    if (composicaoIniciada) {
      // Best-effort real: Supabase resolve com {error} em vez de rejeitar a Promise em muitas
      // falhas — checar e logar o error é o que torna essa tentativa de limpeza observável (revisão
      // v3). Não há como GARANTIR a limpeza sem um outbox/transação; isso pelo menos não a esconde.
      const { error: errLimpar } = await admin.from(RAIZ)
        .update({ mudando_composicao: false, reconciliacao_tentativas: 0, mudando_composicao_familia_id: null }).eq('id', rootId)
        .then((r: { error: { message: string } | null }) => r, (err: unknown) => ({ error: { message: String(err) } }));
      if (errLimpar) console.error(`limpar mudando_composicao (catch) falhou (${rootId}):`, errLimpar.message);
    }
    if (erroAposEscrita) return { estado: 'erro', mensagem: erroAposEscrita };
    throw e;
  }

  if (resultado.tipo === 'sem_mudanca' && resultado.falhaLeitura) {
    // ADR-0223: filho ilegível (ou 404) na reposição pura: os irmãos já foram escritos e seguem para a conferência; a
    // família não vira `publicado` — retentável enquanto houver orçamento, depois erro (mesma regra do 503 lançado).
    // Revisão Fable (17/12): irmã já escrita = nunca retry (a reentrega repetiria o estoque absoluto nela).
    const escreveu = escreveuNoML || resultado.skusComQuantidade.length > 0;
    const mensagem = escreveu
      ? `Atualização parcial no Mercado Livre: ${resultado.falhaLeitura.message} Os demais anúncios já foram atualizados. `
        + 'Confira o anúncio antes de clicar em Reenviar.'
      : resultado.falhaLeitura.message;
    const enviados = args.preservarPublicadas ? undefined : await itensEnviados(resultado.skusComQuantidade);
    const extra = enviados?.length ? { enviados } : {};
    if (!escreveu && decidirRetryTransitorio(resultado.falhaLeitura, args.tentativas) === 'retentar') {
      return { estado: 'retry', mensagem, ...extra };
    }
    if (escreveu) {
      const gravou = await gravarAposEscrita(() => admin.from('familias').update({ status: 'erro', erro_mensagem: mensagem })
        .eq('id', familia.id), `status erro UP (${familia.id})`, args.esperar, args.podeGravar);
      // Sem gravar: responde já, sem a leitura da conferência (a varredura ADR-0226 destrava).
      if (!gravou) return { estado: 'erro', mensagem, semStatus: true };
    } else {
      await admin.from('familias').update({ status: 'erro', erro_mensagem: mensagem }).eq('id', familia.id);
    }
    return { estado: 'erro', mensagem, ...extra };
  }
  if (resultado.tipo === 'sem_mudanca' || resultado.tipo === 'concluido') {
    const criadas = resultado.tipo === 'concluido' ? resultado.criadas : [];
    const mantidos = resultado.mantidosKit ?? [];
    // Incidente 16-17/12/2026: `publicado` logo depois da saga, checado e repetido (só a gravação), antes dos efeitos.
    const gravou = await gravarAposEscrita(() => admin.from('familias').update({
      status: 'publicado', publicado_em: now(),
      // ADR-0200: aviso no lote (Relatório), não erro — a publicação seguiu. ADR-0223: filho Full sem quantidade
      // escrita também avisa; um só aviso por coluna, e o do kit (pede ação) tem precedência.
      ...(mantidos.length > 0
        ? { erro_mensagem: `SKU em kit com variação (${mantidos.join(', ')}) ficou no anúncio mesmo fora da planilha: remova pelo Gerenciar kit.` }
        : resultado.estoqueNoFull ? { erro_mensagem: AVISO_ESTOQUE_FULL } : {}),
    }).eq('id', familia.id), `status publicado UP (${familia.id})`, args.esperar, args.podeGravar);
    // Sem gravar, a família fica `publicando`: responde já (a varredura ADR-0226 a marca erro). Nunca retry daqui.
    if (!gravou) {
      console.error(`família ${familia.id} ficou publicando após a escrita no ML (varredura ADR-0226 destrava)`);
      return { estado: 'ok', adicionadas, semStatus: true };
    }
    // Fix 5: efeitos que o UPDATE Legacy já faz — best-effort, não derrubam o desfecho ok. O ML já foi escrito:
    // exceção aqui só loga (incidente 17/12; nunca retry que repetiria a reposição).
    try {
      await efeitosPosComposicao(criadas, resultado.tipo === 'concluido');
    } catch (e) {
      console.error(`efeitos pós-composição falharam (${familia.id}):`, e instanceof Error ? e.message : String(e));
    }
    const enviados = args.preservarPublicadas ? undefined : await itensEnviados(resultado.skusComQuantidade);
    return { estado: 'ok', adicionadas, ...(enviados?.length ? { enviados } : {}) };
  }
  if (resultado.tipo === 'incompleto') {
    // Fix 4b: transiente por confirmação-por-GET não fechada. Enquanto houver orçamento de retry,
    // persiste (flag fica ligada, família 'publicando') e a próxima execução retoma. Esgotado o
    // orçamento, converte para erro terminal VISÍVEL (senão retentaria pra sempre um 404/deletado)
    // — e limpa a flag, senão o gate do caso 0 esconderia o erro pra sempre.
    // Decisão da rodada 3 (17/12): `incompleto` é a espera planejada do family_id (incidente 08/12), não falha. A guarda
    // olha só a reposição (o PUT absoluto): criar/ativar/pausar já escritos são retomados sem repetir (criacao_incerta +
    // busca por SKU; ativar/pausar levam ao mesmo estado). Hoje a reposição só roda depois de a composição fechar.
    if (repostos.size === 0 && decidirRetryTransitorio({ retentavel: true }, args.tentativas) === 'retentar') {
      return { estado: 'retry', mensagem: 'Mudança de composição em andamento — retomando.' };
    }
    const { error: errLimpar } = await admin.from(RAIZ)
      .update({ mudando_composicao: false, reconciliacao_tentativas: 0, mudando_composicao_familia_id: null }).eq('id', rootId)
      .then((r: { error: { message: string } | null }) => r, (err: unknown) => ({ error: { message: String(err) } }));
    if (errLimpar) console.error(`limpar mudando_composicao (incompleto esgotado) falhou (${rootId}):`, errLimpar.message);
    const m = 'UPDATE não convergiu: a confirmação por GET não fechou após várias tentativas (item deletado, outro vendedor ou 404 persistente). Intervenção manual necessária.';
    await admin.from('familias').update({ status: 'erro', erro_mensagem: m }).eq('id', familia.id);
    return { estado: 'erro', mensagem: m };
  }
  // ADR-0195: membro próprio do tipo, tratado antes da cadeia para `.sku`/`.status` seguirem discriminados.
  if (resultado.codigo === 'reposicao_sem_item') {
    const { skus } = resultado;
    const mensagem = `UPDATE bloqueado: ${skus.length} cor(es) sem anúncio confirmado no Mercado Livre `
      + `(${skus.slice(0, 10).join(', ')}${skus.length > 10 ? '…' : ''}). Nada foi enviado. `
      + 'Para concluir, reenvie em "Atualizar tudo" com essas cores e todas as já publicadas marcadas.';
    const { error: errGravar } = await admin.from('familias')
      .update({ status: 'erro', erro_mensagem: mensagem }).eq('id', familia.id);
    // Sem o erro gravado a família fica `publicando` e prende o lote: o worker retenta.
    if (errGravar) {
      throw Object.assign(new Error(`gravar erro da família: ${errGravar.message}`), { retentavel: true });
    }
    return { estado: 'erro', mensagem, semItem: skus.length };
  }
  // erro terminal (family_id divergente, busca ambígua, item errado, filho em estado terminal).
  const msg = resultado.codigo === 'familia_up_desagrupada'
    ? 'UPDATE bloqueado: o Mercado Livre agrupou a cor nova numa família diferente (family_id divergente). Intervenção manual necessária.'
    : resultado.codigo === 'busca_ambigua'
      ? 'UPDATE bloqueado: busca por SKU ambígua/truncada ao adotar item existente. Intervenção manual necessária.'
      : resultado.codigo === 'estado_remoto_inesperado'
        ? 'UPDATE bloqueado: estado remoto inesperado ao confirmar um item (deletado/404/outro vendedor). Intervenção manual necessária.'
        : `UPDATE bloqueado: a cor ${resultado.sku} está em estado '${resultado.status}', que exige intervenção manual (erro/compensação pendente/remoção pendente/pausada administrativamente) antes de adicionar/repor. Resolva essa cor no ML e tente de novo.`;
  await admin.from('familias').update({ status: 'erro', erro_mensagem: msg }).eq('id', familia.id);
  return { estado: 'erro', mensagem: msg };
}
