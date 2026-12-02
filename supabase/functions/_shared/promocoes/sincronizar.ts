// ADR-0170 — sync das promoções: etapa de lista (por org) e etapa de leitura (por promoção, em lotes,
// com continuação). Decisão aqui; IO nas deps (fiação real em deps.ts).
import type { DimensoesPacote } from '../ml/pacote.ts';
import { resolverPack, type Cadastro } from './cadastro.ts';
import { SemAcessoPromocoes, TIPOS_CUPOM, type OfertaRelampago } from './ml.ts';
import { papelNoPar, relacionadosFaltando } from './pares.ts';
import { ateQuantoDescer, ehParticipando, liquidoNoPreco, PRECO_MIN_PROMOCAO, precoAvaliado, semaforo, semaforoDaLinha } from './projecao.ts';
import type {
  Aliquotas, ItemML, ItemPromocaoML, LinhaItem, MotivoSemLiquido, ProjecaoCor, PromocaoML, Tarifa,
} from './tipos.ts';

export type EstadoSync = 'ok' | 'sem_acesso' | 'sem_promocoes' | 'erro';
export const MSG_ALIQUOTA = 'Confirme as alíquotas de imposto em Configurações antes de usar a Central de Promoções.';

export interface QueryTarifa { preco: number; categoria: string; listingType: string; dim: DimensoesPacote | null }
export interface MsgLeitura { etapa: 'promocao'; org_id: string; promocao_id: string; tipo: string; rodada: string; cursor: string | null }

/** Descoberta pela visão por anúncio (emenda 2026-11-22 do ADR-0170): a lista da conta omite campanhas com convite. */
export interface MsgDescoberta {
  etapa: 'descoberta'; org_id: string; rodada: string; scroll_id: string | null;
  listadas: string[]; achadas: { id: string; tipo: string }[]; falhas: number;
}

export interface DepsLista {
  lerAliquotas(): Promise<Aliquotas | null>;
  listarPromocoes(): Promise<PromocaoML[]>;
  /** Upsert dos metadados; não toca contagem, erro, itens_sincronizados_em nem rodada_em_curso. */
  gravarPromocoes(ps: PromocaoML[]): Promise<void>;
  /** status='finished' nas pending/started da org cujo id não está em `vistos`. */
  encerrarAusentes(vistos: string[]): Promise<void>;
  /** Reserva atômica: grava rodada_em_curso se estiver nula ou com mais de 30 min. true = reservou. */
  reservarLeitura(promocaoId: string, rodada: string): Promise<boolean>;
  enfileirar(m: MsgLeitura): Promise<void>;
  enfileirarDescoberta(m: MsgDescoberta): Promise<void>;
  /** Alertas lendo o banco (dados da rodada anterior). Devolve nº de envios. */
  avisar(): Promise<number>;
  gravarEstado(e: { estado: EstadoSync; erro?: string }): Promise<void>;
}

export interface DepsLeitura {
  agora(): number;
  rodadaEmCurso(): Promise<string | null>;
  lerAliquotas(): Promise<Aliquotas | null>;
  listarItens(): Promise<ItemPromocaoML[]>;
  buscarItensML(ids: string[]): Promise<Map<string, ItemML>>;
  carregarCadastro(): Promise<Cadastro>;
  tarifaEm(q: QueryTarifa): Promise<Tarifa>;
  /** Relâmpago: faixa e sugerido da visão por item (a da campanha não os traz). null = ausente. */
  ofertaRelampago(itemId: string): Promise<OfertaRelampago | null>;
  /** Upsert das linhas com sincronizado_em = rodada. */
  gravarLote(linhas: LinhaItem[]): Promise<void>;
  /** Apaga da Central da promoção os normais que viraram a linha do catálogo (par normal/catálogo). */
  removerItens(mlItemIds: string[]): Promise<void>;
  /** Publica a mesma mensagem com o cursor = último ml_item_id processado. */
  continuar(cursor: string): Promise<void>;
  /** Só com a posse da rodada: apaga itens com sincronizado_em < rodada, recalcula a contagem no banco,
   *  itens_sincronizados_em = rodada, erro = null, rodada_em_curso = null. false = posse perdida, nada feito. */
  concluir(): Promise<boolean>;
  /** Só com a posse da rodada: erro = msg, rodada_em_curso = null. */
  falhar(erro: string): Promise<void>;
}

