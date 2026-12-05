// Pedido de preço por agente (ADR-0214, Ruling R3): IO real de `DepsPedido`, sem conta própria. A abertura e a aprovação
// (edge `operacoes-massa`) reusam as mesmas quatro deps, sem cota (`cota` null: roda na sessão do administrador, §6).
// Tudo fechado na org: service role, RLS não protege. Uma instância = uma chamada; ML, item, vivo, preço do comprador
// e cadastro são lidos uma vez (o núcleo chama `margemNoPreco` duas vezes: depois e antes).
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { detalheEquilibrioDoMlb } from '../ads/campanhas.ts';
import { resolverConexaoEstrita } from '../canais/conexao.ts';
import { criarLeitorPreco, type PrecoComprador } from '../ml/preco-comprador.ts';
import { getValidAccessTokenConexao } from '../ml/token.ts';
import { configAtacado, criarAvaliador, depsPreview, flagsDe, ofertasBanco } from '../operacoes/reajuste/deps.ts';
import { motivoInelegivel } from '../operacoes/reajuste/elegibilidade.ts';
import { SemAcessoStatusML } from '../operacoes/ml-status.ts';
import { criarClienteReajusteML, SemAcessoAtacadoML } from '../operacoes/reajuste/ml.ts';
import { unirOfertas } from '../operacoes/reajuste/ofertas.ts';
import type { DepsAbrir, DepsPortoes, PedidoAgente } from '../operacoes/reajuste/pedido-agente.ts';
import type { DepsPreview } from '../operacoes/reajuste/preview.ts';
import type { FaixaPreco, OfertaVigente, VivoItem } from '../operacoes/reajuste/tipos.ts';
import { lerModoPiso } from '../preco/modo-piso.ts';
import type { Cadastro } from '../promocoes/cadastro.ts';
import { carregarCadastro, criarTarifaEm, type Cx, lerAliquotas } from '../promocoes/deps.ts';
import { buscarItensML, criarGetJson } from '../promocoes/ml.ts';
import type { QueryTarifa } from '../promocoes/sincronizar.ts';
import type { Aliquotas, ItemML, Tarifa } from '../promocoes/tipos.ts';
import type { LinhaConexao } from './credencial.ts';
import { criadorAdminAtivo, mlbsDoCadastro, orgAtivaComModulo } from './deps-banco.ts';
import { comDiagnostico } from './diagnostico-tarifa.ts';
import { aliquotasValidas, tarifaValida } from './margens.ts';
import type { DepsPedido, FotoPedido } from './pedido-preco.ts';
import { soDoVendedor } from './so-do-vendedor.ts';

/** A org não tem conta ML conectada: a edge responde `sem_conexao_ml`. */
export class SemConexaoML extends Error {}
/** Cota diária do agente esgotada (ou Redis fora): a edge responde o estado, como nas ferramentas de margem. */
export class CotaEsgotada extends Error {
  constructor(readonly estado: 'limite_leituras' | 'limite_tarifas' | 'indisponivel') { super(estado); }
}
type Reserva = 'ok' | 'limite' | 'falha';
export type CotaML = { leituras(n: number): Promise<Reserva>; tarifas(n: number): Promise<Reserva> };
export type ConexaoAgente = Pick<LinhaConexao, 'id' | 'org_id' | 'criada_por' | 'permissoes'>;
export type DepsPedidoML = Omit<DepsPedido, 'reservar' | 'preparar'> & {
  /** Preço base (vivo) e do comprador lidos nesta instância; null se algum não foi lido. Uma instância nova = leitura nova. */
  precosAgora(mlb: string): Promise<{ preco_base: number; preco_comprador: number } | null>;
};
/** Leituras memorizadas da instância, para a abertura (`preview_pedido`) montar o preview do Reajustar sem reler o ML. */
export type LeiturasPedido = {
  /** Põe em voo, em paralelo, as leituras da abertura; quem decide espera cada uma na ordem de sempre. */
  preler(mlb: string): void;
  vivo(mlb: string): Promise<VivoItem>;
  ofertas(mlb: string): Promise<OfertaVigente[] | null>;
  ofertasBanco(mlbs: string[]): Promise<Map<string, OfertaVigente[]>>;
  /** Faixas vivas no modo estrito (portão de atacado). */
  faixas(mlb: string): Promise<FaixaPreco[] | null>;
  item(mlb: string): Promise<ItemML | null>;
  cadastro(): Promise<[Cadastro, Aliquotas | null]>;
  /** Tarifa fresca, uma consulta por (preço, categoria, tipo, dimensão) na instância. */
  tarifa(q: QueryTarifa): Promise<Tarifa>;
};

