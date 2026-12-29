import { describe, it, expect, vi, afterEach } from 'vitest';
import { processarOrg, type DepsConferencia } from '../processar';
import { lerEstoqueItens } from '../../_shared/ml/ler-estoque-itens';

type Linha = Record<string, any>;

const ORG = 'org-1';
const R1 = '2026-01-10T00:00:00.000Z';
const R2 = '2026-01-10T06:00:00.000Z';
const R3 = '2026-01-10T12:00:00.000Z';

/** PostgREST em memória: filtros usados pelo worker e o teto de 1.000 linhas por leitura. */
function fakeAdmin(tabelas: Record<string, Linha[]>, opts: { falha?: (tabela: string, op: string, patch?: Linha) => boolean; lotesDeId?: number[] } = {}) {
  let seq = 0;
  const from = (tabela: string) => {
    const filtros: ((l: Linha) => boolean)[] = [];
    const ordens: string[] = [];
    let faixa: [number, number] = [0, 999];
    let op = 'select';
    let patch: any;
    const resolver = () => {
      if (opts.falha?.(tabela, op, patch)) return { data: null, error: { message: `falha em ${tabela}` } };
      const linhas = (tabelas[tabela] ??= []);
      if (op === 'insert') {
        for (const l of [patch].flat()) linhas.push({ id: `novo-${++seq}`, avisada_em: null, resolvida_em: null, resolucao: null, ...l });
        return { data: null, error: null };
      }
      const achadas = linhas.filter((l) => filtros.every((f) => f(l)));
      if (op === 'update') { achadas.forEach((l) => Object.assign(l, patch)); return { data: null, error: null }; }
      achadas.sort((a, b) => ordens.reduce((r, c) => r || String(a[c]).localeCompare(String(b[c])), 0));
      return { data: achadas.slice(faixa[0], Math.min(faixa[1] + 1, faixa[0] + 1000)).map((l) => ({ ...l })), error: null };
    };
    const q: any = {
      select: () => q,
      insert: (l: unknown) => { op = 'insert'; patch = l; return q; },
      update: (l: unknown) => { op = 'update'; patch = l; return q; },
      eq: (c: string, v: unknown) => { filtros.push((l) => l[c] === v); return q; },
      neq: (c: string, v: unknown) => { filtros.push((l) => l[c] !== v); return q; },
      is: (c: string, v: unknown) => { filtros.push((l) => (l[c] ?? null) === v); return q; },
      not: (c: string) => { filtros.push((l) => l[c] != null); return q; },
      in: (c: string, vs: unknown[]) => { if (c === 'id') opts.lotesDeId?.push(vs.length); filtros.push((l) => vs.includes(l[c])); return q; },
      gte: (c: string, v: string) => { filtros.push((l) => Date.parse(l[c]) >= Date.parse(v)); return q; },
      lte: (c: string, v: string) => { filtros.push((l) => Date.parse(l[c]) <= Date.parse(v)); return q; },
      order: (c: string) => { ordens.push(c); return q; },
      range: (de: number, ate: number) => { faixa = [de, ate]; return q; },
      maybeSingle: () => { const r = resolver(); return Promise.resolve({ data: r.data?.[0] ?? null, error: r.error }); },
      then: (ok: any, erro: any) => Promise.resolve(resolver()).then(ok, erro),
    };
    return q;
  };
  return {
    from,
    rpc: (fn: string, a: { p_codigos: string[] }) => Promise.resolve(opts.falha?.(fn, 'rpc')
      ? { data: null, error: { message: `falha em ${fn}` } }
      : { data: a.p_codigos.filter((c) => (tabelas.kit_skus ?? []).some((k) => k.codigo === c)), error: null }),
  } as any;
}

