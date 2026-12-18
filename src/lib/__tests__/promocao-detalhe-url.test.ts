import { describe, expect, it } from 'vitest';
import type { ItemPromocao, PaiDoItem } from '@/lib/promocoes';
import { paramsComView } from '@/lib/views';
import {
  CONFIG_PADRAO_PROMO, PARAMS_DE_ESTADO_PROMO, chaveUrlPromo, criarSnapshot, motivoSnapshotInvalido, casaItemPromo, chaveConfigPromo, configDoEstadoPromo, contagensPromo,
  escreverEstadoPromo, lerEstadoPromo, normalizarConfigPromo, palavrasBusca, type EstadoPromo,
} from '@/lib/promocao-detalhe-url';
import { REGISTRO_PROMO } from '@/lib/promocao-detalhe-colunas';

const item = (id: string, status: string, pior: ItemPromocao['pior_semaforo'], titulo = `Produto ${id}`) =>
  ({ ml_item_id: id, status, pior_semaforo: pior, titulo, projecao: [] }) as unknown as ItemPromocao;
// A convidado verde (PAI 1), B participando vermelho (PAI 1), C convidado vermelho (PAI 2), D participando verde (sem PAI).
const ITENS = [item('A', 'candidate', 'verde', 'Bermuda azul'), item('B', 'started', 'vermelho'), item('C', 'candidate', 'vermelho'), item('D', 'pending', 'verde')];
const MAPA = new Map<string, PaiDoItem>([['A', { codigo_pai: '1', nome: 'Bermuda' }], ['B', { codigo_pai: '1', nome: 'Bermuda' }], ['C', { codigo_pai: '2', nome: 'Short' }]]);
const ler = (q: string) => lerEstadoPromo(new URLSearchParams(q));
const ids = (e: EstadoPromo, q = '') => ITENS.filter((i) => casaItemPromo(i, e, palavrasBusca(q), MAPA)).map((i) => i.ml_item_id);

describe('estado da URL', () => {
  it('padrão omitido; inválido some; visão, semáforo e PAI com "não é" próprios', () => {
    expect(ler('')).toEqual({ visao: 'todos', filtros: { semaforo: null, pai: null }, markup: null });
    expect(ler('visao=xx&semaforo=roxo')).toEqual({ visao: 'todos', filtros: { semaforo: null, pai: null }, markup: null });
    const e = ler('visao=convidados&semaforo=vermelho&semaforo=amarelo&nao=semaforo&pai=1&naopai=pai');
    expect(e).toEqual({ visao: 'convidados', filtros: { semaforo: { valores: ['vermelho', 'amarelo'], negar: true }, pai: { valores: ['1'], negar: true } }, markup: null });
    // `nao=pai` (formato genérico) não nega o PAI: o "não é" dele mora em `naopai`.
    expect(ler('pai=1&nao=pai').filtros.pai).toEqual({ valores: ['1'] });
  });

  it('escrever troca só o estado: q e view ficam; padrões somem', () => {
    const sp = new URLSearchParams('q=bermuda&view=V1&visao=participando&semaforo=verde&pai=9&naopai=pai');
    const n = escreverEstadoPromo(sp, { visao: 'todos', filtros: { semaforo: { valores: ['vermelho'] }, pai: null }, markup: null });
    expect(n.toString()).toBe('q=bermuda&view=V1&semaforo=vermelho');
    const ida = escreverEstadoPromo(new URLSearchParams(), ler('visao=convidados&semaforo=verde&nao=semaforo&pai=1&naopai=pai'));
    expect(ler(ida.toString())).toEqual(ler('visao=convidados&semaforo=verde&nao=semaforo&pai=1&naopai=pai'));
  });
});

// Markup da cor de referência: (líquido - custo) / custo. M1 +50%, M2 +200%, M3 -10%, M4 sem custo.
const comMarkup = (id: string, liquido: number, custo: number | null) =>
  ({ ml_item_id: id, status: 'candidate', pior_semaforo: 'verde', titulo: id,
    projecao: [{ liquido, custo, semaforo: 'verde' }] }) as unknown as ItemPromocao;
const MK = [comMarkup('M1', 15, 10), comMarkup('M2', 30, 10), comMarkup('M3', 9, 10), comMarkup('M4', 9, null)];
const idsMk = (q: string) => MK.filter((i) => casaItemPromo(i, ler(q), [], MAPA)).map((i) => i.ml_item_id);