export interface DepsDescoberta {
  /** ml_promocoes_sync.iniciado_em da org (a rodada da lista). */
  rodadaDaLista(): Promise<string | null>;
  listarAtivos(scrollId: string | null): Promise<{ ids: string[]; scrollId: string | null }>;
  promocoesDoAnuncio(itemId: string): Promise<{ id: string; tipo: string }[]>;
  lerPromocao(id: string, tipo: string): Promise<PromocaoML | null>;
  /** Upsert com o marcador bruto.descoberta = 'item'. */
  gravarDescoberta(p: PromocaoML): Promise<void>;
  reservarLeitura(promocaoId: string, rodada: string): Promise<boolean>;
  enfileirarLeitura(m: MsgLeitura): Promise<void>;
  continuar(m: MsgDescoberta): Promise<void>;
  /** status='finished' nas descobertas (marcador) pending/started da org que não estão em `vistos`. */
  encerrarDescobertasAusentes(vistos: string[]): Promise<void>;
}

const mensagem = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function emParalelo<T, R>(itens: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(itens.length);
  let proximo = 0;
  const trabalhador = async () => {
    while (proximo < itens.length) {
      const i = proximo++;
      out[i] = await fn(itens[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, itens.length) }, trabalhador));
  return out;
}

/** preco_venda: confere um preço na tarifa da cor e refaz o "até quanto" dela a partir de um mínimo (ADR-0212 E4). */
export interface Conferidor {
  cobre(p: number): Promise<boolean>;
  desde(min: number): Promise<{ valor: number | null; motivo: 'qualquer' | 'nenhum' | null }>;
}

