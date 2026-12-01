import { afterEach, describe, expect, it, vi } from 'vitest';
import { margemDeUmMlb, margensDeGrupos, type DepsMargens } from '../margens.ts';
import { adsAbaixoDoMinimo, adsAnuncio, adsPeriodo, PRAZO_ADS_MS, type DepsAds } from '../ads.ts';
import type { Vinculo } from '../alvo.ts';
import type { Busca } from '../busca.ts';
import type { DiaConta, GrupoAds, SyncAds } from '../deps-banco.ts';
import type { PrecoComprador } from '../../ml/preco-comprador.ts';
import { montarCadastro, type LinhaVariacao } from '../../promocoes/cadastro.ts';
import type { ItemML, Tarifa } from '../../promocoes/tipos.ts';

const ORG = 'org-A';
// 12h de Brasília; a coleta de hoje rodou (lê até 29/11) → fim 29/11; 7d = 23 a 29/11.
const AGORA = new Date('2026-11-30T15:00:00Z');
const OK_EM = '2026-11-30T14:17:00Z';
const COLETA = '2026-11-30T14:17:00Z';
const TARIFA: Tarifa = { comissao: { percentual: 12, fixa: 6 }, frete: 0 };
const DIAS_7D = ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29'];

afterEach(() => vi.restoreAllMocks());

// Preço 100: comissão 18, imposto 8 → margem % = 74 − custo.
type A = { mlb: string; custo: number | null; preco?: number; cores?: number; familia?: string; promo?: boolean };
const linha = (a: A, n: number): LinhaVariacao => ({
  id: `v-${a.mlb}`, custo: a.custo, preco: 18, cor: 'Azul', codigo: null, gtin: null, ml_variation_id: String(n),
  peso_gramas: 200, altura_cm: 5, largura_cm: 10, comprimento_cm: 15, atualizado_em: '2026-09-01T00:00:00Z',
  familias: { ml_item_id: a.mlb, origem: 'nacional' },
});
const itemML = (a: A, n: number): ItemML => ({
  id: a.mlb, titulo: `Produto ${a.mlb}`, thumbnail: null, permalink: null, criado_em: null, listing_type_id: 'gold_special',
  categoria: 'MLB1234', sku: null, gtin: null, unidades: null, formato_kit: false, catalogo: false, relacionados: [],
  variacoes: a.cores == null
    ? [{ variation_id: n, cor: 'A', sku: `SKU-${a.mlb}`, gtin: null }]
    : Array.from({ length: a.cores }, (_, j) => ({ variation_id: n * 100 + j, cor: `C${j}`, sku: null, gtin: null })),
});

function depsM(anuncios: A[], o: Partial<DepsMargens> = {}) {
  const vinculos: Vinculo[] = anuncios.map((a) => ({
    mlb: a.mlb, mlbu: null, familia_ml: a.familia ?? null, sku: `SKU-${a.mlb}`, codigo_pai: 'P1',
  }));
  const idx = new Map(anuncios.map((a, i) => [a.mlb, i + 1]));
  return {
    orgId: ORG,
    agora: AGORA,
    resolver: {
      vinculos: vi.fn(async (f: { mlb?: string; mlbu?: string; familia_ml?: string; sku?: string }) =>
        vinculos.filter((v) => (f.mlb ? v.mlb === f.mlb : f.familia_ml ? v.familia_ml === f.familia_ml : v.sku === f.sku))),
      buscarPorTitulo: vi.fn(async (): Promise<Busca> => ({ candidatos: [], lista_cortada: false })),
    },
    carregarCadastro: vi.fn(async () => montarCadastro(anuncios.map((a, i) => linha(a, i + 1)), [])),
    lerAliquotas: vi.fn(async () => ({ nacional: 8, importado: 16 })),
    buscarItensML: vi.fn(async (ids: string[]) =>
      new Map(anuncios.filter((a) => ids.includes(a.mlb)).map((a) => [a.mlb, itemML(a, idx.get(a.mlb)!)] as const))),
    lerPrecos: vi.fn(async (ids: string[]) => new Map(anuncios.filter((a) => ids.includes(a.mlb)).map((a): [string, PrecoComprador] => [a.mlb, {
      preco: a.preco ?? 100, precoTabela: a.promo ? 120 : null, emPromocao: !!a.promo, promocaoTipo: a.promo ? 'lightning' : null,
      priceId: '4', lidoEm: COLETA,
    }]))),
    lerStatus: vi.fn(async (ids: string[]) => new Map(ids.map((m) => [m, 'active']))),
    lerFimPromocao: vi.fn(async () => new Map<string, string>()),
    tarifaEm: vi.fn(async () => TARIFA),
    reservarTarifas: vi.fn(async (_n: number) => 'ok' as const),
    reservarLeituras: vi.fn(async (_n: number) => 'ok' as const),
    listarMlbs: vi.fn(async () => []),
    ...o,
  };
}

const serie = (pre: string, n: number) => Array.from({ length: n }, (_, i) => `MLB${pre}${String(i).padStart(3, '0')}`);
const ok = (mlbs: string[], custo = 54): A[] => mlbs.map((mlb) => ({ mlb, custo }));
const LIM = { mlbs: 250, tarifas: 500, lote: 50 };
const longe = () => Date.now() + 60_000;

