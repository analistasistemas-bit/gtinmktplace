// ADR-0223 §5: kit com peça no Mercado Envios Full não abre transferência de reposição (guardar nem repor) e avisa.
import { describe, it, expect } from 'vitest';
import {
  alvosDe, codigosComFull, executarReposicao, type DepsReposicao, type FotoKit, type KitFoto, type SkuFoto,
} from '../reposicao.ts';
import { lerOferta } from '../ml-oferta.ts';

const sku = (codigo: string, saldo: number, estado: SkuFoto['estado'] = 'guardado'): SkuFoto =>
  ({ codigo, saldo, estado, versao: 1, pendente: false });
const combo = (codigo: string, saldo: number, cores: string[]) =>
  ({ codigo, saldo, publicado: true, pendente: false, componentes: cores.map((c) => ({ codigo: c, quantidade: 1 })) });
const kit = (skus: KitFoto['skus']): KitFoto => ({ id: 'K1', meta: 3, reposicaoAuto: true, soEmKit: true, skus });

function cenario(foto: FotoKit, comFull: DepsReposicao['comFull']) {
  const chamadas: string[] = [];
  const consultas: string[][] = [];
  const avisos: Array<{ texto: string; chave: string }> = [];
  const deps: DepsReposicao = {
    foto: async () => structuredClone(foto),
    sobra: async () => ({ ok: true }),
    async guardar(codigos) { chamadas.push(`guardar ${codigos.join(',')}`); return { ok: true, transferenciaId: 'TG' }; },
    async repor(kitId) { chamadas.push(`repor ${kitId}`); return { ok: true, transferenciaId: 'TR' }; },
    async enfileirarSaga(id) { chamadas.push(`saga ${id}`); },
    reativar: async () => 'reativado',
    esquecerPausa: async () => {},
    async avisar(texto, chave) { avisos.push({ texto, chave }); },
    registrarAviso: async () => {},
    concluirAviso: async () => {},
    async comFull(codigos) { consultas.push([...codigos].sort()); return comFull(codigos); },
  };
  return { deps, chamadas, consultas, avisos };
}
const lista = (full: string[]) => async (codigos: string[]) => codigos.filter((c) => full.includes(c));
const REPOR: FotoKit = { kits: [kit([combo('KPB', 2, ['P', 'B'])])], skus: [sku('P', 5), sku('B', 5)], pausas: [], avisos: [] };