const MOTIVO: Record<string, string> = {
  sem_cadastro: 'Anúncio sem cadastro no PubliAI.',
  pacote_a_conferir: 'Pacote (kit) com custo a conferir no cadastro.',
  sem_custo: 'Custo do produto ausente no cadastro.',
  sem_origem: 'Origem (nacional ou importado) ausente no cadastro.',
  sem_dimensao: 'Dimensões ou peso ausentes no cadastro.',
  sem_preco: 'Preço inválido.',
  sem_categoria: 'Categoria ou tipo do anúncio não lidos do Mercado Livre.',
  erro_tarifa: 'Não foi possível consultar comissão e frete no Mercado Livre.',
};
const SEM_NUMERO = 'Margem não calculada.';
const SEM_ALIQUOTA = 'Alíquotas de imposto da loja não confirmadas.';
const SEM_PRECO_COMPRADOR = 'Não foi possível ler o preço que o comprador paga.';
const SEM_ANUNCIO = 'Não foi possível ler o anúncio no Mercado Livre.';
const FORA = {
  semProduto: 'Anúncio sem produto no cadastro.',
  catalogo: 'Anúncio de catálogo ou com par de catálogo não entra no pedido de preço.',
  cores: 'Anúncio com mais de uma cor não entra no pedido de preço.',
  semCasamento: 'Não foi possível casar as cores do anúncio com o cadastro.',
  atacado: 'Anúncio com atacado não entra no pedido de preço.',
  atacadoNoML: 'O anúncio tem preço de atacado no Mercado Livre.',
  atacadoInconclusivo: 'Não foi possível conferir o atacado no Mercado Livre.',
};

const precoBaseDe = (v: VivoItem) => {
  const p = v.variacoes ? v.variacoes[0].preco : v.preco;
  return p != null && Number.isFinite(p) && p >= 0.01 ? p : null;
};

/** `publiai_pedir_preco` na edge: sem conexão ML, conta sem acesso no ML (401, ex.: token vencido na leitura do atacado)
 *  e cota do agente esgotada viram estado, como nas ferramentas de margem; o resto sobe (`indisponivel`). */
export async function comPedido<T>(fn: () => Promise<T>) {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof SemConexaoML || e instanceof SemAcessoStatusML) return { estado: 'sem_conexao_ml' } as const;
    if (e instanceof CotaEsgotada) return { estado: e.estado };
    throw e;
  }
}

/** Uma leitura por chave na instância; falha fica memorizada (a chamada inteira desiste). */
function memo<T>() {
  const m = new Map<string, Promise<T>>();
  return (k: string, f: () => Promise<T>) => { let p = m.get(k); if (!p) m.set(k, p = f()); return p; };
}

/** `cota` null = sem débito (abertura e aprovação no app). Com cota: 1 leitura por GET no ML (item, vivo, ofertas, faixas,
 *  preço do comprador) e 2 tarifas por cor a cada `margemNoPreco`, como a simulação. Reserva antes de tocar o token. */
