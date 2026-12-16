import { describe, expect, it } from 'vitest';
import { comPrazo, lerSaldos, lerUltimaVenda, lerUnidades30, PRAZO_ESTOQUE_MS } from '../estoque-io.ts';

const ORG = 'org-A';
type Op = [string, ...unknown[]];
type Chamada = { tabela: string; ops: Op[] };
type Res = { data?: unknown; count?: number; error: { message: string } | null };

/** Cliente Supabase falso: registra a cadeia de cada `from` e responde, por tabela, na ordem da fila. */
function fake(filas: Record<string, Res[]>) {
  const chamadas: Chamada[] = [];
  const admin = {
    from(tabela: string) {
      const c: Chamada = { tabela, ops: [] };
      chamadas.push(c);
      const b: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'not', 'neq', 'in', 'order', 'range', 'gte', 'lt']) {
        b[m] = (...a: unknown[]) => { c.ops.push([m, ...a]); return b; };
      }
      b.then = (ok: (r: Res) => unknown, falha: (e: unknown) => unknown) => {
        const prox = filas[tabela]?.shift();
        if (!prox) return Promise.reject(new Error(`sem resposta para ${tabela}`)).then(ok, falha);
        return Promise.resolve(prox).then(ok, falha);
      };
      return b;
    },
  };
  return { admin: admin as never, chamadas };
}
const ok = (data: unknown): Res => ({ data, error: null });
const tem = (c: Chamada, ...op: Op) => c.ops.some((o) => JSON.stringify(o) === JSON.stringify(op));
const daTabela = (cs: Chamada[], t: string) => cs.filter((c) => c.tabela === t);

const fam = (id: string, pai: string, extra: Record<string, unknown> = {}) =>
  ({ id, codigo_pai: pai, nome_pai: `Nome ${pai}`, kit_base_codigo_pai: null, kit_multiplicador: null, ...extra });
const vari = (familia_id: string, codigo: string, extra: Record<string, unknown> = {}) =>
  ({ familia_id, codigo, nome: null, cor: 'Azul', tamanho: 'M', estoque: 5, custo: '12.5', ...extra });