describe('margensDeGrupos', () => {
  it('120, 120 e 30 MLBs com teto 250 → os dois primeiros avaliados, o terceiro nao_avaliado', async () => {
    const [g1, g2, g3] = [serie('1', 120), serie('2', 120), serie('3', 30)];
    const d = depsM(ok([...g1, ...g2, ...g3]));
    const r = await margensDeGrupos([g1, g2, g3], d, { mlbs: 250, tarifas: 10_000, lote: 1000 }, longe());
    if ('estado' in r) throw new Error(r.estado);
    expect(r.porGrupo[0]).toMatchObject({ margem_pct: 20 });
    expect(r.porGrupo[1]).toMatchObject({ margem_pct: 20 });
    expect(r.porGrupo[2]).toBe('nao_avaliado');
    const lidos = d.buscarItensML.mock.calls.flatMap(([ids]) => ids);
    expect(lidos.some((m) => g3.includes(m))).toBe(false);
    expect(r.margemLidaEm).toBe(AGORA.toISOString());
  });

  it('MLB repetido em 2 grupos conta 1 (200 + 100 com 50 em comum = 250)', async () => {
    const todos = serie('1', 250);
    const [g1, g2, g3] = [todos.slice(0, 200), todos.slice(150, 250), ['MLB9000']];
    const d = depsM(ok([...todos, 'MLB9000'].map((m) => m)));
    const r = await margensDeGrupos([g1, g2, g3], d, { mlbs: 250, tarifas: 10_000, lote: 1000 }, longe());
    if ('estado' in r) throw new Error(r.estado);
    expect(r.porGrupo.map((x) => x === 'nao_avaliado')).toEqual([false, false, true]);
    const lidos = d.buscarItensML.mock.calls.flatMap(([ids]) => ids);
    expect(lidos).toHaveLength(250);
  });

  it('lotes: 30, 30 e 30 com lote 50 → 3 multigets; grupo de 60 vai sozinho', async () => {
    const gs = [serie('1', 30), serie('2', 30), serie('3', 30)];
    const d = depsM(ok(gs.flat()));
    const r = await margensDeGrupos(gs, d, LIM, longe());
    if ('estado' in r) throw new Error(r.estado);
    expect(r.porGrupo.every((x) => x !== 'nao_avaliado')).toBe(true);
    expect(d.buscarItensML).toHaveBeenCalledTimes(3);

    const g60 = serie('4', 60);
    const d2 = depsM(ok(g60));
    await margensDeGrupos([g60], d2, LIM, longe());
    expect(d2.buscarItensML).toHaveBeenCalledTimes(1);
    expect(d2.buscarItensML.mock.calls[0][0]).toHaveLength(60);
  });

  it('grupo cujas cores passam de 500 tarifas → ele e os seguintes nao_avaliado; reserva só dos mantidos', async () => {
    const g1 = serie('1', 10);
    const d = depsM([...ok(g1), { mlb: 'MLB2000', custo: 54, cores: 300 }, { mlb: 'MLB3000', custo: 54 }]);
    const r = await margensDeGrupos([g1, ['MLB2000'], ['MLB3000']], d, LIM, longe());
    if ('estado' in r) throw new Error(r.estado);
    expect(r.porGrupo[0]).toMatchObject({ margem_pct: 20 });
    expect(r.porGrupo.slice(1)).toEqual(['nao_avaliado', 'nao_avaliado']);
    expect(d.reservarTarifas).toHaveBeenCalledTimes(1);
    expect(d.reservarTarifas).toHaveBeenCalledWith(20);
    expect(d.lerPrecos.mock.calls[0][0]).toEqual(g1);
  });

  it('prazo vencido depois do 1º lote → 1º mantido, demais nao_avaliado, sem tocar o ML de novo', async () => {
    let agora = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => agora);
    const gs = [serie('1', 30), serie('2', 30), serie('3', 30)];
    const base = depsM(ok(gs.flat()));
    const d = { ...base, buscarItensML: vi.fn(async (ids: string[]) => { agora += 20_000; return base.buscarItensML(ids); }) };
    const r = await margensDeGrupos(gs, d, LIM, 1_000_000 + 20_000);
    if ('estado' in r) throw new Error(r.estado);
    expect(r.porGrupo[0]).toMatchObject({ margem_pct: 20 });
    expect(r.porGrupo.slice(1)).toEqual(['nao_avaliado', 'nao_avaliado']);
    expect(d.buscarItensML).toHaveBeenCalledTimes(1);
  });

  it('limite_tarifas no 2º lote → o 1º é mantido; no 1º lote → a falha', async () => {
    const gs = [serie('1', 30), serie('2', 30)];
    const d = depsM(ok(gs.flat()), { reservarTarifas: vi.fn().mockResolvedValueOnce('ok').mockResolvedValue('limite') });
    const r = await margensDeGrupos(gs, d, LIM, longe());
    if ('estado' in r) throw new Error(r.estado);
    expect(r.porGrupo[0]).toMatchObject({ margem_pct: 20 });
    expect(r.porGrupo[1]).toBe('nao_avaliado');

    const d2 = depsM(ok(gs.flat()), { reservarTarifas: vi.fn(async () => 'limite' as const) });
    expect(await margensDeGrupos(gs, d2, LIM, longe())).toEqual({ estado: 'limite_tarifas' });
  });

  it('exceção no 2º lote → 1º mantido, restantes nao_avaliado, interrompido; no 1º lote → propaga', async () => {
    const gs = [serie('1', 30), serie('2', 30), serie('3', 30)];
    const base = depsM(ok(gs.flat()));
    const lanca = vi.fn().mockImplementationOnce(base.buscarItensML).mockRejectedValue(new Error('ml fora'));
    const r = await margensDeGrupos(gs, { ...base, buscarItensML: lanca }, LIM, longe());
    if ('estado' in r) throw new Error(r.estado);
    expect(r.porGrupo[0]).toMatchObject({ margem_pct: 20 });
    expect(r.porGrupo.slice(1)).toEqual(['nao_avaliado', 'nao_avaliado']);
    expect(r.interrompido).toBe(true);
    expect(lanca).toHaveBeenCalledTimes(2);

    const d2 = depsM(ok(gs.flat()), { buscarItensML: vi.fn(async () => { throw new Error('ml fora'); }) });
    await expect(margensDeGrupos(gs, d2, LIM, longe())).rejects.toThrow('ml fora');
  });

  it('referência do grupo = pior margem, só com todos com número', async () => {
    const d = depsM([{ mlb: 'MLB1', custo: 64 }, { mlb: 'MLB2', custo: 54 }, { mlb: 'MLB3', custo: null }]);
    const r = await margensDeGrupos([['MLB1', 'MLB2'], ['MLB2', 'MLB3']], d, LIM, longe());
    if ('estado' in r) throw new Error(r.estado);
    expect(r.porGrupo[0]).toMatchObject({ mlb: 'MLB1', motivo: null });
    expect((r.porGrupo[0] as { margem_pct: number }).margem_pct).toBeCloseTo(10, 9);
    // Grupo sem número: o 1º MLB sem margem (na ordem do grupo) e o motivo dele.
    expect(r.porGrupo[1]).toEqual({ margem_pct: null, roas_minimo: null, mlb: 'MLB3', motivo: 'sem_custo' });
  });
});