export function criarDepsPedido(
  admin: SupabaseClient, orgId: string, conexao: ConexaoAgente, cota: CotaML | null = null,
): DepsPedidoML & { leituras: LeiturasPedido } {
  // Pedido, conexão e operação sempre com o mesmo org_id (ADR §4).
  if (conexao.org_id !== orgId) throw new Error('agentes.pedido.org_divergente');
  const reservar = async (tipo: 'leituras' | 'tarifas', n: number) => {
    if (!cota) return;
    const r = await cota[tipo](n);
    if (r !== 'ok') throw new CotaEsgotada(r === 'limite' ? `limite_${tipo}` : 'indisponivel');
  };
  type ML = {
    cx: { orgId: string; mlUserId: string; token: string }; vendedor: ReturnType<typeof soDoVendedor>;
    preco: ReturnType<typeof criarLeitorPreco>; reajuste: ReturnType<typeof criarClienteReajusteML>;
  };
  let ml: Promise<ML> | null = null;
  // Mesmo getter de token da edge (`depsMargens`): nada muda na renovação.
  const doML = () => ml ??= (async () => {
    const c = await resolverConexaoEstrita(admin, orgId, 'mercado_livre');
    if (!c?.contaExternaId) throw new SemConexaoML();
    const token = await getValidAccessTokenConexao(c);
    return {
      cx: { orgId, mlUserId: c.contaExternaId, token }, vendedor: soDoVendedor(criarGetJson(token), c.contaExternaId),
      preco: criarLeitorPreco(token), reajuste: criarClienteReajusteML(token),
    };
  })();
  let base: Promise<[Cadastro, Aliquotas | null]> | null = null;
  const cadastro = () => base ??= Promise.all([carregarCadastro(admin, orgId), lerAliquotas(admin, orgId)]);

  const itens = memo<ItemML | null>();
  /** Item pelo `get` que confere o vendedor (emenda 2): só MLB da conta da conexão. */
  const item = (mlb: string) => itens(mlb, async () => {
    await reservar('leituras', 1);
    return (await buscarItensML((await doML()).vendedor, [mlb])).get(mlb) ?? null;
  });
  const vivos = memo<VivoItem>();
  /** Mesma leitura do preview do Reajustar: o preço base daqui é o `preco_anterior` que a abertura compara. */
  const vivo = (mlb: string) => vivos(mlb, async () => {
    await reservar('leituras', 1);
    return (await doML()).reajuste.lerVivo(mlb);
  });
  const precos = memo<PrecoComprador | null>();
  const precoComprador = (mlb: string) => precos(mlb, async () => {
    await reservar('leituras', 1);
    return (await (await doML()).preco.lerPrecos([mlb])).get(mlb) ?? null;
  });
  // Cada método abaixo lê uma vez por instância (cada caminho já chamava uma vez só): a abertura compartilha com o preview.
  const ofertasMl = memo<OfertaVigente[] | null>();
  const ofertasML = (mlb: string) => ofertasMl(mlb, async () => {
    await reservar('leituras', 1);
    return (await doML()).reajuste.lerOfertas(mlb);
  });
  const bancos = memo<Map<string, OfertaVigente[]>>();
  const ofertasDoBanco = (mlbs: string[]) => bancos(mlbs.join(','), () => ofertasBanco(admin, orgId, mlbs));
  const estritas = memo<FaixaPreco[] | null>();
  const faixasEstritas = (mlb: string) => estritas(mlb, async () => {
    await reservar('leituras', 1);
    return (await doML()).reajuste.lerFaixas(mlb, { estrito: true });
  });
  // Tarifa fresca sem retentativa: 2 consultas por cor é teto real (ADR-0210).
  let frescaEm: Promise<(q: QueryTarifa) => Promise<Tarifa>> | null = null;
  const tarifas = memo<Tarifa>();
  const tarifaFresca = (q: QueryTarifa) => {
    const dim = q.dim ? `${q.dim.altura_cm}x${q.dim.largura_cm}x${q.dim.comprimento_cm}x${q.dim.peso_gramas}` : 'padrao';
    return tarifas(`${q.preco.toFixed(2)}:${q.categoria}:${q.listingType}:${dim}`, async () => {
      frescaEm ??= doML().then((m) => comDiagnostico(criarTarifaEm(m.cx, { fresco: true, semRetentativa: true })));
      return (await frescaEm)(q);
    });
  };
  const leituras: LeiturasPedido = {
    preler(mlb) {
      for (const p of [item(mlb), vivo(mlb), precoComprador(mlb), cadastro(), ofertasML(mlb), ofertasDoBanco([mlb]), faixasEstritas(mlb)]) {
        p.catch(() => {}); // erro fica no memo e sobe para quem esperar a leitura
      }
    },
    vivo, ofertas: ofertasML, ofertasBanco: ofertasDoBanco, faixas: faixasEstritas, item, cadastro, tarifa: tarifaFresca,
  };

  return {
    leituras,
    async precosAgora(mlb) {
      const [v, lido] = await Promise.all([vivo(mlb), precoComprador(mlb)]);
      const base = precoBaseDe(v);
      return base == null || !lido ? null : { preco_base: base, preco_comprador: lido.preco };
    },

    async doVendedor(mlb) {
      // Banco antes do ML: MLB que o PubliAI não publica na org nunca toca token nem cota.
      if (!(await mlbsDoCadastro(admin, orgId, [mlb])).has(mlb)) return false;
      return (await item(mlb)) != null;
    },

    async elegibilidade(mlb) {
      const v = await vivo(mlb);
      const { data: pai, error } = await admin.rpc('reajuste_codigo_pai', { p_org: orgId, p_ml_item: mlb });
      if (error) throw new Error('agentes.pedido.codigo_pai');
      const codigoPai = typeof pai === 'string' && pai ? pai : null;
      const f = (await flagsDe(admin, orgId, [{ ml: mlb, pai: codigoPai ?? '' }])).get(mlb)!;
      // ponytail: ofertas `[]` aqui de propósito — com null `motivoInelegivel` diria "inconclusiva" antes de família e
      // migração; quem decide oferta é o passo seguinte do núcleo (`ofertasAoVivo`).
      const motivo = motivoInelegivel({
        vivo: v, ehKit: f.ehKit, ofertas: [], familiaPublicando: f.familiaPublicando, migracaoPxv: f.migracaoPxv,
      });
      if (motivo) return motivo;
      if (!codigoPai) return FORA.semProduto;
      // `motivoInelegivel` aceita catálogo e par único (ADR-0196); o pedido não.
      if (v.catalog_listing || v.relacoes.length > 0) return FORA.catalogo;
      if ((v.variacoes?.length ?? 0) > 1) return FORA.cores;
      const { data: casadas, error: e2 } = await admin.rpc('reajuste_variacoes_do_mlb', {
        p_org: orgId, p_codigo_pai: codigoPai, p_ml_item: mlb, p_ml_variation_ids: v.variacoes ? v.variacoes.map((x) => x.id) : [],
      });
      if (e2) throw new Error('agentes.pedido.variacoes');
      const linhas = (casadas ?? []) as { variacao_id: string | null }[];
      if (!linhas.length || linhas.some((l) => !l.variacao_id)) return FORA.semCasamento;
      // Atacado do produto ou da cor; cor com `[]` explícito é "sem atacado".
      const config = await configAtacado(admin, orgId, [...new Set(linhas.map((l) => l.variacao_id as string))]);
      if (config.divergente || (config.faixas?.length ?? 0) > 0) return FORA.atacado;
      // Atacado criado direto no ML não está na configuração local: as faixas vivas decidem (mesmo leitor do executor).
      // 403 só nesta leitura não pede reconexão: é inconclusivo e fecha o pedido pelo mesmo caminho do null. 401 (token)
      // sobe: reconectar recupera o pedido.
      const vivas = await faixasEstritas(mlb).catch((e) => {
        if (e instanceof SemAcessoAtacadoML && e.status === 403) return null;
        throw e;
      });
      if (vivas == null) return FORA.atacadoInconclusivo;
      if (vivas.length > 0) return FORA.atacadoNoML;
      return null;
    },

    async ofertasAoVivo(mlb) {
      const [doMl, banco] = await Promise.all([ofertasML(mlb), ofertasDoBanco([mlb])]);
      return unirOfertas([doMl, banco.get(mlb) ?? null]);
    },

    async margemNoPreco(mlb, preco, opts) {
      const it = await item(mlb);
      if (!it) return { motivo: SEM_ANUNCIO };
      const [v, lido, [cad, aliq]] = await Promise.all([vivo(mlb), precoComprador(mlb), cadastro()]);
      if (!aliquotasValidas(aliq)) return { motivo: SEM_ALIQUOTA };
      // Nunca o `price` do item no lugar do preço do comprador (ADR-0210, emenda 5).
      if (!lido) return { motivo: SEM_PRECO_COMPRADOR };
      const precoBase = precoBaseDe(v);
      if (precoBase == null) return { motivo: SEM_ANUNCIO };
      try {
        await reservar('tarifas', 2 * Math.max(1, it.variacoes.length));
      } catch (e) {
        // O "antes" é só exibição: sem cota ele fica sem número, o pedido já validado segue (Task 3).
        if (!opts.fresca && e instanceof CotaEsgotada) return { motivo: SEM_NUMERO };
        throw e;
      }
      // Tarifa fresca na abertura (`fresca`, memorizada na instância); sem retentativa: 2 consultas por cor é teto real (ADR-0210).
      const bruta = opts.fresca ? tarifaFresca : comDiagnostico(criarTarifaEm((await doML()).cx, { fresco: false, semRetentativa: true }));
      // Comissão ausente nunca vira zero (inflaria a margem): mesma guarda da simulação.
      const tarifa = async (q: QueryTarifa): Promise<Tarifa> => {
        const t = await bruta(q);
        if (!tarifaValida(t)) throw new Error('tarifa_invalida');
        return t;
      };
      const det = await detalheEquilibrioDoMlb(it, preco, cad, aliq, tarifa);
      const p = det.pior;
      if (det.motivo || !p || det.acosPct == null) return { motivo: MOTIVO[det.motivo ?? ''] ?? SEM_NUMERO };
      // Origem nunca presumida: a da variação que o cálculo usou.
      const origem = cad.porId.get(p.variacao_id)?.origem ?? null;
      if (!origem) return { motivo: MOTIVO.sem_origem };
      if (![det.acosPct, p.custo, p.comissao, p.frete].every(Number.isFinite)) return { motivo: SEM_NUMERO };
      // Uma cor só (elegibilidade): a pior é a única.
      const foto: FotoPedido = {
        preco_comprador: lido.preco, preco_base: precoBase, status: v.status, lido_em: lido.lidoEm,
        cores: [{
          variacao_id: p.variacao_id, custo: p.custo, origem, aliquota_pct: aliq[origem], comissao: p.comissao,
          frete: p.frete, margem_pct: p.margemPct, liquido: p.liquido,
        }],
      };
      return { foto, margem_pct: det.acosPct, roas_minimo: det.acosPct > 0 ? 100 / det.acosPct : null };
    },
  };
}