describe('lerSaldos', () => {
  const filasBase = (over: Record<string, Res[]> = {}) => ({
    familias: [ok([])], variacoes: [ok([])], kit_variacao_skus: [ok([])],
    anuncios_externos_itens: [ok([])], anuncios_externos: [ok([])], ...over,
  });

  it('filtra org_id em toda tabela lida', async () => {
    const { admin, chamadas } = fake(filasBase());
    await lerSaldos(admin, ORG);
    for (const t of ['familias', 'variacoes', 'kit_variacao_skus', 'anuncios_externos_itens', 'anuncios_externos']) {
      const cs = daTabela(chamadas, t);
      expect(cs.length, t).toBeGreaterThan(0);
      for (const c of cs) expect(tem(c, 'eq', 'org_id', ORG), t).toBe(true);
    }
    expect(tem(daTabela(chamadas, 'anuncios_externos_itens')[0], 'eq', 'anuncios_externos.org_id', ORG)).toBe(true);
  });

  it('duas famílias do mesmo codigo_pai: só a mais nova (primeira na ordem criado_em desc)', async () => {
    const { admin, chamadas } = fake(filasBase({
      familias: [ok([fam('f-nova', 'P1'), fam('f-velha', 'P1')])],
      variacoes: [ok([vari('f-nova', 'SKU-N'), vari('f-velha', 'SKU-V')])],
    }));
    const linhas = await lerSaldos(admin, ORG);
    expect(linhas.map((l) => l.codigo)).toEqual(['SKU-N']);
    expect(tem(daTabela(chamadas, 'familias')[0], 'order', 'criado_em', { ascending: false })).toBe(true);
  });

  it('mesmo SKU em dois codigo_pai devolve as duas linhas', async () => {
    const { admin } = fake(filasBase({
      familias: [ok([fam('f1', 'P1'), fam('f2', 'P2')])],
      variacoes: [ok([vari('f1', 'SKU-X'), vari('f2', 'SKU-X')])],
    }));
    const linhas = await lerSaldos(admin, ORG);
    expect(linhas.map((l) => [l.codigo, l.codigoPai])).toEqual([['SKU-X', 'P1'], ['SKU-X', 'P2']]);
  });

  it('SKU simples: campos, custo numérico, nome cai para a família e MLBs dos filhos e do legado', async () => {
    const { admin } = fake(filasBase({
      familias: [ok([fam('f1', 'P1')])],
      variacoes: [ok([vari('f1', 'A'), vari('f1', 'B', { nome: 'Var B', estoque: null, custo: null })])],
      anuncios_externos_itens: [ok([{ sku: 'A', item_externo_id: 'MLB2' }, { sku: 'A', item_externo_id: 'MLB1' }])],
      anuncios_externos: [ok([{ item_externo_id: 'MLB9', codigo_pai: 'P1', variacoes_externas: { B: {} } }])],
    }));
    const [a, b] = await lerSaldos(admin, ORG);
    expect(a).toEqual({
      codigo: 'A', codigoPai: 'P1', nome: 'Nome P1', produto: 'Nome P1', cor: 'Azul', tamanho: 'M', saldo: 5, custo: 12.5,
      tipo: 'simples', base: null, baseCodigoPai: null, multiplicador: null, mlbs: ['MLB1', 'MLB2'],
    });
    expect(b).toMatchObject({ codigo: 'B', nome: 'Var B', produto: 'Nome P1', saldo: null, custo: null, mlbs: ['MLB9'] });
  });

  it('kit vinculado: base é o SKU único da família base; saldo fica nulo (Task 3 calcula)', async () => {
    const { admin } = fake(filasBase({
      familias: [ok([fam('fk', 'KIT', { kit_base_codigo_pai: 'BASE', kit_multiplicador: 3 }), fam('fb', 'BASE')])],
      variacoes: [ok([vari('fk', 'KIT-1', { estoque: 0 }), vari('fb', 'BASE-1', { estoque: 10 })])],
    }));
    const linhas = await lerSaldos(admin, ORG);
    expect(linhas.find((l) => l.codigo === 'KIT-1')).toMatchObject({
      tipo: 'kit_vinculado', base: 'BASE-1', baseCodigoPai: 'BASE', multiplicador: 3, saldo: null,
    });
    expect(linhas.find((l) => l.codigo === 'BASE-1')).toMatchObject({ tipo: 'simples', saldo: 10 });
  });

  it('kit vinculado com base de várias variações ou ausente: base nula', async () => {
    const { admin } = fake(filasBase({
      familias: [ok([fam('fk', 'KIT', { kit_base_codigo_pai: 'BASE', kit_multiplicador: 2 }), fam('fb', 'BASE')])],
      variacoes: [ok([vari('fk', 'KIT-1'), vari('fb', 'B1'), vari('fb', 'B2')])],
    }));
    const linhas = await lerSaldos(admin, ORG);
    expect(linhas.find((l) => l.codigo === 'KIT-1')).toMatchObject({ tipo: 'kit_vinculado', base: null, multiplicador: 2 });
  });

  it('MLBs casam por (SKU, codigo_pai): o mesmo SKU em dois pais não troca anúncio', async () => {
    const { admin } = fake(filasBase({
      familias: [ok([fam('f1', 'P1'), fam('f2', 'P2')])],
      variacoes: [ok([vari('f1', 'X'), vari('f2', 'X'), vari('f1', 'Y')])],
      anuncios_externos_itens: [ok([
        { sku: 'X', item_externo_id: 'MLB-P2', anuncios_externos: { codigo_pai: 'P2' } },
        { sku: 'Y', item_externo_id: 'MLB-Y', anuncios_externos: { codigo_pai: 'P1' } },
        { sku: 'Y', item_externo_id: 'MLB-SEM-PAI' },
      ])],
    }));
    const l = await lerSaldos(admin, ORG);
    expect(l.find((x) => x.codigo === 'X' && x.codigoPai === 'P1')!.mlbs).toEqual([]);
    expect(l.find((x) => x.codigo === 'X' && x.codigoPai === 'P2')!.mlbs).toEqual(['MLB-P2']);
    expect(l.find((x) => x.codigo === 'Y')!.mlbs).toEqual(['MLB-SEM-PAI', 'MLB-Y']);
  });

  it('porSku (Vendas SKU): um SKU só pela família mais nova; SKU só da família mais antiga entra', async () => {
    const { admin } = fake(filasBase({
      familias: [ok([fam('f-nova', 'P1'), fam('f-velha', 'P1'), fam('f-outra', 'P2')])],
      variacoes: [ok([vari('f-nova', 'N'), vari('f-velha', 'V', { estoque: 7 }), vari('f-velha', 'N', { estoque: 99 }), vari('f-outra', 'V', { estoque: 1 })])],
    }));
    const l = await lerSaldos(admin, ORG, true);
    expect(l.map((x) => [x.codigo, x.codigoPai, x.saldo])).toEqual([['N', 'P1', 5], ['V', 'P1', 7]]);
  });

  it('kit com variação: SKU de kit_variacao_skus, saldo próprio da variação', async () => {
    const { admin } = fake(filasBase({
      familias: [ok([fam('fk', 'KV')])],
      variacoes: [ok([vari('fk', 'KV-P-AZ', { estoque: 4 })])],
      kit_variacao_skus: [ok([{ codigo: 'KV-P-AZ' }])],
    }));
    const [l] = await lerSaldos(admin, ORG);
    expect(l).toMatchObject({ tipo: 'kit_variacao', saldo: 4, base: null, multiplicador: null });
  });

  it('pagina além de 1.000 linhas', async () => {
    const muitas = Array.from({ length: 1000 }, (_, i) => vari('f1', `S${i}`));
    const { admin, chamadas } = fake(filasBase({
      familias: [ok([fam('f1', 'P1')])],
      variacoes: [ok(muitas), ok([vari('f1', 'ULT')])],
    }));
    const linhas = await lerSaldos(admin, ORG);
    expect(linhas).toHaveLength(1001);
    const [p1, p2] = daTabela(chamadas, 'variacoes');
    expect(tem(p1, 'range', 0, 999)).toBe(true);
    expect(tem(p2, 'range', 1000, 1999)).toBe(true);
  });

  it('erro de leitura lança', async () => {
    const { admin } = fake(filasBase({ familias: [{ data: null, error: { message: 'fora' } }] }));
    await expect(lerSaldos(admin, ORG)).rejects.toThrow('estoque.familias');
  });
});