describe('margemDeUmMlb', () => {
  it('margem do MLB sem ler o fim da promoção', async () => {
    const d = depsM([{ mlb: 'MLB1', custo: 54, promo: true }]);
    const r = await margemDeUmMlb('MLB1', d);
    expect(r).toMatchObject({ mlb: 'MLB1', margem_pct: 20, roas_minimo: 5, em_promocao: true });
    expect(d.lerFimPromocao).not.toHaveBeenCalled();
  });
});

// ── ads.ts ──

const dc = (dia: string, cost: number, o: Partial<DiaConta> = {}): DiaConta =>
  ({ dia, cost, direct_amount: 0, total_amount: 0, clicks: 10, prints: 100, coletado_em: COLETA, ...o });
const grupo = (id: number, familia: string, membros: string[], dias: GrupoAds['dias']): GrupoAds =>
  ({ ad_group_id: id, tipo: 'FAMILY', status: 'active', familia_ml: familia, dias, membros });
const linhaG = (dia: string, cost: number, direct = 0, total = direct, coletado_em = COLETA) =>
  ({ dia, cost, direct_amount: direct, total_amount: total, coletado_em });

// Loja piloto sintética: A (262,82; direta 1834,48; pior margem 10%) e B (100; direta 1426; pior 17,99%). Conta = 362,82.
const FA = '111111111111';
const FB = '222222222222';
const GA = () => grupo(1, FA, ['MLB101', 'MLB102'], [linhaG('2026-11-24', 262.82, 1834.48, 2000)]);
const GB = () => grupo(2, FB, ['MLB201'], [linhaG('2026-11-25', 60, 900, 1000), linhaG('2026-11-26', 40, 526, 600)]);
const CONTA = () => DIAS_7D.map((d, i) => dc(d, i === 6 ? 51.84 : 51.83, { direct_amount: 300, total_amount: 400 }));
const ANUNCIOS: A[] = [
  { mlb: 'MLB101', custo: 64, familia: FA }, { mlb: 'MLB102', custo: 54, familia: FA }, { mlb: 'MLB201', custo: 56.01, familia: FB },
];

function cacheFalso() {
  const dados = new Map<string, string>();
  const log: string[] = [];
  let dono: string | null = null;
  return {
    dados, log,
    ler: vi.fn(async (k: string) => dados.get(k) ?? null),
    gravar: vi.fn(async (k: string, v: string, t: string) => { log.push('gravar'); if (dono === t) dados.set(k, v); }),
    travar: vi.fn(async (t: string) => { if (dono) return false; dono = t; return true; }),
    liberar: vi.fn(async (t: string) => { log.push('liberar'); if (dono === t) dono = null; }),
  };
}

function depsAds(o: {
  grupos?: GrupoAds[]; conta?: DiaConta[]; anuncios?: A[]; sync?: SyncAds | null; foraDoCadastro?: string[];
  cache?: ReturnType<typeof cacheFalso>; margens?: Partial<DepsMargens>;
} = {}) {
  const grupos = o.grupos ?? [GA(), GB()];
  const conta = o.conta ?? CONTA();
  const margens = depsM(o.anuncios ?? ANUNCIOS, o.margens);
  const dentro = (dia: string, desde: string, ate: string) => dia >= desde && dia <= ate;
  return {
    agora: AGORA,
    prazoAte: longe(),
    lerSync: vi.fn(async () => (o.sync === undefined ? { cobertura_desde: '2026-10-01', conta_cobertura_desde: '2026-10-01', ultimo_ok_em: OK_EM } : o.sync)),
    lerConta: vi.fn(async (desde: string, ate: string) => conta.filter((l) => dentro(l.dia, desde, ate))),
    lerGrupos: vi.fn(async (desde: string, ate: string) => grupos
      .map((g) => ({ ...g, dias: g.dias.filter((l) => dentro(l.dia, desde, ate)) }))
      .filter((g) => g.dias.reduce((s, l) => s + l.cost, 0) > 0)),
    mlbsDoCadastro: vi.fn(async (mlbs: string[]) => new Set(mlbs.filter((m) => !o.foraDoCadastro?.includes(m)))),
    nomes: vi.fn(async (fs: string[]) => new Map(fs.map((f) => [f, `Nome ${f}`]))),
    resolver: margens.resolver,
    margens,
    cache: o.cache ?? cacheFalso(),
    esperar: vi.fn(async () => {}),
  } satisfies DepsAds;
}

