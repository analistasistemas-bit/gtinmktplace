import { describe, expect, it, vi } from 'vitest';
import { SemAcessoRodada, rotear, type Acumulado } from '../../_shared/rodada/rodada.ts';
import type { ConexaoCanal } from '../../_shared/canais/conexao.ts';
import type { PedidoML } from '../../_shared/faturamento/venda.ts';
import type { ClaimML } from '../../_shared/faturamento/devolucao.ts';
import { LOTE_PENDENCIAS } from '../../_shared/faturamento/pendencias.ts';
import { LOTE_CLAIMS, LOTE_ENRIQUECER, LOTE_RETORNOS, LOTE_MENSAGENS, LOTE_PEDIDOS, desfechoPedido, passoReconciliar, resultadoVazio, type DepsReconciliar, type ParamsReconciliar } from '../passo.ts';

const PARAMS: ParamsReconciliar = { desde: '2026-09-24T12:00:00.000Z', ate: '2026-09-27T12:00:00.000Z', hojeBRT: '2026-09-27' };
const CX: ConexaoCanal = { id: 'cx-1', orgId: 'org-1', canal: 'mercado_livre', contaExternaId: '999', expiresAt: null };
const INICIO = '2026-09-27T12:00:00.000Z';

const embaralhar = <T>(xs: T[]): T[] => {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};
const pedidos = (n: number): PedidoML[] => Array.from({ length: n }, (_, i) => ({ id: i + 1 }));
const claims = (n: number): ClaimML[] => Array.from({ length: n }, (_, i) => ({ id: 100 + i + 1, status: 'opened' }));
// Pendências vêm por order_id em ordem de TEXTO (lerPendencias), 'o01'..'oNN'.
const idsPend = (n: number) => Array.from({ length: n }, (_, i) => `o${String(i + 1).padStart(2, '0')}`);

function criarDeps(over: Partial<DepsReconciliar> = {}, pend: string[] = []) {
  const deps = {
    conexao: vi.fn(async () => ({ cx: CX, userId: 'user-1' as string | null })),
    token: vi.fn(async () => 'tok'),
    perguntas: vi.fn(async () => 4),
    claimsPendentes: vi.fn(async () => embaralhar(claims(23))),
    processarClaims: vi.fn(async (_t: string, _cx: ConexaoCanal, _u: string, _o: string, cs: ClaimML[]) => cs.length),
    pedidosDaJanela: vi.fn(async () => embaralhar(pedidos(60))),
    pedidoPorId: vi.fn(async (_t: string, id: string): Promise<PedidoML> => ({ id })),
    pendencias: vi.fn(async (depoisDe: string, limite: number) => pend.filter((id) => id > depoisDe).slice(0, limite)),
    registrarPendencias: vi.fn(async () => 0),
    pendentesAtivos: vi.fn(async () => 0),
    agora: vi.fn(() => INICIO),
    processarPedidos: vi.fn(async (_t: string, _cx: ConexaoCanal, _u: string, _o: string, ps: PedidoML[]) =>
      ({ ok: ps.map((p) => String(p.id)), falhas: [] as string[], mpFalhou: [] as string[] })),
    packsNaoLidos: vi.fn(async () => embaralhar(Array.from({ length: 23 }, (_, i) => String(9000 + i + 1)))),
    processarPacksMensagens: vi.fn(async (_t: string, _cx: ConexaoCanal, _u: string, _o: string, ps: string[]) => ps.length),
    // 23 linhas antigas sem enriquecimento (claim_id 201..223), paginadas por claim_id como o real.
    enriquecer: vi.fn(async (_t: string, _cx: ConexaoCanal, _u: string, _o: string, depoisDe: number, limite: number) => {
      const ids = Array.from({ length: 23 }, (_, i) => 201 + i).filter((id) => id > depoisDe).slice(0, limite);
      return { n: ids.length, ultimo: ids.length ? ids[ids.length - 1] : null };
    }),
    // ADR-0181 (adendo): devoluções sem chegada/nota. Padrão: nenhuma pendente (os testes de antes ficam iguais).
    retornos: vi.fn(async (_t: string, _cx: ConexaoCanal, _o: string, _d: number, _l: number) => ({ n: 0, ultimo: null as number | null })),
    // 51 tentativas abertas (ids a01..a51), páginas de 50 por id como o real.
    posvendaPendentes: vi.fn(async (_t: string, _cx: ConexaoCanal, _u: string, _o: string, depoisDe: string) => {
      const ids = Array.from({ length: 51 }, (_, i) => `a${String(i + 1).padStart(2, '0')}`).filter((id) => id > depoisDe).slice(0, 50);
      return { n: ids.length, ultimo: ids.length === 50 ? ids[ids.length - 1] : null };
    }),
    liberacoes: vi.fn(async () => ({ n: 3, proximoAte: null as string | null, falhou: false })),
    // ADR-0211: desligada por padrão (DRENAR_CANCELAMENTOS ausente) — os testes de antes valem como estão na main.
    drenagemLigada: vi.fn(() => false),
    drenarCancelamentos: vi.fn(async (_t: string, _cx: ConexaoCanal, _u: string, _l: string, _i: number) => ({ concluidos: 0, pendentes: 0 })),
    ...over,
  };
  return deps;
}