describe('lerUltimaVenda', () => {
  it('filtra org nas duas tabelas e só vendas faturáveis com código; guarda o máximo por código', async () => {
    const { admin, chamadas } = fake({
      ml_vendas_itens: [ok([
        { codigo: 'A', ml_vendas: { date_closed: '2026-12-01T10:00:00Z' } },
        { codigo: 'A', ml_vendas: [{ date_closed: '2026-12-05T10:00:00Z' }] },
        { codigo: 'A', ml_vendas: { date_closed: '2026-11-01T10:00:00Z' } },
        { codigo: 'B', ml_vendas: { date_closed: '2026-10-01T10:00:00Z' } },
      ])],
    });
    const m = await lerUltimaVenda(admin, ORG);
    expect([...m]).toEqual([['A', '2026-12-05T10:00:00Z'], ['B', '2026-10-01T10:00:00Z']]);
    const [c] = chamadas;
    expect(c.tabela).toBe('ml_vendas_itens');
    expect(tem(c, 'eq', 'org_id', ORG)).toBe(true);
    expect(tem(c, 'eq', 'ml_vendas.org_id', ORG)).toBe(true);
    expect(tem(c, 'in', 'ml_vendas.status', ['paid', 'partially_refunded', 'refunded'])).toBe(true);
    expect(tem(c, 'neq', 'codigo', '')).toBe(true);
    expect(tem(c, 'not', 'ml_vendas.date_closed', 'is', null)).toBe(true);
  });
});

describe('lerUnidades30', () => {
  const agora = new Date('2026-12-16T15:00:00Z'); // 12:00 BRT
  const venda = (status: string, itens: unknown[]) => ({
    id: 'v' + Math.random(), org_id: ORG, order_id: 1, pack_id: null, status, date_closed: '2026-12-10T12:00:00Z', itens,
  });
  const item = (codigo: string | null, quantity: number) => ({ ml_item_id: 'MLB1', variation_id: null, titulo: 't', codigo, ean: null, quantity, unit_price: 10, org_id: ORG });

  it('soma só faturáveis, ignora código vazio e usa janela BRT terminando agora; filtra org', async () => {
    const { admin, chamadas } = fake({
      ml_vendas: [
        { count: 3, error: null },
        ok([
          venda('paid', [item('A', 2), item(' B ', 1)]),
          venda('refunded', [item('A', 3)]),
          venda('cancelled', [item('A', 100)]),
          venda('paid', [item(null, 7), item('', 7)]),
        ]),
      ],
    });
    const m = await lerUnidades30(admin, ORG, agora);
    expect(Object.fromEntries(m)).toEqual({ A: 5, B: 1 });
    expect(chamadas.length).toBeGreaterThan(0);
    for (const c of chamadas) {
      expect(c.tabela).toBe('ml_vendas');
      expect(tem(c, 'eq', 'org_id', ORG)).toBe(true);
      expect(tem(c, 'gte', 'date_closed', '2026-11-16T15:00:00.000Z')).toBe(true); // agora − 30×24 h, como Vendas SKU
      expect(tem(c, 'lt', 'date_closed', agora.toISOString())).toBe(true);
    }
  });
});

describe('comPrazo', () => {
  it('prazo já vencido ao entrar: indisponível mesmo com a promessa já resolvida', async () => {
    await expect(comPrazo(Promise.resolve(7), Date.now() - 1)).resolves.toEqual({ estado: 'indisponivel' });
  });
  it('promessa que resolve depois de vencido o prazo: indisponível', async () => {
    const lenta = Promise.resolve().then(() => { const t = Date.now() + 40; while (Date.now() < t); return 7; });
    await expect(comPrazo(lenta, Date.now() + 10)).resolves.toEqual({ estado: 'indisponivel' });
  });
  it('promessa pendente passa do prazo: indisponível', async () => {
    await expect(comPrazo(new Promise(() => {}), Date.now() + 10)).resolves.toEqual({ estado: 'indisponivel' });
  });
  it('promessa que resolve antes devolve o valor; rejeição propaga', async () => {
    await expect(comPrazo(Promise.resolve(7), Date.now() + 1000)).resolves.toBe(7);
    await expect(comPrazo(Promise.reject(new Error('x')), Date.now() + 1000)).rejects.toThrow('x');
  });
  it('prazo padrão', () => expect(PRAZO_ESTOQUE_MS).toBe(45_000));
});