it('prazo de Ads é 45 s', () => { expect(PRAZO_ADS_MS).toBe(45_000); });

describe('adsAbaixoDoMinimo', () => {
  it('loja piloto: A abaixo (6,98 < 10), B dentro; 100% classificado; conta = grupos', async () => {
    const d = depsAds();
    const r = await adsAbaixoDoMinimo('7d', d);
    expect(r).toEqual({
      estado: 'ok', periodo: { desde: '2026-11-23', ate: '2026-11-29' }, fonte: 'coleta',
      coletado_em_min: COLETA, coletado_em_max: COLETA, atribuicao_aberta_desde: '2026-11-23',
      grupos: [{
        familia_ml: FA, nome: `Nome ${FA}`, status: 'active', anuncios: 2, gasto_grupo_brl: 262.82, receita_total_brl: 2000,
        receita_direta_brl: 1834.48, roas_total_grupo: 7.61, roas_direto_grupo: 6.98, roas_minimo_atual: 10, pior_mlb: 'MLB101',
        classe: 'abaixo', motivo: null,
      }],
      contagens: { abaixo: 1, dentro: 1, sem_espaco_para_ads: 0, sem_numero: 0, nao_avaliado: 0 },
      gasto_por_classe_brl: { abaixo: 262.82, dentro: 100, sem_espaco_para_ads: 0, sem_numero: 0, nao_avaliado: 0 },
      gasto_classificado_pct: 100,
      gasto_conta_brl: 362.82, gasto_fora_do_publiai_brl: 0, gasto_sem_grupo_brl: 0, motivo_sem_grupo: null,
      margem_lida_em: AGORA.toISOString(), membros_atuais: true,
    });
  });

  it('margem ≤ 0 → sem_espaco_para_ads na lista', async () => {
    const d = depsAds({ anuncios: [{ mlb: 'MLB101', custo: 80 }, { mlb: 'MLB102', custo: 54 }, { mlb: 'MLB201', custo: 56.01 }] });
    const r = await adsAbaixoDoMinimo('7d', d);
    if (r.estado !== 'ok') throw new Error(r.estado);
    expect(r.grupos).toHaveLength(1);
    expect(r.grupos[0]).toMatchObject({ familia_ml: FA, classe: 'sem_espaco_para_ads', motivo: 'sem_espaco_para_ads', roas_minimo_atual: null });
  });

  it('grupo com membro fora do cadastro → sem_numero (fora_do_publiai), sem ir à margem', async () => {
    const d = depsAds({ foraDoCadastro: ['MLB102'] });
    const r = await adsAbaixoDoMinimo('7d', d);
    if (r.estado !== 'ok') throw new Error(r.estado);
    expect(r.contagens).toMatchObject({ sem_numero: 1, dentro: 1, abaixo: 0 });
    expect(r.gasto_fora_do_publiai_brl).toBe(262.82);
    expect(r.grupos).toEqual([expect.objectContaining({
      familia_ml: FA, nome: `Nome ${FA}`, classe: 'sem_numero', motivo: 'fora_do_publiai', pior_mlb: null, roas_minimo_atual: null,
    })]);
    const lidos = d.margens.buscarItensML.mock.calls.flatMap(([ids]) => ids);
    expect(lidos).toEqual(['MLB201']);
    expect(d.margens.reservarTarifas).toHaveBeenCalledWith(2);
  });

  it('sem_numero (motivo da referência) e fora_do_publiai na lista, por gasto; dentro fica fora', async () => {
    const FC = '333333333333';
    const d = depsAds({
      foraDoCadastro: ['MLB102'],
      grupos: [GA(), GB(), grupo(3, FC, ['MLB301'], [linhaG('2026-11-27', 10, 1000)])],
      anuncios: [...ANUNCIOS.slice(0, 2), { mlb: 'MLB201', custo: null, familia: FB }, { mlb: 'MLB301', custo: 54, familia: FC }],
    });
    const r = await adsAbaixoDoMinimo('7d', d);
    if (r.estado !== 'ok') throw new Error(r.estado);
    expect(r.contagens).toMatchObject({ sem_numero: 2, dentro: 1 });
    expect(r.grupos.map((g) => [g.familia_ml, g.nome, g.classe, g.motivo])).toEqual([
      [FA, `Nome ${FA}`, 'sem_numero', 'fora_do_publiai'],
      [FB, `Nome ${FB}`, 'sem_numero', 'sem_custo'],
    ]);
    expect(d.nomes).toHaveBeenCalledWith([FA, FB]);
  });

  it('sem_numero por preço não verificado → motivo e pior_mlb do anúncio sem número', async () => {
    const d = depsAds({
      margens: { lerPrecos: vi.fn(async (ids: string[]) => new Map(ids.filter((m) => m !== 'MLB102').map((m): [string, PrecoComprador] => [m, {
        preco: 100, precoTabela: null, emPromocao: false, promocaoTipo: null, priceId: '4', lidoEm: COLETA,
      }]))) },
    });
    const r = await adsAbaixoDoMinimo('7d', d);
    if (r.estado !== 'ok') throw new Error(r.estado);
    expect(r.grupos).toEqual([expect.objectContaining({
      familia_ml: FA, classe: 'sem_numero', motivo: 'preco_nao_verificado', pior_mlb: 'MLB102', roas_minimo_atual: null,
    })]);
  });

  it('conta com dia faltando: classifica igual, sem gasto da conta nem sem grupo (conta_incompleta)', async () => {
    const d = depsAds({ conta: CONTA().filter((l) => l.dia !== '2026-11-25') });
    const r = await adsAbaixoDoMinimo('7d', d);
    if (r.estado !== 'ok') throw new Error(r.estado);
    expect(r.contagens).toMatchObject({ abaixo: 1, dentro: 1 });
    expect(r).toMatchObject({ gasto_conta_brl: null, gasto_sem_grupo_brl: null, motivo_sem_grupo: 'conta_incompleta' });
  });

  it('grupos somando mais que a conta → divergente', async () => {
    const d = depsAds({ conta: DIAS_7D.map((dia) => dc(dia, 10)) });
    const r = await adsAbaixoDoMinimo('7d', d);
    if (r.estado !== 'ok') throw new Error(r.estado);
    expect(r).toMatchObject({ gasto_conta_brl: 70, gasto_sem_grupo_brl: null, motivo_sem_grupo: 'divergente' });
  });

  it('conta maior que os grupos → gasto sem grupo', async () => {
    const d = depsAds({ conta: DIAS_7D.map((dia) => dc(dia, 60)) });
    const r = await adsAbaixoDoMinimo('7d', d);
    if (r.estado !== 'ok') throw new Error(r.estado);
    expect(r).toMatchObject({ gasto_conta_brl: 420, gasto_sem_grupo_brl: 57.18, motivo_sem_grupo: null });
  });

  it('dia fora da cobertura dos grupos → cobertura_incompleta, sem margem', async () => {
    const d = depsAds({ sync: { cobertura_desde: '2026-11-26', conta_cobertura_desde: '2026-10-01', ultimo_ok_em: OK_EM } });
    expect(await adsAbaixoDoMinimo('7d', d)).toEqual({
      estado: 'cobertura_incompleta', dias_faltantes: ['2026-11-23', '2026-11-24', '2026-11-25'],
    });
    expect(d.margens.reservarLeituras).not.toHaveBeenCalled();
  });

  it('coleta parada há 3 dias: fim = ontem, dias sem cobertura → cobertura_incompleta (nunca zero)', async () => {
    const d = depsAds({ sync: { cobertura_desde: '2026-10-01', conta_cobertura_desde: '2026-10-01', ultimo_ok_em: '2026-11-27T14:17:00Z' } });
    expect(await adsAbaixoDoMinimo('7d', d)).toEqual({ estado: 'cobertura_incompleta', dias_faltantes: ['2026-11-27', '2026-11-28', '2026-11-29'] });
  });

  it('falha de cota no 1º lote sobe como recusa', async () => {
    const d = depsAds({ margens: { reservarTarifas: vi.fn(async () => 'limite' as const) } });
    expect(await adsAbaixoDoMinimo('7d', d)).toEqual({ estado: 'limite_tarifas' });
  });

  it('período inválido e mês no dia 1', async () => {
    expect(await adsAbaixoDoMinimo('ano', depsAds())).toEqual({ estado: 'periodo_invalido' });
    const d = { ...depsAds(), agora: new Date('2026-12-01T15:00:00Z') };
    d.lerSync.mockResolvedValue({ cobertura_desde: '2026-10-01', conta_cobertura_desde: '2026-10-01', ultimo_ok_em: '2026-12-01T14:17:00Z' });
    expect(await adsAbaixoDoMinimo('mes', d)).toEqual({ estado: 'aguardando_mes' });
  });
});