async function projetarCor(
  it: ItemPromocaoML, ml: ItemML | null,
  c: { variation_id: number | null; cor: string | null; sku: string | null; gtin: string | null; unidades: number | null },
  cad: Cadastro, aliq: Aliquotas, preco: number | null, tarifaEm: (q: QueryTarifa) => Promise<Tarifa>,
): Promise<[ProjecaoCor, Conferidor | null]> {
  const achado = resolverPack(cad, { item_id: it.ml_item_id, variation_id: c.variation_id, sku: c.sku, gtin: c.gtin }, c.unidades, ml?.formato_kit ?? false, [...(ml?.relacionados ?? []), ...(ml?.relacoesVariacao ?? [])]);
  const r = typeof achado === 'string' ? null : achado;
  const base: ProjecaoCor = {
    variation_id: c.variation_id, cor: c.cor ?? r?.cor ?? null, sku: c.sku,
    custo: r?.custo ?? null, piso: r?.piso ?? null, origem: r?.origem ?? null,
    comissao_pct: null, comissao_fixa: null, frete: null, aliquota_pct: null,
    liquido: null, ate_quanto: null, ate_quanto_motivo: null, semaforo: 'indisponivel', motivo: null,
    modo_piso: cad.modo,
  };
  const precoVenda = cad.modo === 'preco_venda';
  const motivo: MotivoSemLiquido | null =
    typeof achado === 'string' ? achado
    : !r ? 'sem_cadastro'
    : r.custo == null || (r.piso == null && !precoVenda) ? 'sem_custo'
    : r.origem == null ? 'sem_origem'
    : preco == null ? 'sem_preco'
    : !ml?.categoria || !ml.listing_type_id ? 'sem_categoria'
    : null;
  if (motivo) return [{ ...base, motivo }, null];

  const piso = r!.piso, custo = r!.custo!;
  const aliquotaPct = r!.origem === 'importado' ? aliq.importado : aliq.nacional;
  const tarifaNo = (p: number) => tarifaEm({ preco: p, categoria: ml!.categoria!, listingType: ml!.listing_type_id!, dim: r!.dim });
  let t: Tarifa;
  try {
    t = await tarifaNo(preco!);
  } catch (e) {
    // Inclui TarifaEstimada: comissão/frete que o ML não informou NUNCA vira zero (ADR-0170 §7).
    console.warn('[promocoes] tarifa indisponível', { ml_item_id: it.ml_item_id, variation_id: c.variation_id, erro: mensagem(e) });
    return [{ ...base, motivo: 'erro_tarifa' }, null];
  }
  const liquido = liquidoNoPreco(preco!, t, aliquotaPct);
  let ate: { valor: number | null; motivo: 'qualquer' | 'nenhum' | null } = { valor: null, motivo: null };
  let conferidor: Conferidor | null = null;
  if ((it.status === 'candidate' || it.convite_aberto) && it.preco_min != null && it.preco_max != null && piso != null) {
    const max = it.preco_max;
    if (precoVenda) {
      conferidor = {
        cobre: async (p) => p >= piso && liquidoNoPreco(p, await tarifaNo(p), aliquotaPct) >= custo,
        desde: (min) => ateQuantoDescer({ piso, custo, aliquotaPct, min, max, modo: cad.modo }, tarifaNo),
      };
    }
    try {
      let a = await ateQuantoDescer({ piso, custo, aliquotaPct, min: it.preco_min, max, modo: cad.modo }, tarifaNo);
      // Calcula na faixa real (subir o mínimo viraria um falso "qualquer preço") e só então para no piso de R$ 19.
      // preco_venda: "qualquer" com a faixa começando abaixo de R$ 19 também para na trava (achado 1 da revisão final).
      const abaixoDaTrava = a.valor != null ? a.valor < PRECO_MIN_PROMOCAO
        : precoVenda && a.motivo === 'qualquer' && it.preco_min < PRECO_MIN_PROMOCAO;
      if (abaixoDaTrava && max >= PRECO_MIN_PROMOCAO) {
        a = { valor: PRECO_MIN_PROMOCAO, motivo: null };
        // preco_venda: o líquido em R$ 19 pode ficar abaixo do custo (a tarifa muda); segue procurando dali para cima (E4).
        if (conferidor && !(await conferidor.cobre(PRECO_MIN_PROMOCAO))) {
          a = await ateQuantoDescer({ piso: Math.max(piso, PRECO_MIN_PROMOCAO), custo, aliquotaPct, min: PRECO_MIN_PROMOCAO, max, modo: cad.modo }, tarifaNo);
        }
      }
      ate = a;
    } catch (e) {
      // sem "até quanto"; o líquido no preço avaliado continua válido
      console.warn('[promocoes] até quanto indisponível', { ml_item_id: it.ml_item_id, variation_id: c.variation_id, erro: mensagem(e) });
    }
  }
  const calculado = {
    ...base, comissao_pct: t.comissao.percentual, comissao_fixa: t.comissao.fixa, frete: t.frete,
    aliquota_pct: aliquotaPct, liquido, ate_quanto: ate.valor, ate_quanto_motivo: ate.motivo,
  };
  if (piso == null) { // só em preco_venda: sem PRECO não há régua, mas prejuízo continua 🔴
    return [liquido < custo ? { ...calculado, semaforo: 'vermelho' } : { ...calculado, semaforo: 'indisponivel', motivo: 'sem_preco_minimo' }, null];
  }
  return [{ ...calculado, semaforo: semaforo(liquido, piso, custo, precoVenda ? { modo: cad.modo, preco } : undefined) }, conferidor];
}

/**
 * preco_venda (ADR-0212 E4): o "até quanto" da linha é o maior entre as cores, e tem de servir a todas. Cada cor
 * confere esse preço na tarifa dela; a que não cobre o custo sobe a linha para o "até quanto" dela a partir dali
 * (máx. 3 voltas). Conferido → o mesmo valor em todas as cores; sem convergir ou com tarifa em falha → sem "até quanto".
 */