const rodar = (deps: DepsReconciliar, cursor: string | null, acumulado: Acumulado = {}) =>
  passoReconciliar(deps, 'org-1')({ cursor, acumulado, params: PARAMS });

const lotePedidos = (deps: ReturnType<typeof criarDeps>) =>
  (deps.processarPedidos.mock.calls.at(-1)![4] as PedidoML[]).map((p) => Number(p.id));

describe('passoReconciliar', () => {
  it('1. cursor null sem pendências → perguntas| sem processar; com 3 → processa e perguntas|; perguntas → claims|', async () => {
    const vazio = criarDeps();
    const r0 = await rodar(vazio, null);
    expect(r0.proximo).toBe('perguntas|');
    expect(vazio.processarPedidos).not.toHaveBeenCalled();
    expect(vazio.registrarPendencias).not.toHaveBeenCalled();

    const tres = criarDeps({}, idsPend(3));
    const r1 = await rodar(tres, null);
    expect(r1.proximo).toBe('perguntas|');
    expect(tres.pendencias).toHaveBeenCalledWith('', LOTE_PENDENCIAS);
    expect(tres.pedidoPorId.mock.calls.map((c) => c[1])).toEqual(['o01', 'o02', 'o03']);
    expect(lotePedidos(tres).length).toBe(3);
    expect(tres.processarPedidos).toHaveBeenCalledWith('tok', CX, 'user-1', 'org-1', expect.any(Array));
    expect(tres.registrarPendencias).toHaveBeenCalledWith(['o01', 'o02', 'o03'], INICIO, [], null);
    expect(r1.acumulado.reconciliados).toBe(3);

    const r2 = await rodar(tres, 'perguntas|', r1.acumulado);
    expect(r2.proximo).toBe('claims|');
    expect(tres.perguntas).toHaveBeenCalledWith('tok', 'user-1', 'org-1');
    expect(r2.acumulado.perguntas).toBe(4);
  });

  it('2. conexão null ou userId null → fim sem pedir token', async () => {
    const semCx = criarDeps({ conexao: vi.fn(async () => null) });
    expect((await rodar(semCx, null)).proximo).toBeNull();
    expect(semCx.token).not.toHaveBeenCalled();

    const semDono = criarDeps({ conexao: vi.fn(async () => ({ cx: CX, userId: null })) });
    expect((await rodar(semDono, 'vendas|20')).proximo).toBeNull();
    expect(semDono.token).not.toHaveBeenCalled();
  });

  it('3. 23 claims pendentes → 10/10/3 por id numérico, depois mensagens|; processarClaims recebe objetos', async () => {
    expect(LOTE_CLAIMS).toBe(10);
    const deps = criarDeps();
    const lote = () => (deps.processarClaims.mock.calls.at(-1)![4] as ClaimML[]);

    const r1 = await rodar(deps, 'claims|');
    expect(lote().map((c) => c.id)).toEqual(Array.from({ length: 10 }, (_, i) => 101 + i));
    expect(lote()[0]).toEqual({ id: 101, status: 'opened' });
    expect(r1.proximo).toBe('claims|110');
    expect(deps.claimsPendentes).toHaveBeenCalledWith('tok', 'user-1', '999');
    expect(deps.processarClaims).toHaveBeenCalledWith('tok', CX, 'user-1', 'org-1', expect.any(Array));

    const r2 = await rodar(deps, r1.proximo, r1.acumulado);
    expect(lote().map((c) => c.id)).toEqual(Array.from({ length: 10 }, (_, i) => 111 + i));
    expect(r2.proximo).toBe('claims|120');

    const r3 = await rodar(deps, r2.proximo, r2.acumulado);
    expect(lote().map((c) => c.id)).toEqual([121, 122, 123]);
    expect(r3.proximo).toBe('claims|123');
    expect(r3.acumulado.claims).toBe(23);

    const r4 = await rodar(deps, r3.proximo, r3.acumulado);
    expect(r4.proximo).toBe('enriquecer|');
    expect(deps.processarClaims).toHaveBeenCalledTimes(3);
  });

  it('3a. enriquecer: 23 linhas → 20/3 paginadas pelo último claim_id, depois mensagens|', async () => {
    expect(LOTE_ENRIQUECER).toBe(20);
    const deps = criarDeps();
    const r1 = await rodar(deps, 'enriquecer|', { claims: 2 });
    expect(deps.enriquecer).toHaveBeenLastCalledWith('tok', CX, 'user-1', 'org-1', 0, 20);
    expect(r1.proximo).toBe('enriquecer|220');
    const r2 = await rodar(deps, r1.proximo, r1.acumulado);
    expect(deps.enriquecer).toHaveBeenLastCalledWith('tok', CX, 'user-1', 'org-1', 220, 20);
    expect(r2.proximo).toBe('enriquecer|223');
    const r3 = await rodar(deps, r2.proximo, r2.acumulado);
    expect(r3.proximo).toBe('retornos|');
    expect(r3.acumulado).toEqual({ claims: 2, enriquecidos: 23 });
    const r4 = await rodar(deps, r3.proximo, r3.acumulado);
    expect(r4.proximo).toBe('mensagens|');
  });

  it('3a2. enriquecer: lote com falha de leitura (n < lote) avança o cursor mesmo assim, sem travar', async () => {
    const deps = criarDeps({ enriquecer: vi.fn(async (_t, _cx, _u, _o, depoisDe: number) =>
      depoisDe === 0 ? { n: 19, ultimo: 220 } : { n: 0, ultimo: null }) });
    const r1 = await rodar(deps, 'enriquecer|');
    expect(r1.proximo).toBe('enriquecer|220');
    expect(r1.acumulado.enriquecidos).toBe(19);
    const r2 = await rodar(deps, r1.proximo, r1.acumulado);
    expect(r2.proximo).toBe('retornos|');
  });

  it('3a3. retornos: 12 devoluções pendentes → 5/5/2 paginadas pelo último claim_id, depois mensagens|', async () => {
    expect(LOTE_RETORNOS).toBe(5);
    const ids = Array.from({ length: 12 }, (_, i) => 301 + i);
    const deps = criarDeps({ retornos: vi.fn(async (_t, _cx, _o, depoisDe: number, limite: number) => {
      const lote = ids.filter((id) => id > depoisDe).slice(0, limite);
      return { n: lote.length, ultimo: lote.length ? lote[lote.length - 1] : null };
    }) });
    const r1 = await rodar(deps, 'retornos|');
    expect(deps.retornos).toHaveBeenLastCalledWith('tok', CX, 'org-1', 0, 5);
    expect(r1.proximo).toBe('retornos|305');
    const r2 = await rodar(deps, r1.proximo, r1.acumulado);
    expect(deps.retornos).toHaveBeenLastCalledWith('tok', CX, 'org-1', 305, 5);
    expect(r2.proximo).toBe('retornos|310');
    const r3 = await rodar(deps, r2.proximo, r2.acumulado);
    expect(r3.proximo).toBe('retornos|312');
    const r4 = await rodar(deps, r3.proximo, r3.acumulado);
    expect(r4.proximo).toBe('mensagens|');
    expect(r4.acumulado).toEqual({ retornos: 12 });
  });

  it('3b. mensagens: 23 packs não lidos → 10/10/3 por id numérico com cursor, depois posvenda|', async () => {
    expect(LOTE_MENSAGENS).toBe(10);
    const deps = criarDeps();
    const lote = () => deps.processarPacksMensagens.mock.calls.at(-1)![4] as string[];
    const r1 = await rodar(deps, 'mensagens|', { claims: 2 });
    expect(deps.packsNaoLidos).toHaveBeenCalledWith('tok');
    expect(deps.processarPacksMensagens.mock.calls[0].slice(0, 4)).toEqual(['tok', CX, 'user-1', 'org-1']);
    expect(lote()).toEqual(Array.from({ length: 10 }, (_, i) => String(9000 + i + 1)));
    expect(r1.proximo).toBe('mensagens|9010');
    const r2 = await rodar(deps, r1.proximo, r1.acumulado);
    expect(r2.proximo).toBe('mensagens|9020');
    const r3 = await rodar(deps, r2.proximo, r2.acumulado);
    expect(lote()).toEqual(['9021', '9022', '9023']);
    expect(r3.proximo).toBe('mensagens|9023');
    const r4 = await rodar(deps, r3.proximo, r3.acumulado);
    expect(r4.proximo).toBe('posvenda|');
    expect(r4.acumulado).toEqual({ claims: 2, mensagens: 23 });
    expect(deps.processarPacksMensagens).toHaveBeenCalledTimes(3);
  });

  it('3c. posvenda: 51 tentativas → página de 50 com cursor pelo último id, depois a 51ª, depois vendas|', async () => {
    const deps = criarDeps();
    const r1 = await rodar(deps, 'posvenda|', { claims: 2 });
    expect(deps.posvendaPendentes).toHaveBeenLastCalledWith('tok', CX, 'user-1', 'org-1', '');
    expect(r1.proximo).toBe('posvenda|a50');
    const r2 = await rodar(deps, r1.proximo, r1.acumulado);
    expect(deps.posvendaPendentes).toHaveBeenLastCalledWith('tok', CX, 'user-1', 'org-1', 'a50');
    expect(r2.proximo).toBe('vendas|');
    expect(r2.acumulado).toEqual({ claims: 2, posvenda: 51 });
    const zero = criarDeps({ posvendaPendentes: vi.fn(async () => ({ n: 0, ultimo: null })) });
    expect((await rodar(zero, 'posvenda|')).acumulado).toEqual({});
  });

  it('4. vendas com 60 pedidos → 25/25/10, depois liberacoes|', async () => {
    expect(LOTE_PEDIDOS).toBe(25);
    const deps = criarDeps();
    const r1 = await rodar(deps, 'vendas|');
    expect(lotePedidos(deps)).toEqual(Array.from({ length: 25 }, (_, i) => i + 1));
    expect(r1.proximo).toBe('vendas|25');
    expect(deps.pedidosDaJanela).toHaveBeenCalledWith('tok', { desde: PARAMS.desde, ate: PARAMS.ate });

    const r2 = await rodar(deps, r1.proximo, r1.acumulado);
    expect(lotePedidos(deps)).toEqual(Array.from({ length: 25 }, (_, i) => i + 26));
    expect(r2.proximo).toBe('vendas|50');

    const r3 = await rodar(deps, r2.proximo, r2.acumulado);
    expect(lotePedidos(deps)).toEqual(Array.from({ length: 10 }, (_, i) => i + 51));
    expect(r3.proximo).toBe('vendas|60');
    expect(r3.acumulado.reconciliados).toBe(60);
    // Sucesso também passa por registrarPendencias: o `ok` limpa pendência anterior do mesmo pedido.
    expect(deps.registrarPendencias).toHaveBeenCalledTimes(3);
    expect(deps.registrarPendencias.mock.calls[2]).toEqual([lotePedidos(deps).map(String), INICIO, [], null]);

    const r4 = await rodar(deps, r3.proximo, r3.acumulado);
    expect(r4.proximo).toBe('liberacoes|');
    expect(deps.processarPedidos).toHaveBeenCalledTimes(3);
  });

  it('5. liberacoes → fim, soma liberacoesCorrigidas com o hojeBRT gravado na abertura', async () => {
    const deps = criarDeps();
    const r = await rodar(deps, 'liberacoes|', { reconciliados: 7 });
    expect(r.proximo).toBeNull();
    expect(r.parcial).toBeNull();
    expect(r.acumulado).toEqual({ reconciliados: 7, liberacoesCorrigidas: 3 });
    expect(deps.liberacoes).toHaveBeenCalledWith('tok', CX, 'org-1', '2026-09-27', expect.any(String), PARAMS.ate);
  });

  it('5b. liberacoes em lotes: segue do proximoAte até acabar; MP não lido termina parcial', async () => {
    const PROX = '2026-09-10T08:00:00.000Z';
    const deps = criarDeps();
    vi.mocked(deps.liberacoes)
      .mockResolvedValueOnce({ n: 2, proximoAte: PROX, falhou: false })
      .mockResolvedValueOnce({ n: 1, proximoAte: null, falhou: true });
    const r1 = await rodar(deps, 'liberacoes|');
    expect(r1).toMatchObject({ proximo: `liberacoes|${PROX}`, acumulado: { liberacoesCorrigidas: 2 } });
    const r2 = await rodar(deps, r1.proximo, r1.acumulado);
    const [c1, c2] = vi.mocked(deps.liberacoes).mock.calls;
    expect(c2[5]).toBe(PROX);
    expect(c2[4]).toBe(c1[4]); // o início dos 120 dias não anda entre os lotes
    expect(Date.parse(PARAMS.ate) - Date.parse(c1[4])).toBe(120 * 86_400_000);
    expect(r2).toMatchObject({ proximo: null, parcial: 'leitura das liberações do MP falhou', acumulado: { liberacoesCorrigidas: 3 } });
  });

  it('6. token em toda etapa; SemAcessoRodada propaga de qualquer uma', async () => {
    const deps = criarDeps();
    const cursores = [null, 'perguntas|', 'claims|', 'enriquecer|', 'retornos|', 'mensagens|', 'posvenda|', 'vendas|', 'liberacoes|'];
    for (const c of cursores) await rodar(deps, c);
    expect(deps.token).toHaveBeenCalledTimes(cursores.length);

    for (const c of cursores) {
      const morto = criarDeps({ token: vi.fn(async () => { throw new SemAcessoRodada('invalid_grant'); }) }, idsPend(3));
      await expect(rodar(morto, c)).rejects.toBeInstanceOf(SemAcessoRodada);
      expect(morto.processarPedidos).not.toHaveBeenCalled();
      expect(morto.perguntas).not.toHaveBeenCalled();
      expect(morto.liberacoes).not.toHaveBeenCalled();
    }
  });

  it('7. pedidosDaJanela lança → rejeita, sem processar nem registrar', async () => {
    const deps = criarDeps({ pedidosDaJanela: vi.fn(async () => { throw new Error('ML 429'); }) });
    await expect(rodar(deps, 'vendas|')).rejects.toThrow('ML 429');
    expect(deps.processarPedidos).not.toHaveBeenCalled();
    expect(deps.registrarPendencias).not.toHaveBeenCalled();
  });

  it('7b. etapa desconhecida ou pos de vendas/claims não numérico → rejeita (nunca pula em silêncio)', async () => {
    await expect(rodar(criarDeps(), 'xyz|')).rejects.toThrow();
    await expect(rodar(criarDeps(), 'vendas|abc')).rejects.toThrow();
    await expect(rodar(criarDeps(), 'claims|abc')).rejects.toThrow();
    await expect(rodar(criarDeps(), 'mensagens|abc')).rejects.toThrow();
    await expect(rodar(criarDeps(), 'enriquecer|abc')).rejects.toThrow();
  });

  describe('8. pendências', () => {
    it('falha em vendas → registrarPendencias(ok, inicio, [id]) com inicio capturado antes do processamento', async () => {
      const deps = criarDeps({
        processarPedidos: vi.fn(async (_t: string, _cx: ConexaoCanal, _u: string, _o: string, ps: PedidoML[]) =>
          ({ ok: ps.filter((p) => p.id !== 7).map((p) => String(p.id)), falhas: ['7'], mpFalhou: [] as string[] })),
        registrarPendencias: vi.fn(async () => 1),
      });
      const r = await rodar(deps, 'vendas|');
      const ok = Array.from({ length: 25 }, (_, i) => String(i + 1)).filter((id) => id !== '7');
      expect(deps.registrarPendencias).toHaveBeenCalledWith(ok, INICIO, ['7'], expect.stringMatching(/^reconciliar: /));
      expect(deps.agora.mock.invocationCallOrder[0]).toBeLessThan(deps.pedidosDaJanela.mock.invocationCallOrder[0]);
      expect(deps.agora.mock.invocationCallOrder[0]).toBeLessThan(deps.processarPedidos.mock.invocationCallOrder[0]);
      expect(r.acumulado).toMatchObject({ reconciliados: 24, pedidosComFalha: 1, pedidosDescartados: 1 });
    });

    it('inicio da etapa pendencias é capturado antes de ler as pendências e os pedidos', async () => {
      const deps = criarDeps({}, idsPend(2));
      await rodar(deps, null);
      const t = deps.agora.mock.invocationCallOrder[0];
      expect(t).toBeLessThan(deps.pendencias.mock.invocationCallOrder[0]);
      expect(t).toBeLessThan(deps.pedidoPorId.mock.invocationCallOrder[0]);
      expect(deps.registrarPendencias.mock.calls[0][1]).toBe(INICIO);
    });

    it('fim com pendentesAtivos() > 0 → parcial', async () => {
      const deps = criarDeps({ pendentesAtivos: vi.fn(async () => 2) });
      const r = await rodar(deps, 'liberacoes|', { pedidosDescartados: 1 });
      expect(r.proximo).toBeNull();
      expect(r.parcial).toBe('2 pedido(s) pendente(s)');
    });

    it('fim sem pendência ativa mas com descartados → parcial de descarte', async () => {
      const r = await rodar(criarDeps(), 'liberacoes|', { pedidosDescartados: 3 });
      expect(r.parcial).toBe('3 pedido(s) descartado(s) após 5 tentativas');
    });

    it('25 pendências → 20 e pendencias|<20º>, depois 5 e perguntas|', async () => {
      expect(LOTE_PENDENCIAS).toBe(20);
      const pend = idsPend(25);
      const deps = criarDeps({}, pend);
      const r1 = await rodar(deps, null);
      expect(deps.pedidoPorId).toHaveBeenCalledTimes(20);
      expect(r1.proximo).toBe(`pendencias|${pend[19]}`);

      const r2 = await rodar(deps, r1.proximo, r1.acumulado);
      expect(deps.pendencias).toHaveBeenLastCalledWith(pend[19], LOTE_PENDENCIAS);
      expect(deps.pedidoPorId).toHaveBeenCalledTimes(25);
      expect(r2.proximo).toBe('perguntas|');
      expect(r2.acumulado.reconciliados).toBe(25);
    });

    it('pedidoPorId que lança conta como falha; o resto segue', async () => {
      const deps = criarDeps({
        pedidoPorId: vi.fn(async (_t: string, id: string): Promise<PedidoML> => {
          if (id === 'o02') throw new Error('ML 500');
          return { id };
        }),
      }, idsPend(3));
      const r = await rodar(deps, null);
      expect((deps.processarPedidos.mock.calls[0][4] as PedidoML[]).map((p) => p.id)).toEqual(['o01', 'o03']);
      expect(deps.registrarPendencias).toHaveBeenCalledWith(['o01', 'o03'], INICIO, ['o02'], expect.stringMatching(/^reconciliar: /));
      expect(r.proximo).toBe('perguntas|');
      expect(r.acumulado.pedidosComFalha).toBe(1);
    });

    it('todas as leituras falham → não chama processarPedidos, registra as falhas', async () => {
      const deps = criarDeps({ pedidoPorId: vi.fn(async () => { throw new Error('ML 500'); }) }, idsPend(2));
      await rodar(deps, null);
      expect(deps.processarPedidos).not.toHaveBeenCalled();
      expect(deps.registrarPendencias).toHaveBeenCalledWith([], INICIO, ['o01', 'o02'], expect.stringMatching(/^reconciliar: /));
    });
  });
});