describe('cache da varredura', () => {
  it('chave por loja, período, fim e coleta mais nova; acerto não reserva nada', async () => {
    const cache = cacheFalso();
    const d1 = depsAds({ cache });
    const r1 = await adsAbaixoDoMinimo('7d', d1);
    expect([...cache.dados.keys()]).toEqual([`agt:ads:v1:${ORG}:abaixo:7d:2026-11-29:${COLETA}:${COLETA}`]);
    const d2 = depsAds({ cache });
    expect(await adsAbaixoDoMinimo('7d', d2)).toEqual(r1);
    expect(d2.margens.reservarLeituras).not.toHaveBeenCalled();
    expect(d2.margens.reservarTarifas).not.toHaveBeenCalled();
    expect(cache.travar).toHaveBeenCalledTimes(1);
  });

  it('coletado_em_max novo → recalcula', async () => {
    const cache = cacheFalso();
    await adsAbaixoDoMinimo('7d', depsAds({ cache }));
    const nova = '2026-11-30T18:00:00Z';
    const d2 = depsAds({ cache, grupos: [GA(), grupo(2, FB, ['MLB201'], [linhaG('2026-11-25', 100, 1426, 1600, nova)])] });
    const r = await adsAbaixoDoMinimo('7d', d2);
    expect(d2.margens.reservarTarifas).toHaveBeenCalledTimes(1);
    expect(r).toMatchObject({ coletado_em_max: nova });
  });

  it('ganha a trava com o prazo já vencido → responde nao_avaliado, mas não grava', async () => {
    const cache = cacheFalso();
    const d = { ...depsAds({ cache }), prazoAte: Date.now() - 1 };
    const r = await adsAbaixoDoMinimo('7d', d);
    expect(r).toMatchObject({ estado: 'ok', contagens: { nao_avaliado: 2 } });
    expect(cache.gravar).not.toHaveBeenCalled();
    expect(cache.dados.size).toBe(0);
    expect(cache.liberar).toHaveBeenCalledTimes(1);
  });

  it('limite_tarifas no 2º lote → mantém o 1º, mas não grava', async () => {
    const g1 = serie('1', 30);
    const g2 = serie('2', 30);
    const cache = cacheFalso();
    const d = depsAds({
      cache,
      grupos: [grupo(1, FA, g1, [linhaG('2026-11-24', 200, 100)]), grupo(2, FB, g2, [linhaG('2026-11-25', 100, 2000)])],
      conta: DIAS_7D.map((dia) => dc(dia, 100)),
      anuncios: ok([...g1, ...g2], 64),
      margens: { reservarTarifas: vi.fn().mockResolvedValueOnce('ok').mockResolvedValue('limite') },
    });
    const r = await adsAbaixoDoMinimo('7d', d);
    expect(r).toMatchObject({ estado: 'ok', contagens: { abaixo: 1, nao_avaliado: 1 } });
    expect(cache.gravar).not.toHaveBeenCalled();
  });

  it('só corte por teto (tarifas) → grava', async () => {
    const cache = cacheFalso();
    const d = depsAds({
      cache,
      grupos: [GA(), grupo(2, FB, ['MLB201'], [linhaG('2026-11-25', 100, 1426)])],
      anuncios: [ANUNCIOS[0], ANUNCIOS[1], { mlb: 'MLB201', custo: 56.01, cores: 300 }],
    });
    const r = await adsAbaixoDoMinimo('7d', d);
    expect(r).toMatchObject({ estado: 'ok', contagens: { abaixo: 1, nao_avaliado: 1 } });
    if (r.estado !== 'ok') throw new Error(r.estado);
    // Teto e prazo não se distinguem por grupo (porGrupo só diz 'nao_avaliado'): motivo null.
    expect(r.grupos.map((g) => [g.familia_ml, g.classe, g.motivo, g.pior_mlb])).toEqual([[FA, 'abaixo', null, 'MLB101'], [FB, 'nao_avaliado', null, null]]);
    expect(cache.dados.size).toBe(1);
  });

  it('falha de cota não vai ao cache', async () => {
    const cache = cacheFalso();
    await adsAbaixoDoMinimo('7d', depsAds({ cache, margens: { reservarLeituras: vi.fn(async () => 'limite' as const) } }));
    expect(cache.dados.size).toBe(0);
  });

  it('último lote começa antes do prazo e termina depois → responde ok com os grupos, mas não grava', async () => {
    let agora = 7_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => agora);
    const cache = cacheFalso();
    const d = { ...depsAds({ cache }), prazoAte: agora + 20_000 };
    const ler = d.margens.buscarItensML;
    d.margens.buscarItensML = vi.fn(async (ids: string[]) => { agora += 25_000; return ler(ids); });
    const r = await adsAbaixoDoMinimo('7d', d);
    expect(r).toMatchObject({ estado: 'ok', contagens: { abaixo: 1, dentro: 1, nao_avaliado: 0 } });
    expect(cache.gravar).not.toHaveBeenCalled();
    expect(cache.dados.size).toBe(0);
  });

  it('exceção no 2º lote → 1º mantido, restantes nao_avaliado, sem gravar', async () => {
    const [g1, g2, g3] = [serie('1', 30), serie('2', 30), serie('3', 30)];
    const cache = cacheFalso();
    const d = depsAds({
      cache,
      grupos: [
        grupo(1, FA, g1, [linhaG('2026-11-24', 300, 100)]), grupo(2, FB, g2, [linhaG('2026-11-25', 200, 2000)]),
        grupo(3, '333333333333', g3, [linhaG('2026-11-26', 100, 2000)]),
      ],
      conta: DIAS_7D.map((dia) => dc(dia, 100)),
      anuncios: ok([...g1, ...g2, ...g3], 64),
    });
    const ler = d.margens.buscarItensML;
    d.margens.buscarItensML = vi.fn().mockImplementationOnce(ler).mockRejectedValue(new Error('ml fora'));
    const r = await adsAbaixoDoMinimo('7d', d);
    expect(r).toMatchObject({ estado: 'ok', contagens: { abaixo: 1, nao_avaliado: 2 } });
    expect(cache.gravar).not.toHaveBeenCalled();
    expect(cache.dados.size).toBe(0);
  });

  it('conta com coleta mais nova que os grupos; grupos ganham coleta nova (ainda menor que a da conta) → recalcula', async () => {
    const cache = cacheFalso();
    const conta = CONTA().map((l) => ({ ...l, coletado_em: '2026-11-30T19:00:00Z' }));
    await adsAbaixoDoMinimo('7d', depsAds({ cache, conta }));
    const nova = '2026-11-30T16:00:00Z';
    const d2 = depsAds({ cache, conta, grupos: [GA(), grupo(2, FB, ['MLB201'], [linhaG('2026-11-25', 100, 1426, 1600, nova)])] });
    await adsAbaixoDoMinimo('7d', d2);
    expect(d2.margens.reservarTarifas).toHaveBeenCalledTimes(1);
  });

  it('só a conta ganha coleta nova → recalcula (gasto_conta_brl nunca sai velho do cache)', async () => {
    const cache = cacheFalso();
    await adsAbaixoDoMinimo('7d', depsAds({ cache }));
    const conta = CONTA().map((l) => ({ ...l, coletado_em: '2026-11-30T19:00:00Z' }));
    const d2 = depsAds({ cache, conta });
    await adsAbaixoDoMinimo('7d', d2);
    expect(d2.margens.reservarTarifas).toHaveBeenCalledTimes(1);
  });

  it('conta vazia → marcador fixo na chave', async () => {
    const cache = cacheFalso();
    await adsAbaixoDoMinimo('7d', depsAds({ cache, conta: [] }));
    expect([...cache.dados.keys()]).toEqual([`agt:ads:v1:${ORG}:abaixo:7d:2026-11-29:${COLETA}:-`]);
  });
});