const variacao = (codigo: string, estoque: number, familia: Linha = {}) => ({
  id: `v-${codigo}-${familia.id ?? 'f'}`, org_id: ORG, codigo, estoque,
  familias: { id: 'f', status: 'publicado', criado_em: '2026-01-01T00:00:00+00:00', codigo_pai: 'PAI1', nome_pai: 'Produto Teste', kit_multiplicador: null, ...familia },
});
const anuncio = (id: string, itemId: string, mapa: Record<string, string>, extra: Linha = {}) => ({
  id, org_id: ORG, canal: 'mercado_livre', status: 'publicado', codigo_pai: 'PAI1', item_externo_id: itemId,
  variacoes_externas: Object.fromEntries(Object.entries(mapa).map(([c, v]) => [c, { variation_id: v }])),
  ...extra,
});
const item = (porVariacao: Record<string, number>, extra: Linha = {}) => ({
  total: Object.values(porVariacao).reduce((a, b) => a + b, 0), porVariacao, full: false, status: 'ativo', ...extra,
});

function cenario(over: Record<string, Linha[]> = {}, opts: Parameters<typeof fakeAdmin>[1] = {}) {
  const tabelas: Record<string, Linha[]> = {
    organizations: [{ id: ORG, modulos_habilitados: ['estoque', 'kit_variacao'], arquivada_em: null }],
    anuncios_externos: [anuncio('a1', 'MLB1', { S1: '11', S2: '12' })],
    anuncios_externos_itens: [],
    variacoes: [variacao('S1', 99), variacao('S2', 5)],
    estoque_movimentos: [],
    estoque_divergencias: [],
    familias: [],
    ...over,
  };
  const ml: Record<string, any> = { MLB1: item({ '11': 0, '12': 3 }) };
  const mensagens: { texto: string; chave: string }[] = [];
  let agora = R1;
  const envio = { falha: false };
  const lidos: string[] = [];
  const deps: DepsConferencia = {
    admin: fakeAdmin(tabelas, opts),
    agora: () => new Date(agora),
    resolverConexao: (() => Promise.resolve({ id: 'cx', orgId: ORG, canal: 'mercado_livre', contaExternaId: '1', expiresAt: null })) as any,
    getToken: () => Promise.resolve('tok'),
    lerEstoqueItens: (_t, ids) => { lidos.push(...ids); return Promise.resolve(Object.fromEntries(ids.map((i) => [i, ml[i] ?? 'erro']))); },
    // Como o real com `chave`: repetir a chave não envia de novo.
    notificarCategoria: (_a, _o, _c, texto, o) => {
      if (envio.falha) return Promise.reject(new Error('envio caiu'));
      if (!mensagens.some((m) => m.chave === o!.chave)) mensagens.push({ texto, chave: o!.chave! });
      return Promise.resolve(1);
    },
  };
  const rodar = (rodada: string, em = rodada) => { agora = em; return processarOrg(deps, ORG, rodada); };
  const casos = () => tabelas.estoque_divergencias;
  const caso = (codigo: string) => casos().find((c) => c.codigo === codigo)!;
  return { tabelas, ml, mensagens, envio, lidos, deps, rodar, casos, caso };
}