describe('faixa de markup', () => {
  it('limites inclusivos em %; só mín ou só máx; sem custo sai com faixa ativa', () => {
    expect(idsMk('')).toEqual(['M1', 'M2', 'M3', 'M4']);
    expect(idsMk('mkmin=50&mkmax=200')).toEqual(['M1', 'M2']);
    expect(idsMk('mkmin=51')).toEqual(['M2']);
    expect(idsMk('mkmax=0')).toEqual(['M3']);
    expect(idsMk('mkmin=-20&mkmax=-5')).toEqual(['M3']);
  });
  it('URL: inválido some, invertido troca, ida e volta', () => {
    expect(ler('mkmin=abc&mkmax=').markup).toBeNull();
    expect(ler('mkmin=300&mkmax=100').markup).toEqual({ min: 100, max: 300 });
    const n = escreverEstadoPromo(new URLSearchParams('q=x'), { ...ler(''), markup: { min: 10, max: null } });
    expect(n.toString()).toBe('q=x&mkmin=10');
    expect(ler(n.toString()).markup).toEqual({ min: 10, max: null });
  });
  it('vai na view', () => {
    const c = configDoEstadoPromo({ ...ler(''), markup: { min: 100, max: 300 } }, REGISTRO_PROMO.padrao);
    expect(lerEstadoPromo(new URLSearchParams(c.q)).markup).toEqual({ min: 100, max: 300 });
    expect(PARAMS_DE_ESTADO_PROMO).toContain('mkmin');
  });
});

describe('predicado', () => {
  it('visão, semáforo multi e "não é"', () => {
    expect(ids(ler('visao=convidados'))).toEqual(['A', 'C']);
    expect(ids(ler('visao=participando&semaforo=verde'))).toEqual(['D']);
    expect(ids(ler('semaforo=verde&semaforo=vermelho'))).toEqual(['A', 'B', 'C', 'D']);
    expect(ids(ler('semaforo=vermelho&nao=semaforo'))).toEqual(['A', 'D']);
  });
  it('PAI: item sem PAI só passa em "não é"; PAI inexistente na campanha', () => {
    expect(ids(ler('pai=1'))).toEqual(['A', 'B']);
    expect(ids(ler('pai=1&naopai=pai'))).toEqual(['C', 'D']);
    expect(ids(ler('pai=999'))).toEqual([]);
    expect(ids(ler('pai=999&naopai=pai'))).toEqual(['A', 'B', 'C', 'D']);
  });
  it('busca: todas as palavras, sem acento', () => {
    expect(ids(ler(''), 'bermúda AZUL')).toEqual(['A']);
    expect(ids(ler('visao=participando'), 'bermuda')).toEqual([]);
  });
  it('exceto ignora a própria faceta', () => {
    const e = ler('semaforo=verde&pai=2');
    expect(ITENS.filter((i) => casaItemPromo(i, e, [], MAPA, 'semaforo')).map((i) => i.ml_item_id)).toEqual(['C']);
    expect(ITENS.filter((i) => casaItemPromo(i, e, [], MAPA, 'pai')).map((i) => i.ml_item_id)).toEqual(['A', 'D']);
  });
});

describe('contagens', () => {
  it('cada faceta conta com visão, busca e as outras facetas, nunca ela mesma', () => {
    const c = contagensPromo(ITENS, ler('visao=todos&semaforo=verde&pai=1'), [], MAPA);
    expect(Object.fromEntries(c.semaforo)).toEqual({ verde: 1, vermelho: 1 });
    expect(Object.fromEntries(c.pai)).toEqual({ 1: 1 });
    const conv = contagensPromo(ITENS, ler('visao=convidados'), [], MAPA);
    expect(Object.fromEntries(conv.semaforo)).toEqual({ verde: 1, vermelho: 1 });
    expect(Object.fromEntries(conv.pai)).toEqual({ 1: 1, 2: 1 });
  });
});