describe('trava por loja', () => {
  it('dois períodos ao mesmo tempo: nunca duas varreduras simultâneas; a segunda espera e calcula depois', async () => {
    const cache = cacheFalso();
    let emVoo = 0;
    let maximo = 0;
    const lento = (d: ReturnType<typeof depsAds>) => {
      const orig = d.margens.buscarItensML;
      d.margens.buscarItensML = vi.fn(async (ids: string[]) => {
        maximo = Math.max(maximo, ++emVoo);
        await new Promise((r) => setTimeout(r, 5));
        emVoo--;
        return orig(ids);
      });
      d.esperar = vi.fn(() => new Promise<void>((r) => setTimeout(r, 1)));
      return d;
    };
    const [r1, r2] = await Promise.all([
      adsAbaixoDoMinimo('7d', lento(depsAds({ cache }))), adsAbaixoDoMinimo('30d', lento(depsAds({ cache }))),
    ]);
    expect(maximo).toBe(1);
    expect(r1.estado).toBe('ok');
    expect(r2.estado).toBe('ok');
  });

  it('trava ocupada até o prazo → indisponivel, sem tocar o ML', async () => {
    let agora = 5_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => agora);
    const cache = cacheFalso();
    await cache.travar('outra-chamada');
    const d = { ...depsAds({ cache }), prazoAte: agora + 20_000 };
    d.esperar = vi.fn(async (ms: number) => { agora += ms; });
    expect(await adsAbaixoDoMinimo('7d', d)).toEqual({ estado: 'indisponivel' });
    expect(d.esperar).toHaveBeenCalledWith(500);
    expect(d.esperar).toHaveBeenCalledTimes(40);
    expect(d.margens.buscarItensML).not.toHaveBeenCalled();
  });

  it('a trava só é liberada depois do cálculo e da gravação', async () => {
    const cache = cacheFalso();
    const d = depsAds({ cache });
    d.margens.tarifaEm = vi.fn(async () => { cache.log.push('tarifa'); return TARIFA; });
    await adsAbaixoDoMinimo('7d', d);
    expect(cache.log.at(-1)).toBe('liberar');
    expect(cache.log.indexOf('liberar')).toBeGreaterThan(cache.log.lastIndexOf('tarifa'));
    expect(cache.log.indexOf('liberar')).toBeGreaterThan(cache.log.indexOf('gravar'));
  });

  it('cálculo que lança libera a trava e responde indisponivel', async () => {
    const cache = cacheFalso();
    const d = depsAds({ cache, margens: { buscarItensML: vi.fn(async () => { throw new Error('ml fora'); }) } });
    expect(await adsAbaixoDoMinimo('7d', d)).toEqual({ estado: 'indisponivel' });
    expect(cache.liberar).toHaveBeenCalledTimes(1);
  });
});