describe('10. MP não lido (carregarLiquidoMPDoPedido null) → nem ok nem falha', () => {
  it('desfechoPedido: MP ok → ok; MP null → mpFalhou; exceção → falhas (e devolve o erro)', async () => {
    const r = resultadoVazio();
    expect(await desfechoPedido(r, '1', async () => true)).toBeNull();
    expect(await desfechoPedido(r, '2', async () => false)).toBeNull();
    const boom = new Error('upsert falhou');
    expect(await desfechoPedido(r, '3', async () => { throw boom; })).toBe(boom);
    expect(r).toEqual({ ok: ['1'], falhas: ['3'], mpFalhou: ['2'] });
  });

  // processarPedidos falso que classifica com o helper real: o id 2 teve MP null, o 3 lançou.
  const processarComMP = () => vi.fn(async (_t: string, _cx: ConexaoCanal, _u: string, _o: string, ps: PedidoML[]) => {
    const r = resultadoVazio();
    for (const p of ps) {
      await desfechoPedido(r, String(p.id), async () => {
        if (String(p.id) === '3' || p.id === 'o03') throw new Error('ML 500');
        return !(String(p.id) === '2' || p.id === 'o02');
      });
    }
    return r;
  });

  it('vendas: id com MP null fica fora de ok e de falhas em registrarPendencias; mpFalhou conta', async () => {
    const deps = criarDeps({ pedidosDaJanela: vi.fn(async () => pedidos(4)), processarPedidos: processarComMP() });
    const r = await rodar(deps, 'vendas|');
    const [ok, inicio, falhas] = deps.registrarPendencias.mock.calls[0];
    expect(ok).toEqual(['1', '4']);
    expect(falhas).toEqual(['3']);
    expect(inicio).toBe(INICIO);
    expect(ok).not.toContain('2');
    expect(falhas).not.toContain('2');
    expect(r.acumulado).toMatchObject({ reconciliados: 2, pedidosComFalha: 1, mpFalhou: 1 });
  });

  it('pendencias: idem — a pendência do MP null não é apagada nem ganha tentativa; fim sai parcial', async () => {
    const deps = criarDeps({ processarPedidos: processarComMP(), pendentesAtivos: vi.fn(async () => 2) }, idsPend(4));
    const r = await rodar(deps, null);
    expect(deps.registrarPendencias).toHaveBeenCalledWith(['o01', 'o04'], INICIO, ['o03'], expect.stringMatching(/^reconciliar: /));
    expect(r.acumulado.mpFalhou).toBe(1);
    const f = await rodar(deps, 'liberacoes|', r.acumulado);
    expect(f.parcial).toBe('2 pedido(s) pendente(s)');
  });
});