describe('view', () => {
  const exib = REGISTRO_PROMO.padrao;
  it('config guarda visão e semáforo, nunca o PAI', () => {
    const c = configDoEstadoPromo(ler('visao=convidados&semaforo=vermelho&nao=semaforo&pai=1&naopai=pai'), exib);
    expect(c.q).toBe('visao=convidados&semaforo=vermelho&nao=semaforo');
  });
  it('normalizar tira PAI e lixo de config gravada', () => {
    expect(normalizarConfigPromo({ q: 'visao=participando&pai=1&naopai=pai&nao=pai&x=1', exibicao: exib }).q).toBe('visao=participando');
    expect(normalizarConfigPromo(null)).toEqual(CONFIG_PADRAO_PROMO);
  });
  it('aplicar view mantém PAI (com "não é"), busca e troca visão/semáforo', () => {
    const atual = new URLSearchParams('q=bermuda&pai=1&naopai=pai&semaforo=verde&nao=semaforo&view=V0');
    const cfg = normalizarConfigPromo({ q: 'visao=convidados&semaforo=vermelho', exibicao: exib });
    const n = paramsComView(atual, cfg, 'V1', PARAMS_DE_ESTADO_PROMO);
    expect(ler(n.toString())).toEqual({ visao: 'convidados', filtros: { semaforo: { valores: ['vermelho'] }, pai: { valores: ['1'], negar: true } }, markup: null });
    expect(n.get('q')).toBe('bermuda');
    expect(n.get('view')).toBe('V1');
  });
  it('chave canônica ignora ordem de valores', () => {
    const a = configDoEstadoPromo(ler('semaforo=verde&semaforo=vermelho'), exib);
    const b = configDoEstadoPromo(ler('semaforo=vermelho&semaforo=verde'), exib);
    expect(chaveConfigPromo(a)).toBe(chaveConfigPromo(b));
    expect(chaveConfigPromo(a)).not.toBe(chaveConfigPromo(CONFIG_PADRAO_PROMO));
  });
});

describe('confirmação pendente', () => {
  const base = new Map(ITENS.map((i) => [i.ml_item_id, { ...i, preco_avaliado: 80, preco_min: 70, preco_max: 90 } as ItemPromocao]));
  const sel = new Map([['A', { acao: 'aderir' as const, status: 'candidate' }], ['B', { acao: 'sair' as const, status: 'started' }]]);
  const url = chaveUrlPromo('/promocoes/P1', 'q=x&semaforo=verde&view=V1');
  const snap = criarSnapshot(url, 'aderir', ['A'], base, new Map([['A', 75]]), new Set());
  const ok = { url, base, selecionados: sel, simulados: new Map([['A', 75]]), fora: new Set<string>() };
  it('mesmo contexto vale; `view` não conta', () => {
    expect(motivoSnapshotInvalido(snap, ok)).toBeNull();
    expect(motivoSnapshotInvalido(snap, { ...ok, url: chaveUrlPromo('/promocoes/P1', 'semaforo=verde&q=x') })).toBeNull();
  });
  it('URL efetiva mudou (histórico antes do render) ou outra campanha → recusa', () => {
    expect(motivoSnapshotInvalido(snap, { ...ok, url: chaveUrlPromo('/promocoes/P1', 'q=x') })).toMatch(/filtro/);
    expect(motivoSnapshotInvalido(snap, { ...ok, url: chaveUrlPromo('/promocoes/P2', 'q=x&semaforo=verde') })).toMatch(/filtro/);
  });
  it('desmarcado, ação trocada ou sync que derruba a marcação → recusa', () => {
    expect(motivoSnapshotInvalido(snap, { ...ok, selecionados: new Map([...sel].filter(([id]) => id !== 'A')) })).toMatch(/seleção/);
    expect(motivoSnapshotInvalido(snap, { ...ok, selecionados: new Map([...sel, ['A', { acao: 'sair', status: 'candidate' }]]) })).toMatch(/seleção/);
    const virou = new Map([...base, ['A', { ...base.get('A')!, status: 'started' }]]);
    expect(motivoSnapshotInvalido(snap, { ...ok, base: virou })).toMatch(/seleção/);
  });
  it('sync que muda só o preço, a faixa ou o simulado → recusa', () => {
    expect(motivoSnapshotInvalido(snap, { ...ok, base: new Map([...base, ['A', { ...base.get('A')!, preco_avaliado: 79 }]]) })).toMatch(/atualizados/);
    expect(motivoSnapshotInvalido(snap, { ...ok, base: new Map([...base, ['A', { ...base.get('A')!, preco_max: 95 }]]) })).toMatch(/atualizados/);
    expect(motivoSnapshotInvalido(snap, { ...ok, simulados: new Map() })).toMatch(/atualizados/);
  });
  it('mesma URL, mas o alvo saiu do filtro (sync, vínculo PAI) → recusa; já estava fora → vale', () => {
    expect(motivoSnapshotInvalido(snap, { ...ok, fora: new Set(['A']) })).toMatch(/filtro/);
    const jaFora = criarSnapshot(url, 'aderir', ['A'], base, new Map([['A', 75]]), new Set(['A']));
    expect(motivoSnapshotInvalido(jaFora, { ...ok, fora: new Set(['A']) })).toBeNull();
  });
  it('alterar preço espera marcação de sair', () => {
    const alt = criarSnapshot(url, 'alterar_preco', ['B'], base, undefined, new Set());
    expect(motivoSnapshotInvalido(alt, { ...ok, simulados: undefined })).toBeNull();
  });
});