describe('adsPeriodo', () => {
  it('somas da conta; razões Σ/Σ; ACOS em %', async () => {
    const d = depsAds({ conta: [dc('2026-11-23', 50, { direct_amount: 300, total_amount: 400 }), ...DIAS_7D.slice(1).map((dia) => dc(dia, 0))] });
    expect(await adsPeriodo('7d', d)).toEqual({
      estado: 'ok', periodo: { desde: '2026-11-23', ate: '2026-11-29' }, fonte: 'coleta',
      coletado_em_min: COLETA, coletado_em_max: COLETA, atribuicao_aberta_desde: '2026-11-23',
      investimento_brl: 50, receita_total_brl: 400, receita_direta_brl: 300, roas_total: 8, roas_direto: 6, acos_pct: 12.5,
      cliques: 70, impressoes: 700,
    });
    expect(d.lerGrupos).not.toHaveBeenCalled();
  });

  it('sem gasto: razões null, nunca zero nem infinito', async () => {
    const r = await adsPeriodo('7d', depsAds({ conta: DIAS_7D.map((dia) => dc(dia, 0)) }));
    expect(r).toMatchObject({ investimento_brl: 0, roas_total: null, roas_direto: null, acos_pct: null });
  });

  it('conta com dia faltando → cobertura_incompleta com os dias', async () => {
    const d = depsAds({ conta: CONTA().filter((l) => l.dia !== '2026-11-25') });
    expect(await adsPeriodo('7d', d)).toEqual({ estado: 'cobertura_incompleta', dias_faltantes: ['2026-11-25'] });
  });

  it('coleta parada há 3 dias: fim = ontem, conta sem 27 a 29 → cobertura_incompleta (nunca zero)', async () => {
    const d = depsAds({
      conta: CONTA().filter((l) => l.dia < '2026-11-27'),
      sync: { cobertura_desde: '2026-10-01', conta_cobertura_desde: '2026-10-01', ultimo_ok_em: '2026-11-27T14:17:00Z' },
    });
    expect(await adsPeriodo('7d', d)).toEqual({ estado: 'cobertura_incompleta', dias_faltantes: ['2026-11-27', '2026-11-28', '2026-11-29'] });
  });

  it('atribuição: 10/11 coletado em 26/11 fecha; 20/11 coletado em 29/11 fica aberto', async () => {
    const mes = Array.from({ length: 29 }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`);
    const conta = mes.map((dia) => dc(dia, 1, {
      coletado_em: dia === '2026-11-10' ? '2026-11-26T14:17:00Z' : dia === '2026-11-20' ? '2026-11-29T14:17:00Z' : '2026-12-20T14:17:00Z',
    }));
    const r = await adsPeriodo('mes', depsAds({ conta }));
    expect(r).toMatchObject({
      periodo: { desde: '2026-11-01', ate: '2026-11-29' }, atribuicao_aberta_desde: '2026-11-20',
      coletado_em_min: '2026-11-26T14:17:00Z', coletado_em_max: '2026-12-20T14:17:00Z',
    });
  });
});

describe('adsAnuncio', () => {
  it('MLB em 2 grupos → lista com os 2; margem do MLB; estado ok; sem fim de promoção', async () => {
    const g2 = grupo(3, '333333333333', ['MLB101', 'MLB999'], [linhaG('2026-11-27', 10, 30, 50)]);
    const d = depsAds({ grupos: [GA(), GB(), g2], anuncios: [{ ...ANUNCIOS[0], promo: true }, ...ANUNCIOS.slice(1)] });
    const r = await adsAnuncio('MLB101', '7d', d);
    if (r.estado !== 'ok') throw new Error(r.estado);
    expect(r.mlb).toBe('MLB101');
    expect(r.margem_pct).toBeCloseTo(10, 9);
    expect(r).toMatchObject({ estado: 'ok', roas_minimo_atual: 10, motivo: null, fonte: 'coleta', periodo: { desde: '2026-11-23', ate: '2026-11-29' } });
    expect(r.grupos).toEqual([
      { familia_ml: FA, anuncios: 2, gasto_grupo_brl: 262.82, receita_total_brl: 2000, roas_total_grupo: 7.61, roas_direto_grupo: 6.98 },
      { familia_ml: '333333333333', anuncios: 2, gasto_grupo_brl: 10, receita_total_brl: 50, roas_total_grupo: 5, roas_direto_grupo: 3 },
    ]);
    expect(d.margens.lerFimPromocao).not.toHaveBeenCalled();
    expect(d.margens.buscarItensML.mock.calls.flatMap(([ids]) => ids)).toEqual(['MLB101']);
  });

  it('MLB sem grupo com cobertura completa → sem_gasto_no_periodo, sem margem', async () => {
    const d = depsAds({ anuncios: [...ANUNCIOS, { mlb: 'MLB500', custo: 54 }] });
    expect(await adsAnuncio('MLB500', '7d', d)).toEqual({ estado: 'sem_gasto_no_periodo' });
    expect(d.margens.reservarLeituras).not.toHaveBeenCalled();
  });

  it('MLB sem grupo com cobertura incompleta → cobertura_incompleta', async () => {
    const d = depsAds({
      anuncios: [...ANUNCIOS, { mlb: 'MLB500', custo: 54 }],
      sync: { cobertura_desde: '2026-11-25', conta_cobertura_desde: '2026-10-01', ultimo_ok_em: OK_EM },
    });
    expect(await adsAnuncio('MLB500', '7d', d)).toEqual({ estado: 'cobertura_incompleta', dias_faltantes: ['2026-11-23', '2026-11-24'] });
  });

  it('coleta parada há 3 dias → cobertura_incompleta, nunca sem_gasto_no_periodo; sem margem', async () => {
    const d = depsAds({
      anuncios: [...ANUNCIOS, { mlb: 'MLB500', custo: 54 }],
      sync: { cobertura_desde: '2026-10-01', conta_cobertura_desde: '2026-10-01', ultimo_ok_em: '2026-11-27T14:17:00Z' },
    });
    expect(await adsAnuncio('MLB500', '7d', d)).toEqual({ estado: 'cobertura_incompleta', dias_faltantes: ['2026-11-27', '2026-11-28', '2026-11-29'] });
    expect(d.margens.reservarLeituras).not.toHaveBeenCalled();
  });

  it('família de 15 MLBs → varios_anuncios, sem chamar a margem', async () => {
    const F = '999999999999';
    const anuncios = serie('7', 15).map((mlb) => ({ mlb, custo: 54, familia: F }));
    const d = depsAds({ anuncios });
    expect(await adsAnuncio(F, '7d', d)).toEqual({ estado: 'varios_anuncios', mlbs: anuncios.map((a) => a.mlb) });
    expect(d.margens.reservarLeituras).not.toHaveBeenCalled();
    expect(d.margens.buscarItensML).not.toHaveBeenCalled();
  });

  it('texto com 1 candidato → candidatos; não encontrado passa direto', async () => {
    const d = depsAds();
    d.resolver.buscarPorTitulo.mockResolvedValue({ candidatos: [{ codigo_pai: 'P1', titulo: 'Camiseta', mlbs: ['MLB101'] }], lista_cortada: false });
    expect(await adsAnuncio('camiseta azul', '7d', d)).toEqual({
      estado: 'candidatos', candidatos: [{ codigo_pai: 'P1', titulo: 'Camiseta', mlbs: ['MLB101'] }], lista_cortada: false,
    });
    expect(await adsAnuncio('MLB404', '7d', depsAds())).toEqual({ estado: 'nao_encontrado' });
  });

  it('período inválido antes de resolver', async () => {
    const d = depsAds();
    expect(await adsAnuncio('MLB101', 'ano', d)).toEqual({ estado: 'periodo_invalido' });
    expect(d.resolver.vinculos).not.toHaveBeenCalled();
  });
});