export async function conferirAteDaLinha(projecao: ProjecaoCor[], conf: (Conferidor | null)[]): Promise<void> {
  if (projecao.some((c) => c.motivo?.startsWith('kit_') || c.motivo === 'sem_preco_minimo')) return; // linha travada
  const idx = conf.flatMap((c, i) => (c ? [i] : []));
  if (idx.some((i) => projecao[i].ate_quanto_motivo === 'nenhum')) return;
  const valores = idx.map((i) => projecao[i].ate_quanto).filter((v): v is number => v != null);
  if (!valores.length) return; // todas "qualquer" (ou sem cálculo): nada a subir
  const gravar = (valor: number | null) => {
    for (const i of idx) projecao[i] = { ...projecao[i], ate_quanto: valor, ate_quanto_motivo: null };
  };
  let v = Math.max(...valores);
  try {
    for (let volta = 0; volta < 3; volta++) {
      let subiu = false;
      for (const i of idx) {
        if (await conf[i]!.cobre(v)) continue;
        const r = await conf[i]!.desde(v);
        if (r.motivo === 'nenhum') { projecao[i] = { ...projecao[i], ate_quanto: null, ate_quanto_motivo: 'nenhum' }; return; }
        if (r.valor == null || r.valor <= v) return gravar(null);
        v = r.valor;
        subiu = true;
      }
      if (!subiu) return gravar(v);
    }
    gravar(null);
  } catch (e) {
    console.warn('[promocoes] até quanto da linha indisponível', { erro: mensagem(e) });
    gravar(null);
  }
}

export async function projetarItem(
  it: ItemPromocaoML, ml: ItemML | null, cad: Cadastro, aliq: Aliquotas, tarifaEm: (q: QueryTarifa) => Promise<Tarifa>,
): Promise<LinhaItem> {
  const preco = precoAvaliado(it);
  const cores = ml && ml.variacoes.length
    ? ml.variacoes.map((v) => ({ variation_id: v.variation_id, cor: v.cor, sku: v.sku ?? ml.sku, gtin: v.gtin ?? ml.gtin, unidades: v.unidades ?? ml.unidades }))
    : [{ variation_id: null, cor: null, sku: ml?.sku ?? null, gtin: ml?.gtin ?? null, unidades: ml?.unidades ?? null }];
  const projecao: ProjecaoCor[] = [];
  const conferidores: (Conferidor | null)[] = [];
  for (const c of cores) {
    const [cor, conf] = await projetarCor(it, ml, c, cad, aliq, preco, tarifaEm);
    projecao.push(cor);
    conferidores.push(conf);
  }
  if (cad.modo === 'preco_venda') await conferirAteDaLinha(projecao, conferidores);
  return {
    ...it,
    titulo: ml?.titulo ?? null, thumbnail: ml?.thumbnail ?? null, permalink: ml?.permalink ?? null,
    anuncio_criado_em: ml?.criado_em ?? null,
    listing_type_id: ml?.listing_type_id ?? null, preco_avaliado: preco, projecao, anuncio_normal_id: null,
    pior_semaforo: semaforoDaLinha(projecao, projecao.map((p) => p.semaforo)),
  };
}

export async function sincronizarLista(
  deps: DepsLista, ctx: { orgId: string; rodada: string },
): Promise<{ estado: EstadoSync; enfileiradas: string[] }> {
  try {
    if (!(await deps.lerAliquotas())) {
      await deps.gravarEstado({ estado: 'erro', erro: MSG_ALIQUOTA });
      return { estado: 'erro', enfileiradas: [] };
    }
    let promos: PromocaoML[];
    try {
      promos = await deps.listarPromocoes();
    } catch (e) {
      if (!(e instanceof SemAcessoPromocoes)) throw e;
      await deps.gravarEstado({ estado: 'sem_acesso', erro: e.message });
      return { estado: 'sem_acesso', enfileiradas: [] };
    }
    if (promos.length) await deps.gravarPromocoes(promos);
    await deps.encerrarAusentes(promos.map((p) => p.id));
    try {
      await deps.avisar();
    } catch (e) {
      console.error('[promocoes] alertas falharam (sync mantido):', e);
    }
    try {
      await deps.enfileirarDescoberta({
        etapa: 'descoberta', org_id: ctx.orgId, rodada: ctx.rodada, scroll_id: null,
        listadas: promos.map((p) => p.id), achadas: [], falhas: 0,
      });
    } catch (e) {
      console.error('[promocoes] descoberta não enfileirada (sync mantido):', e);
    }
    if (!promos.length) {
      await deps.gravarEstado({ estado: 'sem_promocoes' });
      return { estado: 'sem_promocoes', enfileiradas: [] };
    }
    const enfileiradas: string[] = [];
    for (const p of promos) {
      if (TIPOS_CUPOM.has(p.tipo) || (p.status !== 'pending' && p.status !== 'started')) continue;
      if (!(await deps.reservarLeitura(p.id, ctx.rodada))) continue; // já em leitura por outra rodada
      await deps.enfileirar({ etapa: 'promocao', org_id: ctx.orgId, promocao_id: p.id, tipo: p.tipo, rodada: ctx.rodada, cursor: null });
      enfileiradas.push(p.id);
    }
    await deps.gravarEstado({ estado: 'ok' });
    return { estado: 'ok', enfileiradas };
  } catch (e) {
    await deps.gravarEstado({ estado: 'erro', erro: mensagem(e) });
    throw e;
  }
}

