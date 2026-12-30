import { describe, expect, it } from 'vitest';
import type { SituacaoFull } from '../../_shared/reposicao/tipos';
import { processarEnvioFull } from '../envio-full';

const ctx = { orgId: 'o1', userId: 'u1' };
const id = '00000000-0000-4000-8000-000000000001';
function montar(situacoes: Record<string, SituacaoFull> = {}, erro: { code?: string; message: string } | null = null, aVenda: string[] = [], filaCai = false) {
  const rpcs: unknown[] = []; const filtros: unknown[] = []; const lidos: string[][] = [];
  const envios = { n: 0 }; const repedidos: unknown[] = [];
  const consulta = { eq(c: string, v: unknown) { filtros.push([c, v]); return consulta; }, in(c: string, v: unknown) { repedidos.push([c, v]); return consulta; }, then: (f: (r: unknown) => void) => f({ data: [{ codigo: 'A1', cor: 'Azul', tamanho: 'P', codigo_pai: 'A', produto: 'Blusa' }, { codigo_pai: 'A', produto: 'Blusa' }, { codigo_pai: 'B', produto: 'Calça' }], error: null }) };
  const db = { rpc: async (nome: string, args: unknown) => { rpcs.push([nome, args]); return { data: erro ? null : { status: 'reservado' }, error: erro }; }, from: () => ({ select: () => consulta, update: () => consulta }) };
  return { rpcs, filtros, lidos, envios, repedidos, deps: { db: db as never, situacaoFull: async (p: string[]) => { lidos.push(p); return situacoes; },
    enviarReservas: async () => { envios.n++; if (filaCai) throw new Error('fila'); }, aindaAVenda: async () => aVenda } };
}
const reservar = { action: 'envio_full_acao', acao: 'reservar', envioId: id, dados: { versao: 2 } };

describe('processarEnvioFull', () => {
  it('reservar relê no ML só os produtos do plano e chama a RPC com org e usuário do token', async () => {
    const m = montar({ A: 'fora', B: 'fora' });
    expect((await processarEnvioFull(m.deps, ctx, { ...reservar, orgId: 'outra' })).status).toBe(200);
    expect(m.lidos).toEqual([['A', 'B']]);
    expect(m.filtros).toContainEqual(['org_id', 'o1']);
    expect(m.rpcs).toEqual([['envio_full_acao', { p_org: 'o1', p_user: 'u1', p_envio: id, p_acao: 'reservar', p_dados: { versao: 2 } }]]);
  });
  it.each([['full', 'já está no Full'], ['kit', 'faz parte de um kit'], ['nao_lida', 'não pôde ser lido'], [undefined, 'não tem anúncio']] as const)('produto %s não é reservado', async (s, texto) => {
    const m = montar(s ? { A: 'fora', B: s } : { A: 'fora' });
    const r = await processarEnvioFull(m.deps, ctx, reservar);
    expect([r.status, m.rpcs.length]).toEqual([409, 0]);
    expect(r.body.error).toContain(`Calça ${texto}`);
  });
  it('recusa da RPC vira mensagem; erro cru do banco não vaza; desconhecido lança', async () => {
    const marcar = { action: 'envio_full_acao', acao: 'separar', envioId: id, dados: {} };
    expect(await processarEnvioFull(montar({}, { code: '23514', message: 'Reserve o plano antes.' }).deps, ctx, marcar)).toEqual({ status: 409, body: { error: 'Reserve o plano antes.' } });
    expect((await processarEnvioFull(montar({}, { code: '23505', message: 'duplicate key value violates unique constraint' }).deps, ctx, marcar)).body.error).toMatch(/Outra pessoa/);
    expect((await processarEnvioFull(montar({}, { code: '22P02', message: 'invalid input syntax' }).deps, ctx, marcar)).body.error).toBe('Dados inválidos.');
    await expect(processarEnvioFull(montar({}, { code: 'XX000', message: 'boom' }).deps, ctx, marcar)).rejects.toThrow('boom');
  });
  it('ADR-0236: mudança na reserva manda o estoque novo na hora; fila fora do ar não desfaz a ação; recusa não manda', async () => {
    for (const [acao, n] of [['reservar', 1], ['quantidade', 1], ['cancelar', 1], ['separar', 0], ['remessa', 0]] as const) {
      const m = montar({ A: 'fora', B: 'fora' });
      await processarEnvioFull(m.deps, ctx, { ...reservar, acao });
      expect([acao, m.envios.n]).toEqual([acao, n]);
    }
    expect((await processarEnvioFull(montar({ A: 'fora', B: 'fora' }, null, [], true).deps, ctx, reservar)).status).toBe(200);
    const r = montar({}, { code: '23514', message: 'x' });
    await processarEnvioFull(r.deps, ctx, { ...reservar, acao: 'cancelar' });
    expect(r.envios.n).toBe(0);
  });
  it('ADR-0236: despachar só com o ML confirmando a saída da venda; senão pede de novo e recusa', async () => {
    const dados = { status: 'reservado', versao: 3, remessa: '1' };
    const ok = montar();
    expect((await processarEnvioFull(ok.deps, ctx, { ...reservar, acao: 'despachar', dados })).status).toBe(200);
    expect(ok.rpcs).toEqual([['envio_full_despachar', { p_org: 'o1', p_user: 'u1', p_envio: id, p_valor: true, p_dados: dados }]]);
    const ruim = montar({}, null, ['A1']);
    const r = await processarEnvioFull(ruim.deps, ctx, { ...reservar, acao: 'despachar', dados });
    expect([r.status, ruim.rpcs.length, ruim.envios.n]).toEqual([409, 0, 1]);
    expect(r.body.error).toContain('Blusa Azul P');
    expect(ruim.repedidos).toEqual([['codigo', ['A1']]]);
    const volta = montar({}, null, ['A1']);
    expect((await processarEnvioFull(volta.deps, ctx, { ...reservar, acao: 'desfazer_despacho', dados })).status).toBe(200);
    expect(volta.rpcs).toEqual([['envio_full_despachar', expect.objectContaining({ p_valor: false })]]);
  });
  it('ação desconhecida, id inválido e lista vazia não chegam ao banco', async () => {
    const m = montar();
    for (const c of [{ ...reservar, acao: 'apagar' }, { ...reservar, envioId: 'x' }, { action: 'envio_full_salvar', itens: [] }, { action: 'envio_full_salvar', itens: [{}], rascunhoId: 'x' }]) expect((await processarEnvioFull(m.deps, ctx, c)).status).toBe(400);
    expect(m.rpcs).toEqual([]);
  });
});