/** Portões e recálculo do pedido no app (`operacoes-massa`) e no executor (ADR-0214 §5): banco fechado na org, ML da
 *  conexão do pedido sem cota (§6). Uma instância por requisição: as leituras no ML são memorizadas nela. */
export function depsPortoesPedido(
  admin: SupabaseClient, orgId: string,
): DepsPortoes & Pick<DepsAbrir, 'fechar'> & { leituras(conexaoId: string): Promise<LeiturasPedido> } {
  const conexoes = memo<LinhaConexao | null>();
  const lerConexao = (org: string, id: string) => conexoes(`${org}:${id}`, async () => {
    const { data, error } = await admin.from('agente_conexoes').select('id, org_id, expira_em, revogada_em, permissoes, criada_por')
      .eq('org_id', org).eq('id', id).maybeSingle();
    if (error) throw new Error('agentes.pedido.conexao');
    return (data as LinhaConexao | null) ?? null;
  });
  const mls = new Map<string, DepsPedidoML>();
  const instancias = new Map<string, Promise<ReturnType<typeof criarDepsPedido>>>();
  const instancia = (conexaoId: string) => {
    let i = instancias.get(conexaoId);
    if (!i) {
      instancias.set(conexaoId, i = lerConexao(orgId, conexaoId).then((c) => {
        if (!c) throw new Error('agentes.pedido.conexao_ausente');
        return criarDepsPedido(admin, orgId, c);
      }));
    }
    return i;
  };
  return {
    agora: () => new Date(),
    async lerPedido(org, id) {
      const { data, error } = await admin.from('agente_pedidos_preco')
        .select('id, conexao_id, ml_item_id, preco_pedido, foto, estado, motivo, expira_em, operacao_id')
        .eq('org_id', org).eq('id', id).maybeSingle();
      if (error) throw new Error('agentes.pedido.ler');
      return data ? { ...(data as unknown as PedidoAgente), preco_pedido: Number(data.preco_pedido) } : null;
    },
    lerConexao,
    criadorAdminAtivo: (org, criadaPor) => criadorAdminAtivo(admin, org, criadaPor),
    orgAtivaComModulo: (org) => orgAtivaComModulo(admin, org),
    ml(conexaoId) {
      let d = mls.get(conexaoId);
      if (!d) {
        const inner = instancia(conexaoId);
        d = {
          doVendedor: async (mlb) => (await inner).doVendedor(mlb),
          elegibilidade: async (mlb) => (await inner).elegibilidade(mlb),
          ofertasAoVivo: async (mlb) => (await inner).ofertasAoVivo(mlb),
          margemNoPreco: async (mlb, preco, opts) => (await inner).margemNoPreco(mlb, preco, opts),
          precosAgora: async (mlb) => (await inner).precosAgora(mlb),
        };
        mls.set(conexaoId, d);
      }
      return d;
    },
    leituras: async (conexaoId) => (await instancia(conexaoId)).leituras,
    async fechar(org, id, estado, motivo) {
      const { error } = await admin.from('agente_pedidos_preco')
        .update({ estado, motivo, ...(estado === 'expirado' ? {} : { decidido_em: new Date().toISOString() }) })
        .eq('org_id', org).eq('id', id).eq('estado', 'pendente');
      if (error) throw new Error('agentes.pedido.fechar');
    },
  };
}

/** Preview do Reajustar na abertura do pedido (ADR-0214 §5, passo 5) sobre as leituras da mesma instância dos portões e do
 *  recálculo: vivo, ofertas (ML e banco), faixas, item, cadastro e tarifa fresca lidos uma vez só. As faixas estritas, quando
 *  lidas, são as mesmas do modo comum (o estrito só acrescenta o `null`); o cadastro difere só pelo modo do piso. */
export function depsPreviewDoPedido(admin: SupabaseClient, cx: Cx, l: LeiturasPedido): DepsPreview {
  const base = depsPreview(admin, cx, { reverter: false });
  return {
    ...base,
    ofertasBanco: l.ofertasBanco,
    ml: { ...base.ml, lerVivo: l.vivo, lerOfertas: l.ofertas, lerFaixas: async (mlb) => (await l.faixas(mlb)) ?? base.ml.lerFaixas(mlb) },
    avaliar: criarAvaliador(admin, cx, {
      base: async () => {
        const [[cad, aliq], modo] = await Promise.all([l.cadastro(), lerModoPiso(admin, cx.orgId)]);
        return [{ ...cad, modo }, aliq];
      },
      item: l.item,
      tarifaEm: l.tarifa,
    }),
  };
}