/** O PostgREST devolve timestamptz como `…+00:00`; a mensagem leva `…Z`. Compara o instante, nunca o texto. */
export function mesmaRodada(a: string | null, b: string): boolean {
  return a != null && Date.parse(a) === Date.parse(b);
}

/**
 * Uma oferta por anúncio: na Relâmpago o ML lista o mesmo item 2× (oferta genérica com stock + oferta por
 * horário), e o upsert por (org, promoção, item) recusa o lote inteiro. Fica a oferta em que já participa;
 * entre iguais, a de menor preço avaliado (pior caso de margem). O estoque vem da irmã quando faltar.
 */
export function umaOfertaPorAnuncio(itens: ItemPromocaoML[], relampago = false): ItemPromocaoML[] {
  const m = new Map<string, ItemPromocaoML>();
  const melhor = (a: ItemPromocaoML, b: ItemPromocaoML) => {
    if (ehParticipando(a.status) !== ehParticipando(b.status)) return ehParticipando(a.status) ? a : b;
    const pa = precoAvaliado(a), pb = precoAvaliado(b);
    return pb != null && (pa == null || pb < pa) ? b : a;
  };
  for (const it of itens) {
    const ant = m.get(it.ml_item_id);
    if (!ant) { m.set(it.ml_item_id, it); continue; }
    const v = melhor(ant, it), o = v === ant ? it : ant;
    // Relâmpago (emenda 2026-11-08 (2)): uma oferta por horário. Participando + convite → a linha segue participando
    // e leva o convite junto (vira faixa no sync).
    const convite = relampago && ehParticipando(v.status)
      ? v.convite ?? o.convite ?? (o.status === 'candidate' ? o : undefined) : undefined;
    m.set(it.ml_item_id, {
      ...v, ...(convite ? { convite } : {}),
      estoque_min: v.estoque_min ?? o.estoque_min, estoque_max: v.estoque_max ?? o.estoque_max,
    });
  }
  return [...m.values()];
}

/** Participando com convite de outro horário: faixa, teto, sugerido e estoque mínimo do convite na linha participando. */
export function comConviteRelampago(it: ItemPromocaoML, o: OfertaRelampago | null): ItemPromocaoML {
  if (!it.convite) return it;
  const { convite, ...linha } = it;
  const c = comOfertaRelampago(convite, o);
  return {
    ...linha, convite_aberto: true, preco_min: c.preco_min, preco_max: c.preco_max, preco_sugerido: c.preco_sugerido,
    estoque_min: c.estoque_min, estoque_max: c.estoque_max,
  };
}

/**
 * Convidado da Relâmpago: max e sugerido só da visão por item; min = o maior das duas visões (conservador);
 * o `price` do convite não é preço exibível (spike 02/11) → null, mas é o teto crível (08/11) e limita max/sugerido. Sem visão por item a linha fica sem faixa (⚪).
 */