describe('conferir-estoque-ml', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('1ª rodada abre sem avisar; 2ª avisa uma vez para dois SKUs; reentrega e 3ª não repetem', async () => {
    const c = cenario();
    expect(await c.rodar(R1)).toEqual({ lidos: 1, abertos: 2, avisados: 0, fechados: 0, inconclusivos: 0 });
    expect(c.mensagens).toEqual([]);
    expect(c.caso('S1')).toMatchObject({ saldo_local: 99, saldo_ml: 0, primeira_rodada: R1, ultima_rodada: R1, avisada_em: null, codigo_pai: 'PAI1', item_externo_id: 'MLB1' });

    expect((await c.rodar(R2)).avisados).toBe(2);
    expect(c.mensagens).toHaveLength(1);
    expect(c.mensagens[0].chave).toMatch(new RegExp(`^estoque_divergente:${ORG}:${R2}:[0-9a-f]{16}$`));
    expect(c.mensagens[0].texto).toContain('Produto Teste · SKU S1');
    expect(c.mensagens[0].texto).toContain('PubliAI: 99 · Mercado Livre: 0');
    expect(c.mensagens[0].texto).toContain('PubliAI: 5 · Mercado Livre: 3');
    expect(c.caso('S1').avisada_em).toBe(R2);

    await c.rodar(R2);
    await c.rodar(R3);
    expect(c.mensagens).toHaveLength(1);
    expect(c.casos()).toHaveLength(2);
    expect(c.caso('S1').ultima_rodada).toBe(R3);
  });

  it('reentrega da 1ª rodada não confirma', async () => {
    const c = cenario();
    await c.rodar(R1);
    await c.rodar(R1);
    expect(c.mensagens).toEqual([]);
    expect(c.casos()).toHaveLength(2);
  });

  it('igualdade fecha como igualou; depois de um intervalo longo recomeça', async () => {
    const c = cenario();
    await c.rodar(R1);
    c.ml.MLB1 = item({ '11': 99, '12': 3 });
    expect((await c.rodar(R2)).fechados).toBe(1);
    expect(c.caso('S1')).toMatchObject({ resolucao: 'igualou', resolvida_em: R2 });
    expect(c.caso('S2').avisada_em).toBe(R2);

    const d = cenario();
    await d.rodar(R1);
    await d.rodar('2026-01-11T00:00:00.000Z');
    expect(d.mensagens).toEqual([]);
    expect(d.caso('S1')).toMatchObject({ primeira_rodada: '2026-01-11T00:00:00.000Z', ultima_rodada: '2026-01-11T00:00:00.000Z' });
  });

  const doisAnuncios = () => {
    const c = cenario({
      anuncios_externos: [anuncio('a1', 'MLB1', { S1: '11', S2: '12' }), anuncio('a2', 'MLB2', { S3: '31' }), anuncio('a3', 'MLB3', { S4: '41' })],
      variacoes: [variacao('S1', 99), variacao('S2', 5), variacao('S3', 9), variacao('S4', 8)],
    });
    c.ml.MLB2 = item({ '31': 1 });
    c.ml.MLB3 = item({ '41': 1 });
    return c;
  };

  it('anúncio com erro fica intocado enquanto o lido avança e o removido (linha ausente) fecha', async () => {
    const c = doisAnuncios();
    await c.rodar(R1);
    c.ml.MLB1 = 'erro';
    c.tabelas.anuncios_externos.pop();
    expect(await c.rodar(R2)).toEqual({ lidos: 1, abertos: 0, avisados: 1, fechados: 1, inconclusivos: 1 });
    expect(c.caso('S1')).toMatchObject({ ultima_rodada: R1, resolvida_em: null, avisada_em: null });
    expect(c.caso('S3').avisada_em).toBe(R2);
    expect(c.caso('S4').resolucao).toBe('fora_de_escopo');
  });

  it('todas as leituras com erro: nada muda, nem o caso do anúncio removido', async () => {
    const c = doisAnuncios();
    await c.rodar(R1);
    const antes = structuredClone(c.casos());
    c.ml.MLB1 = 'erro';
    c.ml.MLB2 = 'erro';
    c.tabelas.anuncios_externos.pop();
    expect(await c.rodar(R2)).toEqual({ lidos: 0, abertos: 0, avisados: 0, fechados: 0, inconclusivos: 2 });
    expect(c.casos()).toEqual(antes);
  });

  it('SKU que o anúncio lido não tem é inconclusivo: caso intocado', async () => {
    const c = cenario();
    await c.rodar(R1);
    c.ml.MLB1 = item({ '12': 3 });
    await c.rodar(R2);
    expect(c.caso('S1')).toMatchObject({ ultima_rodada: R1, resolvida_em: null });
    expect(c.caso('S2').avisada_em).toBe(R2);
  });

  it('movimento há 30 min adia só o SKU; push pendente adia o produto inteiro', async () => {
    const c = cenario({ estoque_movimentos: [
      { id: 'm1', org_id: ORG, codigo: 'S1', codigo_pai: 'PAI1', criado_em: '2026-01-09T23:30:00+00:00', push_enfileirado_em: R1 },
    ] });
    await c.rodar(R1);
    expect(c.casos().map((x) => x.codigo)).toEqual(['S2']);

    const d = cenario({ estoque_movimentos: [
      { id: 'm1', org_id: ORG, codigo: 'OUTRO', codigo_pai: 'PAI1', criado_em: '2026-01-01T00:00:00+00:00', push_enfileirado_em: null },
    ] });
    await d.rodar(R1);
    expect(d.casos()).toEqual([]);
  });

  it('pendente com codigo_pai vazio não adia; adiado não fecha nem por igualdade', async () => {
    const c = cenario({ estoque_movimentos: [
      { id: 'm1', org_id: ORG, codigo: 'S1', codigo_pai: '', criado_em: '2026-01-01T00:00:00+00:00', push_enfileirado_em: null },
    ] });
    await c.rodar(R1);
    expect(c.casos()).toHaveLength(2);
    c.tabelas.estoque_movimentos.push({ id: 'm2', org_id: ORG, codigo: 'S1', codigo_pai: 'PAI1', criado_em: '2026-01-10T05:50:00+00:00', push_enfileirado_em: R2 });
    c.ml.MLB1 = item({ '11': 99, '12': 3 });
    await c.rodar(R2);
    expect(c.caso('S1')).toMatchObject({ ultima_rodada: R1, resolvida_em: null });
  });

  it.each([
    ['kit vinculado', (c: ReturnType<typeof cenario>) => { c.tabelas.variacoes[0].familias.kit_multiplicador = 3; }],
    ['participante de kit', (c: ReturnType<typeof cenario>) => { c.tabelas.kit_skus = [{ codigo: 'S1' }]; }],
    ['SKU desvinculado', (c: ReturnType<typeof cenario>) => { delete c.tabelas.anuncios_externos[0].variacoes_externas.S1; }],
  ])('%s: fica fora e fecha o caso aberto como fora_de_escopo', async (_n, mudar) => {
    const c = cenario();
    await c.rodar(R1);
    mudar(c);
    await c.rodar(R2);
    expect(c.caso('S1')).toMatchObject({ resolucao: 'fora_de_escopo', resolvida_em: R2, avisada_em: null });
    expect(c.caso('S2').avisada_em).toBe(R2);
    expect(c.mensagens[0].texto).not.toContain('SKU S1');
  });

  it('Full fecha e não abre; anúncio pausado entra', async () => {
    const c = cenario();
    await c.rodar(R1);
    c.ml.MLB1 = item({ '11': 0, '12': 3 }, { full: true });
    expect((await c.rodar(R2)).fechados).toBe(2);
    expect(c.casos().every((x) => x.resolucao === 'fora_de_escopo')).toBe(true);
    await c.rodar(R3);
    expect(c.casos()).toHaveLength(2);

    const p = cenario();
    p.ml.MLB1 = item({ '11': 0, '12': 3 }, { status: 'pausado' });
    expect((await p.rodar(R1)).abertos).toBe(2);
  });

  it('família canônica em erro continua sendo comparada', async () => {
    const c = cenario({
      anuncios_externos: [anuncio('a1', 'MLB1', { S1: '11' })],
      variacoes: [
        variacao('S1', 99),
        variacao('S1', 40, { id: 'nova', status: 'erro', criado_em: '2026-01-02T00:00:00+00:00' }),
      ],
    });
    expect((await c.rodar(R1)).abertos).toBe(1);
    expect(c.caso('S1')).toMatchObject({ saldo_local: 40, saldo_ml: 0 });
  });

  it('anúncio removido fecha o caso', async () => {
    const c = cenario();
    await c.rodar(R1);
    c.tabelas.anuncios_externos.splice(0, 1);
    expect((await c.rodar(R2)).fechados).toBe(2);
    expect(c.caso('S1').resolucao).toBe('fora_de_escopo');
  });

  it('filhos são itens planos; retirado fica fora e o pai não volta a ser legado', async () => {
    const filho = (id: string, sku: string, itemId: string, retirado = false) =>
      ({ id, org_id: ORG, anuncio_externo_id: 'a1', sku, item_externo_id: itemId, retirado });
    const c = cenario({ anuncios_externos_itens: [filho('i1', 'S1', 'MLB2'), filho('i2', 'S2', 'MLB3', true)] });
    c.ml.MLB2 = { total: 7, porVariacao: {}, full: false, status: 'ativo' };
    await c.rodar(R1);
    expect(c.lidos).toEqual(['MLB2']);
    expect(c.casos()).toMatchObject([{ codigo: 'S1', item_externo_id: 'MLB2', saldo_ml: 7 }]);

    const d = cenario({ anuncios_externos_itens: [filho('i1', 'S1', 'MLB2', true)] });
    await d.rodar(R1);
    expect(d.lidos).toEqual([]);
  });

  it('saldo vem da família mais recente', async () => {
    const c = cenario({ variacoes: [
      variacao('S1', 0, { id: 'f2', criado_em: '2026-01-02T00:00:00+00:00' }), variacao('S1', 99), variacao('S2', 3),
    ] });
    await c.rodar(R1);
    expect(c.casos()).toEqual([]);
  });

  it.each(['pendente', 'processando', 'pronto', 'publicando'])(
    'canônica em %s (planilha ainda não publicada) adia o SKU sem tocar no caso', async (status) => {
      const c = cenario();
      await c.rodar(R1);
      c.tabelas.variacoes.push(variacao('S1', 500, { id: 'f2', status, criado_em: '2026-01-09T00:00:00+00:00' }));
      await c.rodar(R2);
      expect(c.caso('S1')).toMatchObject({ saldo_local: 99, ultima_rodada: R1, resolvida_em: null, avisada_em: null });
      expect(c.caso('S2').avisada_em).toBe(R2);
    });

  it('SKU que perdeu a variação local fecha como fora_de_escopo', async () => {
    const c = cenario();
    await c.rodar(R1);
    c.tabelas.variacoes.splice(0, 1);
    await c.rodar(R2);
    expect(c.caso('S1')).toMatchObject({ resolucao: 'fora_de_escopo', resolvida_em: R2 });
    expect(c.caso('S2').avisada_em).toBe(R2);
  });

  it('sem o módulo estoque fecha os casos abertos; arquivada não mexe', async () => {
    const c = cenario();
    await c.rodar(R1);
    c.tabelas.organizations[0].modulos_habilitados = [];
    expect(await c.rodar(R2)).toMatchObject({ fechados: 2, lidos: 0 });
    expect(c.casos().every((x) => x.resolucao === 'fora_de_escopo' && x.resolvida_em === R2)).toBe(true);

    const a = cenario();
    await a.rodar(R1);
    Object.assign(a.tabelas.organizations[0], { modulos_habilitados: [], arquivada_em: R1 });
    await a.rodar(R2);
    expect(a.casos().every((x) => x.resolvida_em === null)).toBe(true);
  });

  it('variacoes_externas vazio e sem filhos: inconclusivo, não abre nem fecha', async () => {
    const c = cenario();
    await c.rodar(R1);
    c.tabelas.anuncios_externos[0].variacoes_externas = {};
    expect(await c.rodar(R2)).toEqual({ lidos: 0, abertos: 0, avisados: 0, fechados: 0, inconclusivos: 1 });
    expect(c.casos()).toHaveLength(2);
    expect(c.casos().every((x) => x.resolvida_em === null && x.ultima_rodada === R1)).toBe(true);
  });

  it('mesmo item em duas raízes: une os SKUs, cada um com o seu codigo_pai', async () => {
    const c = cenario({ anuncios_externos: [
      anuncio('a1', 'MLB1', { S1: '11' }),
      anuncio('a2', 'MLB1', { S1: '11', S2: '12' }, { codigo_pai: 'PAI2' }),
    ] });
    expect((await c.rodar(R1)).abertos).toBe(2);
    expect(c.lidos).toEqual(['MLB1']);
    expect(c.caso('S1').codigo_pai).toBe('PAI1');
    expect(c.caso('S2').codigo_pai).toBe('PAI2');
  });

  it('falha da RPC de participantes lança e não altera caso', async () => {
    let falhar = false;
    const c = cenario({}, { falha: (t, op) => falhar && t === 'kit_skus_participantes' && op === 'rpc' });
    await c.rodar(R1);
    const antes = structuredClone(c.casos());
    falhar = true;
    await expect(c.rodar(R2)).rejects.toThrow('skusParticipantes');
    expect(c.casos()).toEqual(antes);
  });

  it('marca avisada_em em lotes de até 80 ids (URL curta)', async () => {
    const lotesDeId: number[] = [];
    const n = Array.from({ length: 170 }, (_, i) => String(i).padStart(3, '0'));
    const c = cenario({
      anuncios_externos: n.map((k) => anuncio(`a${k}`, `MLB${k}`, { [`S${k}`]: `MLB${k}` })),
      variacoes: n.map((k) => variacao(`S${k}`, 2)),
    }, { lotesDeId });
    for (const k of n) c.ml[`MLB${k}`] = { total: 1, porVariacao: {}, full: false, status: 'ativo' };
    await c.rodar(R1);
    await c.rodar(R2);
    expect(lotesDeId).toEqual([80, 80, 10]);
  });

  it('lê 1.001 SKUs por inteiro', async () => {
    const n = Array.from({ length: 1001 }, (_, i) => String(i).padStart(4, '0'));
    const c = cenario({
      anuncios_externos: n.map((k) => anuncio(`a${k}`, `MLB${k}`, { [`S${k}`]: `MLB${k}` })),
      variacoes: n.map((k) => variacao(`S${k}`, 2)),
    });
    for (const k of n) c.ml[`MLB${k}`] = { total: 1, porVariacao: {}, full: false, status: 'ativo' };
    expect(await c.rodar(R1)).toMatchObject({ lidos: 1001, abertos: 1001 });
    expect((await c.rodar(R2)).avisados).toBe(1001);
    expect(c.casos().every((x) => x.avisada_em === R2)).toBe(true);
  });

  it('envio falha: a retentativa da mesma rodada avisa e grava avisada_em', async () => {
    const c = cenario();
    await c.rodar(R1);
    c.envio.falha = true;
    await expect(c.rodar(R2)).rejects.toThrow('envio caiu');
    expect(c.caso('S1').avisada_em).toBeNull();
    c.envio.falha = false;
    await c.rodar(R2);
    expect(c.mensagens).toHaveLength(1);
    expect(c.caso('S1').avisada_em).toBe(R2);
  });

  it('avisada_em falha depois do envio: a retentativa não duplica a mensagem', async () => {
    let falhar = false;
    const c = cenario({}, { falha: (_t, op, patch) => falhar && op === 'update' && !!patch?.avisada_em });
    await c.rodar(R1);
    falhar = true;
    await expect(c.rodar(R2)).rejects.toThrow();
    falhar = false;
    await c.rodar(R2);
    expect(c.mensagens).toHaveLength(1);
    expect(c.caso('S1').avisada_em).toBe(R2);
  });

  it.each(['variacoes', 'anuncios_externos', 'anuncios_externos_itens', 'familias', 'estoque_movimentos', 'estoque_divergencias', 'organizations'])(
    'falha de leitura em %s lança e não altera nada', async (tabela) => {
      let falhar = false;
      const c = cenario({}, { falha: (t, op) => falhar && t === tabela && op === 'select' });
      await c.rodar(R1);
      const antes = structuredClone(c.casos());
      falhar = true;
      await expect(c.rodar(R2)).rejects.toThrow();
      expect(c.casos()).toEqual(antes);
    });

  it('rodada de um disparo anterior, organização arquivada, sem módulo ou sem conexão: sem trabalho', async () => {
    const velha = cenario();
    await velha.rodar(R1, R2);
    const arquivada = cenario({ organizations: [{ id: ORG, modulos_habilitados: ['estoque'], arquivada_em: R1 }] });
    await arquivada.rodar(R1);
    const semModulo = cenario({ organizations: [{ id: ORG, modulos_habilitados: [], arquivada_em: null }] });
    await semModulo.rodar(R1);
    const semCx = cenario();
    semCx.deps.resolverConexao = (() => Promise.resolve(null)) as any;
    await semCx.rodar(R1);
    for (const c of [velha, arquivada, semModulo, semCx]) {
      expect(c.lidos).toEqual([]);
      expect(c.casos()).toEqual([]);
    }
  });

  it('retentativa do mesmo disparo às 12:00 é a mesma rodada; a partir do slot seguinte é descartada', async () => {
    const slot = '2026-01-10T11:45:00.000Z';
    const c = cenario();
    await c.rodar(slot, '2026-01-10T12:00:00.000Z');
    expect((await c.rodar(slot, '2026-01-10T17:14:59.000Z')).avisados).toBe(0);
    expect(c.lidos).toHaveLength(2);
    await c.rodar(slot, '2026-01-10T17:15:00.000Z');
    expect(c.lidos).toHaveLength(2);
  });

  it('retentativa com um SKU a mais manda nova mensagem que o cita', async () => {
    const c = cenario({
      anuncios_externos: [anuncio('a1', 'MLB1', { S1: '11', S2: '12' }), anuncio('a2', 'MLB2', { S3: '31' })],
      variacoes: [variacao('S1', 99), variacao('S2', 5), variacao('S3', 9)],
    });
    c.ml.MLB2 = item({ '31': 1 });
    await c.rodar(R1);
    c.ml.MLB2 = 'erro';
    await c.rodar(R2);
    c.ml.MLB2 = item({ '31': 1 });
    await c.rodar(R2);
    expect(c.mensagens).toHaveLength(2);
    expect(c.mensagens[1].texto).toContain('SKU S3');
    expect(c.mensagens[1].texto).not.toContain('SKU S1');
    expect(c.mensagens[1].chave).not.toBe(c.mensagens[0].chave);
    expect(c.caso('S3').avisada_em).toBe(R2);
  });

  it.each(['pendente', 'publicando', 'erro'])('raiz em %s: não é lida, não abre nem fecha', async (status) => {
    const c = cenario();
    await c.rodar(R1);
    c.tabelas.anuncios_externos[0].status = status;
    expect(await c.rodar(R2)).toEqual({ lidos: 0, abertos: 0, avisados: 0, fechados: 0, inconclusivos: 1 });
    expect(c.lidos).toEqual(['MLB1']);
    expect(c.casos().every((x) => x.resolvida_em === null && x.ultima_rodada === R1)).toBe(true);
  });

  const filhoDe = (status: string, extra: Linha = {}) =>
    ({ id: 'i1', org_id: ORG, anuncio_externo_id: 'a1', sku: 'S1', item_externo_id: 'MLB2', retirado: false, status, ...extra });

  it.each(['remocao_pendente', 'compensacao_pendente', 'criacao_incerta', 'pendente', 'erro'])(
    'filho em %s: não é lido, não fecha; retirado fecha', async (status) => {
      const c = cenario({ anuncios_externos_itens: [filhoDe('ativo')] });
      c.ml.MLB2 = { total: 7, porVariacao: {}, full: false, status: 'ativo' };
      await c.rodar(R1);
      c.tabelas.anuncios_externos_itens[0].status = status;
      expect(await c.rodar(R2)).toEqual({ lidos: 0, abertos: 0, avisados: 0, fechados: 0, inconclusivos: 1 });
      expect(c.lidos).toEqual(['MLB2']);
      expect(c.caso('S1')).toMatchObject({ resolvida_em: null, ultima_rodada: R1, avisada_em: null });
      c.tabelas.anuncios_externos_itens[0].retirado = true;
      expect((await c.rodar(R3)).fechados).toBe(1);
      expect(c.caso('S1').resolucao).toBe('fora_de_escopo');
    });

  const familia = (id: string, itemId: string, vars: [string, string | null][], extra: Linha = {}) => ({
    id, org_id: ORG, status: 'publicado', codigo_pai: 'PAIF', ml_item_id: itemId, criado_em: '2026-01-01T00:00:00+00:00',
    variacoes: vars.map(([codigo, ml_variation_id]) => ({ codigo, ml_variation_id })), ...extra,
  });

  it('anúncio que só existe em familias entra, com a família mais recente e item plano por sentinela', async () => {
    const c = cenario({
      anuncios_externos: [],
      familias: [
        familia('f1', 'MLB1', [['S1', '99'], ['S2', '12']]),
        familia('f2', 'MLB1', [['S1', '11'], ['SEM', null]], { criado_em: '2026-01-02T00:00:00+00:00' }),
        familia('f3', 'MLB5', [['S3', 'MLB5']]),
      ],
      variacoes: [variacao('S1', 99), variacao('S2', 5), variacao('S3', 9)],
    });
    c.ml.MLB5 = { total: 1, porVariacao: {}, full: false, status: 'ativo' };
    expect((await c.rodar(R1)).abertos).toBe(3);
    expect(c.caso('S1')).toMatchObject({ item_externo_id: 'MLB1', codigo_pai: 'PAIF', saldo_ml: 0 });
    expect(c.caso('S3')).toMatchObject({ item_externo_id: 'MLB5', saldo_ml: 1 });

    // Família deixou de estar publicada: a linha segue lá, então o caso não fecha.
    for (const f of c.tabelas.familias) f.status = 'publicando';
    expect(await c.rodar(R2)).toMatchObject({ lidos: 0, fechados: 0, inconclusivos: 2 });
    c.tabelas.familias.length = 0;
    expect((await c.rodar(R3)).fechados).toBe(3);
  });

  it('variação já vinculada pela família mais nova não vira ambígua com a antiga; na mesma família continua', async () => {
    const c = cenario({
      anuncios_externos: [],
      familias: [
        familia('f1', 'MLB1', [['VELHO', '11'], ['OUTRO', '12']]),
        familia('f2', 'MLB1', [['NOVO', '11']], { criado_em: '2026-01-02T00:00:00+00:00' }),
      ],
      variacoes: [variacao('NOVO', 99), variacao('VELHO', 50), variacao('OUTRO', 5)],
    });
    await c.rodar(R1);
    expect(c.casos().map((x) => x.codigo).sort()).toEqual(['NOVO', 'OUTRO']);

    const d = cenario({ anuncios_externos: [], familias: [familia('f1', 'MLB1', [['S1', '11'], ['S2', '11']])] });
    await d.rodar(R1);
    expect(d.casos()).toEqual([]);
  });

  it('familias não repete item já visto em raiz em transição nem em filho retirado', async () => {
    const c = cenario({
      anuncios_externos: [anuncio('a1', 'MLB1', { S1: '11' }, { status: 'erro' }), anuncio('a2', 'MLB9', { S2: '12' })],
      anuncios_externos_itens: [filhoDe('ativo', { anuncio_externo_id: 'a2', retirado: true })],
      familias: [familia('f1', 'MLB1', [['S1', '11']]), familia('f2', 'MLB2', [['S2', 'MLB2']])],
    });
    await c.rodar(R1);
    expect(c.lidos).toEqual([]);
    expect(c.casos()).toEqual([]);
  });

  it('só faz GET no ML', async () => {
    const metodos: string[] = [];
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      metodos.push(`${init?.method ?? 'GET'} ${new URL(url).pathname}`);
      return Promise.resolve(new Response(JSON.stringify([{ status_code: 200, body: {
        id: 'MLB1', available_quantity: 0, status: 'active', variations: [{ id: 11, available_quantity: 0 }],
      } }])));
    });
    const c = cenario();
    c.deps.lerEstoqueItens = lerEstoqueItens;
    await c.rodar(R1);
    await c.rodar(R2);
    expect(c.mensagens).toHaveLength(1);
    expect(metodos).toEqual(['GET /items/bulk', 'GET /items/bulk']);
  });
});