describe('11. ADR-0211: drenagem de cancelamentos na execução em que a fila comum está vazia', () => {
  const ETAPAS = ['pendencias', 'perguntas', 'claims', 'enriquecer', 'retornos', 'mensagens', 'posvenda', 'vendas', 'liberacoes'];
  const INICIO_MS = Date.parse(INICIO);

  it('P10 (r5). desligada: cursor e acumulado IDÊNTICOS aos de antes do ADR-0211, sem chamar a drenagem', async () => {
    for (const n of [0, 3, 20, 25]) {
      const deps = criarDeps({}, idsPend(n));
      const passos: Array<[string | null, Acumulado]> = [];
      let r = await rodar(deps, null);
      for (let i = 0; i < 200 && r.proximo; i++) {
        passos.push([r.proximo, r.acumulado]);
        r = await rodar(deps, r.proximo, r.acumulado);
      }
      // Antes: lote curto (ou vazio) vai direto a perguntas|; lote cheio volta a pendencias|<último>.
      const esperado = n === 0 ? ['perguntas|'] : n === 3 ? ['perguntas|'] : n === 20 ? ['pendencias|o20', 'perguntas|']
        : ['pendencias|o20', 'perguntas|'];
      expect(passos.map(([c]) => c).slice(0, esperado.length), String(n)).toEqual(esperado);
      expect(Object.keys(r.acumulado).filter((k) => k.startsWith('cancelamentos')), String(n)).toEqual([]);
      expect(r.parcial ?? null, String(n)).toBeNull();
      expect(deps.drenarCancelamentos).not.toHaveBeenCalled();
    }
  });

  it('P1. nenhum cursor novo: as etapas de `proximo` são as de hoje', async () => {
    const deps = criarDeps({ drenagemLigada: vi.fn(() => true) }, idsPend(3));
    const vistas = new Set<string>();
    let r = await rodar(deps, null);
    for (let i = 0; i < 200 && r.proximo; i++) {
      vistas.add(r.proximo.split('|')[0]);
      r = await rodar(deps, r.proximo, r.acumulado);
    }
    expect(r.proximo).toBeNull();
    expect([...vistas].every((e) => ETAPAS.includes(e))).toBe(true);
  });

  it('P2/P6. fila comum vazia → drena com params.ate e o início da execução, sem processar pedidos; devolve perguntas|', async () => {
    const deps = criarDeps({ drenagemLigada: vi.fn(() => true) }, idsPend(3));
    const r = await rodar(deps, 'pendencias|o03');
    expect(r.proximo).toBe('perguntas|');
    expect(deps.drenarCancelamentos).toHaveBeenCalledWith('tok', CX, 'user-1', PARAMS.ate, INICIO_MS);
    expect(deps.processarPedidos).not.toHaveBeenCalled();
    expect(deps.registrarPendencias).not.toHaveBeenCalled();
  });

  it('P3/P8. a drenagem lança (inclusive prazo de registrar/reivindicar) → não lança, perguntas| e cancelamentosErro = 1', async () => {
    for (const erro of ['boom', 'registrar: tempo esgotado', 'reivindicar: tempo esgotado']) {
      const deps = criarDeps({ drenagemLigada: vi.fn(() => true), drenarCancelamentos: vi.fn(async () => { throw new Error(erro); }) });
      const r = await rodar(deps, null);
      expect(r.proximo, erro).toBe('perguntas|');
      expect(r.acumulado.cancelamentosErro, erro).toBe(1);
    }
  });

  it('P4. repetição da mesma execução drena de novo com o mesmo params.ate', async () => {
    const deps = criarDeps({ drenagemLigada: vi.fn(() => true) });
    await rodar(deps, null);
    await rodar(deps, null);
    expect(deps.drenarCancelamentos.mock.calls.map((c) => c[3])).toEqual([PARAMS.ate, PARAMS.ate]);
  });

  it('P5/P7. fim: pendentes ou erro de drenagem → parcial; zerados → igual a hoje', async () => {
    const deps = criarDeps({ drenagemLigada: vi.fn(() => true), drenarCancelamentos: vi.fn(async () => ({ concluidos: 4, pendentes: 3 })) });
    const r = await rodar(deps, null);
    expect(r.proximo).toBe('perguntas|');
    expect(r.acumulado).toMatchObject({ cancelamentosTratados: 4, cancelamentosPendentes: 3 });
    expect((await rodar(deps, 'liberacoes|', r.acumulado)).parcial).toBe('3 cancelamento(s) aguardando tratamento');
    expect((await rodar(criarDeps({ drenagemLigada: vi.fn(() => true) }), 'liberacoes|', { cancelamentosErro: 1 })).parcial).toBe('drenagem de cancelamentos falhou');
    expect((await rodar(criarDeps({ drenagemLigada: vi.fn(() => true), pendentesAtivos: vi.fn(async () => 2) }), 'liberacoes|', { cancelamentosPendentes: 1 })).parcial)
      .toBe('2 pedido(s) pendente(s); 1 cancelamento(s) aguardando tratamento');
    expect((await rodar(criarDeps({ drenagemLigada: vi.fn(() => true) }), 'liberacoes|', { cancelamentosPendentes: 0, cancelamentosErro: 0 })).parcial).toBeNull();
  });

  it('P9. o início passado à drenagem é o da entrada do passo, antes de conexão, token e pendências', async () => {
    const deps = criarDeps({ drenagemLigada: vi.fn(() => true) });
    deps.agora.mockReturnValueOnce('2026-09-27T11:59:00.000Z');
    await rodar(deps, null);
    expect(deps.drenarCancelamentos.mock.calls[0][4]).toBe(Date.parse('2026-09-27T11:59:00.000Z'));
    const t = deps.agora.mock.invocationCallOrder[0];
    expect(t).toBeLessThan(deps.conexao.mock.invocationCallOrder[0]);
    expect(t).toBeLessThan(deps.token.mock.invocationCallOrder[0]);
    expect(t).toBeLessThan(deps.pendencias.mock.invocationCallOrder[0]);
  });
});

describe('9. rotear no reconciliar', () => {
  const MSG = { modo: 'org', job: 'reconciliar', org_id: 'org-1', ciclo: '2026-09-27T12', params: PARAMS };
  it('MsgOrg → org com e sem flag', () => {
    expect(rotear(true, MSG, true)).toBe('org');
    expect(rotear(true, MSG, false)).toBe('org');
  });
  it("{modo:'org'} malformado → invalida", () => {
    expect(rotear(true, { modo: 'org' }, false)).toBe('invalida');
    expect(rotear(true, { ...MSG, params: null }, true)).toBe('invalida');
  });
  it('body do schedule: sem flag → legado, com flag → disparo', () => {
    expect(rotear(true, {}, false)).toBe('legado');
    expect(rotear(true, {}, true)).toBe('disparo');
  });
});