describe('executarReposicao com peça Full', () => {
  it('reposição: item Full não guarda nem repõe, e avisa o operador com a chave do kit', async () => {
    // Repor: KPB abaixo da meta, P e B guardados. B no Full → nada de transferência e sem retentativa infinita.
    const repor = cenario(REPOR, lista(['B']));
    expect(await executarReposicao(repor.deps, 'K1')).toEqual({ retentar: false });
    expect(repor.chamadas).toEqual([]);
    expect(repor.consultas).toEqual([['B', 'KPB', 'P']]);
    expect(repor.avisos).toHaveLength(1);
    expect(repor.avisos[0].chave).toBe('kit_full:K1');
    expect(repor.avisos[0].texto).toContain('B');
    expect(repor.avisos[0].texto).toContain('Este anúncio está no Mercado Envios Full');

    // Guardar: B em Sobra volta a Guardado com o parceiro P; P no Full → não guarda.
    const guardar = cenario({ kits: [kit([combo('KPB', 0, ['P', 'B'])])], skus: [sku('P', 2), sku('B', 2, 'sobra')], pausas: [], avisos: [] },
      lista(['P']));
    expect(await executarReposicao(guardar.deps, 'K1')).toEqual({ retentar: false });
    expect(guardar.chamadas).toEqual([]);
    expect(guardar.avisos.map((a) => a.chave)).toEqual(['kit_full:K1']);

    // Sem Full: segue como hoje, sem aviso.
    const normal = cenario(REPOR, lista([]));
    await executarReposicao(normal.deps, 'K1');
    expect(normal.chamadas).toEqual(['repor K1', 'saga TR']);
    expect(normal.avisos).toEqual([]);
  });

  it('estoque só em meli_facility (oferta do UP) → zero transferência', async () => {
    // Itens sem logistic_type fulfillment: só o local meli_facility denuncia o Full.
    const f = (async (url: string) => {
      const u = String(url).replace('https://api.mercadolibre.com', '');
      const up = u.match(/user-products\/([^/]+)\/stock/)?.[1] ?? u.match(/user_product_id=([^&]+)/)?.[1];
      const r = (corpo: unknown) => new Response(JSON.stringify(corpo), { status: 200, headers: { 'x-version': '1' } });
      if (u.includes('/stock')) {
        return r({ locations: [{ type: up === 'UP-B' ? 'meli_facility' : 'selling_address', quantity: 5 }] });
      }
      if (u.startsWith('/users/me')) return r({ id: 9 });
      if (u.includes('/items/search')) return r({ results: [`MLB-${up}`], paging: { total: 1 } });
      const id = u.match(/ids=([^&]+)/)![1];
      return r([{ status_code: 200, body: { id, user_product_id: id.replace('MLB-', ''), status: 'active', sub_status: [] } }]);
    }) as unknown as typeof fetch;
    const alvos = [
      { codigo: 'P', up_id: 'UP-P', item_ids: ['MLB-UP-P'] },
      { codigo: 'B', up_id: 'UP-B', item_ids: ['MLB-UP-B'] },
    ];
    const c = cenario(REPOR, (codigos) => codigosComFull(alvos.filter((a) => codigos.includes(a.codigo)),
      (up, ids) => lerOferta('tok', up, ids, f)));
    await executarReposicao(c.deps, 'K1');
    expect(c.chamadas).toEqual([]);
    expect(c.avisos.map((a) => a.texto)).toEqual([expect.stringContaining('B com peça no Mercado Envios Full')]);
  });

  it('peça no Full: nenhum efeito antes da consulta (pausa desfeita, Sobra), kit inteiro parado', async () => {
    // P saiu de Guardado com pausa da automação; B no Full. Nada de reativar P nem gravar Sobra.
    const foto: FotoKit = { kits: [kit([combo('KPB', 2, ['P', 'B'])])], skus: [sku('P', 5, 'normal'), sku('B', 5)],
      pausas: [{ codigo: 'P', itemId: 'MLB-P' }], avisos: [] };
    const c = cenario(foto, lista(['B']));
    let reativou = 0;
    let sobras = 0;
    c.deps.reativar = async () => { reativou++; return 'reativado'; };
    c.deps.sobra = async () => { sobras++; return { ok: true }; };
    expect(await executarReposicao(c.deps, 'K1')).toEqual({ retentar: false });
    expect(reativou).toBe(0);
    expect(sobras).toBe(0);
    expect(c.chamadas).toEqual([]);
    expect(c.avisos.map((a) => a.chave)).toEqual(['kit_full:K1']);
  });

  it('consulta de Full que falha: nenhum efeito, retenta o kit', async () => {
    const foto: FotoKit = { kits: [kit([combo('KPB', 2, ['P', 'B'])])], skus: [sku('P', 5, 'normal'), sku('B', 5)],
      pausas: [{ codigo: 'P', itemId: 'MLB-P' }], avisos: [] };
    const c = cenario(foto, async () => { throw new Error('ML 500'); });
    let reativou = 0;
    c.deps.reativar = async () => { reativou++; return 'reativado'; };
    expect(await executarReposicao(c.deps, 'K1')).toEqual({ retentar: true });
    expect(reativou).toBe(0);
    expect(c.chamadas).toEqual([]);
  });
});