export function comOfertaRelampago(it: ItemPromocaoML, o: OfertaRelampago | null): ItemPromocaoML {
  if (it.status !== 'candidate') return it;
  const mins = [it.preco_min, o?.preco_min].filter((n): n is number => n != null);
  // Teto crível (08/11): o price do convite = 97% do preço próprio (com PRICE_DISCOUNT); acima → ERROR_CREDIBILITY.
  const min = mins.length ? Math.max(...mins) : null;
  const teto = o?.preco_max == null ? null : Math.min(o.preco_max, it.preco_promo ?? Infinity);
  // Faixa invertida (teto < mínimo): nenhum preço passa → sem faixa (⚪), como sem visão por item.
  const max = teto !== null && min !== null && teto < min ? null : teto;
  const sug = max === null ? null : o?.preco_sugerido == null ? null : Math.min(o.preco_sugerido, max);
  return { ...it, preco_promo: null, preco_min: min, preco_max: max, preco_sugerido: sug };
}

const porId = (a: ItemPromocaoML, b: ItemPromocaoML) => (a.ml_item_id < b.ml_item_id ? -1 : a.ml_item_id > b.ml_item_id ? 1 : 0);

export async function sincronizarPromocao(
  deps: DepsLeitura, msg: MsgLeitura, opts: { limiteMs: number; lote: number; concorrencia: number; maxItens: number },
): Promise<{ resultado: 'concluida' | 'continua' | 'obsoleta' | 'erro'; processados: number }> {
  const inicio = deps.agora();
  if (!mesmaRodada(await deps.rodadaEmCurso(), msg.rodada)) return { resultado: 'obsoleta', processados: 0 };
  let feitos = 0;
  try {
    const aliq = await deps.lerAliquotas();
    if (!aliq) {
      await deps.falhar(MSG_ALIQUOTA);
      return { resultado: 'erro', processados: 0 };
    }
    // Cursor = último ml_item_id processado; a comparação é a mesma da ordenação (code units).
    const todos = umaOfertaPorAnuncio(await deps.listarItens(), msg.tipo === 'LIGHTNING').sort(porId);
    const campanha = new Map(todos.map((x) => [x.ml_item_id, x]));
    const pendentes = todos.filter((x) => msg.cursor == null || x.ml_item_id > msg.cursor);
    const cadastro = await deps.carregarCadastro();
    while (feitos < pendentes.length) {
      // Posse antes de cada lote: uma cadeia velha nunca escreve por cima de uma rodada nova.
      if (!mesmaRodada(await deps.rodadaEmCurso(), msg.rodada)) return { resultado: 'obsoleta', processados: feitos };
      // Teto por contagem (ADR-0173 §4): o Supabase derruba por CPU (2 s), não por relógio; o relógio fica de reserva.
      if (feitos > 0 && (feitos >= opts.maxItens || deps.agora() - inicio > opts.limiteMs)) {
        await deps.continuar(pendentes[feitos - 1].ml_item_id);
        return { resultado: 'continua', processados: feitos };
      }
      const lote = pendentes.slice(feitos, feitos + Math.min(opts.lote, opts.maxItens - feitos));
      const ids = lote.map((x) => x.ml_item_id);
      const ml = new Map(await deps.buscarItensML(ids));
      const faltam = relacionadosFaltando(ids, ml, campanha);
      if (faltam.length) for (const [k, v] of await deps.buscarItensML(faltam)) ml.set(k, v);
      const papeis = lote.map((it) => ({ it, par: papelNoPar(it.ml_item_id, ml, campanha) }));
      const visiveis = papeis.filter((x) => x.par.papel !== 'normal_escondido');
      // O normal do catálogo mesclado também sai: num lote anterior o ML pode não ter devolvido o catálogo
      // (code ≠ 200) e o normal ficou gravado solto, já atrás do cursor.
      const escondidos = [...new Set(papeis.flatMap((x) =>
        x.par.papel === 'normal_escondido' ? [x.it.ml_item_id] : x.par.papel === 'catalogo' ? [x.par.normal.id] : []))];
      const linhas = await emParalelo(visiveis, opts.concorrencia, async ({ it: bruto, par }) => {
        let it = bruto;
        if (msg.tipo === 'LIGHTNING') {
          // Falha degrada só a linha (sem faixa → ⚪); nunca derruba a rodada.
          const o = it.status === 'candidate' || it.convite
            ? await deps.ofertaRelampago(it.ml_item_id).catch((e) => {
              console.warn('[promocoes] visão por item da Relâmpago indisponível', { ml_item_id: it.ml_item_id, erro: mensagem(e) });
              return null;
            })
            : null;
          it = it.convite ? comConviteRelampago(it, o) : comOfertaRelampago(it, o);
        }
        const l = await projetarItem(it, ml.get(it.ml_item_id) ?? null, cadastro, aliq, (q) => deps.tarifaEm(q));
        if (par.papel !== 'catalogo') return l;
        const n = par.normal;
        return { ...l, titulo: n.titulo, thumbnail: n.thumbnail, permalink: n.permalink, anuncio_normal_id: n.id };
      });
      // O lote leva segundos: reconfere a posse logo antes de escrever.
      if (!mesmaRodada(await deps.rodadaEmCurso(), msg.rodada)) return { resultado: 'obsoleta', processados: feitos };
      if (linhas.length) await deps.gravarLote(linhas);
      // Uma tentativa anterior desta rodada pode ter gravado o normal (mesmo sincronizado_em: o concluir não apaga).
      if (escondidos.length) await deps.removerItens(escondidos);
      feitos += lote.length;
    }
    if (!(await deps.concluir())) return { resultado: 'obsoleta', processados: feitos };
    return { resultado: 'concluida', processados: feitos };
  } catch (e) {
    await deps.falhar(mensagem(e));
    return { resultado: 'erro', processados: feitos };
  }
}