// I2: um SKU com vínculos vivos em dois UPs (um próprio, um Full). A leitura de Full (`soVivos`) devolve os dois; o alvo
// da RPC (padrão) segue um por código.
describe('alvosDe × dois UPs vivos no mesmo SKU (I2)', () => {
  const linhas = [
    { sku: 'P', item_externo_id: 'MLB1', user_product_id: 'UP1', catalog_listing_id: null, retirado: false },
    { sku: 'P', item_externo_id: 'MLB2', user_product_id: 'UP2', catalog_listing_id: 'MLB2C', retirado: false },
    { sku: 'P', item_externo_id: 'MLB3', user_product_id: 'UP3', catalog_listing_id: null, retirado: true },
  ];
  const admin = {
    from: () => {
      const f: Array<(r: Record<string, unknown>) => boolean> = [];
      const api: Record<string, unknown> = {
        select: () => api, not: () => api,
        eq: (c: string, v: unknown) => { f.push((r) => c === 'org_id' || r[c] === v); return api; },
        in: (c: string, vs: unknown[]) => { f.push((r) => vs.includes(r[c])); return api; },
        then: (res: (v: unknown) => unknown) => Promise.resolve({ data: linhas.filter((r) => f.every((x) => x(r))), error: null }).then(res),
      };
      return api;
    },
  } as never;

  it('soVivos devolve todos os UPs vivos; padrão, um alvo por código', async () => {
    expect((await alvosDe(admin, 'O', ['P'], true)).map((a) => a.up_id)).toEqual(['UP1', 'UP2']);
    expect(await alvosDe(admin, 'O', ['P'])).toEqual([{ codigo: 'P', up_id: 'UP1', item_ids: ['MLB1'] }]);
  });

  it('codigosComFull: lista repetida lê cada UP uma vez só (org sem Full, F)', async () => {
    const lidos: string[] = [];
    const a = { codigo: 'P', up_id: 'UP-A', item_ids: ['MLB-A'] };
    const b = { codigo: 'B', up_id: 'UP-B', item_ids: ['MLB-B'] };
    expect(await codigosComFull([a, b, a, b], async (u) => { lidos.push(u); return { temFull: false }; })).toEqual([]);
    expect(lidos).toEqual(['UP-A', 'UP-B']);
  });
  // R5: leitor que lança quando a busca do UP não traz um esperado (só MLB1 aparece).
  const buscaSoMLB1 = async (_u: string, ids: string[]) => {
    if (ids.includes('MLB2')) throw new Error('UP UP1: busca sem MLB2');
    return { temFull: false };
  };
  it.each([[['MLB1'], ['MLB2']], [['MLB2'], ['MLB1']]])(
    'codigosComFull: mesmo UP com listas %j e %j, busca só com MLB1 → lança (bloqueia), nas duas ordens (R5)', async (x, y) => {
      const lidos: string[][] = [];
      const ler = async (u: string, ids: string[]) => { lidos.push(ids); return buscaSoMLB1(u, ids); };
      await expect(codigosComFull([{ codigo: 'P', up_id: 'UP1', item_ids: x }, { codigo: 'Q', up_id: 'UP1', item_ids: y }], ler))
        .rejects.toThrow(/MLB2/);
      expect(lidos).toHaveLength(1);
    });
  it('codigosComFull: Full num UP compartilhado vale para todos os códigos associados (R5)', async () => {
    expect(await codigosComFull([{ codigo: 'P', up_id: 'UP1', item_ids: ['MLB1'] }, { codigo: 'Q', up_id: 'UP1', item_ids: ['MLB2'] }],
      async () => ({ temFull: true }))).toEqual(['P', 'Q']);
  });
  it.each([['UP1'], ['UP2']])('codigosComFull com os dois UPs: Full em %s → código Full uma vez só', async (up) => {
    const alvos = [...await alvosDe(admin, 'O', ['P']), ...await alvosDe(admin, 'O', ['P'], true)];
    expect(await codigosComFull(alvos, async (u) => ({ temFull: u === up }))).toEqual(['P']);
  });
});