/**
 * Descoberta de campanhas que a lista da conta omite (convite aberto): varre os anúncios ativos, lê a visão por
 * anúncio e leva à leitura normal as promoções ausentes de `msg.listadas`. Uma página por mensagem (continuação).
 */
export async function descobrirPromocoes(
  deps: DepsDescoberta, msg: MsgDescoberta, opts: { concorrencia: number },
): Promise<{ resultado: 'obsoleta' | 'continua' | 'concluida'; achadas?: number; falhas?: number }> {
  if (!mesmaRodada(await deps.rodadaDaLista(), msg.rodada)) return { resultado: 'obsoleta' };
  const { ids, scrollId } = await deps.listarAtivos(msg.scroll_id);
  const listadas = new Set(msg.listadas);
  const achadas = new Map(msg.achadas.map((a) => [a.id, a]));
  let falhas = msg.falhas;
  await emParalelo(ids, opts.concorrencia, async (itemId) => {
    try {
      for (const p of await deps.promocoesDoAnuncio(itemId)) if (!listadas.has(p.id)) achadas.set(p.id, p);
    } catch (e) {
      if (e instanceof SemAcessoPromocoes) throw e;
      falhas++;
      console.warn('[promocoes] visão por anúncio indisponível', { ml_item_id: itemId, erro: mensagem(e) });
    }
  });
  if (ids.length && scrollId) {
    await deps.continuar({ ...msg, scroll_id: scrollId, achadas: [...achadas.values()], falhas });
    return { resultado: 'continua' };
  }
  const gravadas: string[] = [];
  for (const { id, tipo } of achadas.values()) {
    try {
      const p = await deps.lerPromocao(id, tipo);
      if (!p || (p.status !== 'pending' && p.status !== 'started')) continue;
      await deps.gravarDescoberta(p);
      gravadas.push(id);
      if (await deps.reservarLeitura(id, msg.rodada)) {
        await deps.enfileirarLeitura({ etapa: 'promocao', org_id: msg.org_id, promocao_id: id, tipo, rodada: msg.rodada, cursor: null });
      }
    } catch (e) {
      if (e instanceof SemAcessoPromocoes) throw e;
      falhas++;
      console.warn('[promocoes] promoção descoberta não lida', { promocao_id: id, erro: mensagem(e) });
    }
  }
  // Com falha, dado velho é melhor que esconder convite válido: nada é encerrado.
  if (falhas === 0) await deps.encerrarDescobertasAusentes(gravadas);
  return { resultado: 'concluida', achadas: achadas.size, falhas };
}
