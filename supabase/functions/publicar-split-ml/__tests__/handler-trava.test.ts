// ADR-0201 Task 14 — split × trava de escrita por MLB: trava todas as partições no ar antes de qualquer upload/GET/PUT,
// adia sem escrever em conflito (200), estende a trava antes do PUT de CADA partição e só solta no fim.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

type Linha = Record<string, unknown>;
const f = vi.hoisted(() => ({
  serve: vi.fn(),
  variacoes: [] as Linha[],
  linhas: [] as Linha[],
  familia: {} as Linha,
  eventos: [] as string[],
  updatesFamilia: [] as Linha[],
  reserva: { tipo: 'livre', dono: 'dono-split', posseAdiada: null } as Record<string, unknown>,
  reservar: vi.fn(),
  acordar: vi.fn(async () => {}),
  criarFormatoUp: false,
  putAmbiguo: false,
  falhaGetEm: null as string | null,
  // Rodada 3 (17/12): falhas de banco e relógio da edge.
  variacoesErr: false,
  familiaErr: false,
  familiaUpdateErr: false,
  relogio: 0,
  aoPut: null as null | (() => void),
  froms: [] as Array<{ tabela: string; t: number }>,
  recusa400Em: null as string | null,
  token: vi.fn(async () => 'tok'),
  // Rodada 4 (17/12): ordem de gravação × efeitos secundários, efeito que trava, resposta do POST de criação.
  ordem: [] as string[],
  espelharTrava: false,
  criarErro: null as null | Record<string, unknown>,
  aoCriar: null as null | (() => void),
}));

function builder(tabela: string) {
  f.froms.push({ tabela, t: f.relogio });
  let op = 'select';
  const resolver = () => {
    if (tabela === 'familias' && op === 'update' && f.familiaUpdateErr) return { data: null, error: { message: 'timeout' } };
    if (tabela === 'familias' && op === 'select' && f.familiaErr) return { data: null, error: { message: 'statement timeout' } };
    if (tabela === 'familias') return { data: { ...f.familia, organizations: { modulos_habilitados: [] } }, error: null };
    if (tabela === 'variacoes' && op === 'select' && f.variacoesErr) return { data: null, error: { message: 'statement timeout' } };
    if (tabela === 'variacoes') return { data: f.variacoes, error: null };
    if (tabela === 'anuncios_externos') return { data: f.linhas, error: null };
    if (tabela === 'lotes') return { data: { origem: 'planilha' }, error: null };
    return { data: [], error: null };
  };
  const q: Record<string, unknown> = {
    select: () => q, eq: () => q, in: () => q, is: () => q, order: () => q, range: () => q, upsert: () => q,
    update: (p: Linha) => {
      op = 'update';
      if (tabela === 'familias') { f.updatesFamilia.push(p); if ('status' in p) f.ordem.push(`status:${p.status}`); }
      return q;
    },
    single: async () => resolver(), maybeSingle: async () => resolver(),
    then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(resolver()).then(ok, ko),
  };
  return q;
}

vi.mock('../../_shared/cors.ts', () => ({ corsHeaders: {}, handleOptions: () => new Response() }));
// Rodada 3 (17/12): o split usa o cliente com prazo; aqui é o mesmo fake do `adminClient`.
vi.mock('../../_shared/supabase-prazo.ts', async () => ({ adminClientComPrazo: (await import('../../_shared/supabase.ts')).adminClient }));
vi.mock('../../_shared/supabase.ts', () => ({
  adminClient: () => ({
    from: (t: string) => builder(t),
    rpc: async (n: string) => {
      if (n === 'ml_estender_trava') { f.eventos.push('estender'); return { data: true, error: null }; }
      if (n === 'ml_soltar_itens') { f.eventos.push('soltar'); return { data: 1, error: null }; }
      return { data: n === 'kit_skus_participantes' ? [] : null, error: null };
    },
    storage: { from: () => ({ createSignedUrl: async () => ({ data: { signedUrl: 'u' }, error: null }) }) },
  }),
}));
vi.mock('../../_shared/queue.ts', () => ({
  verificarAssinatura: async () => true,
  enfileirarVinculacaoCatalogo: vi.fn(async () => {}),
  enfileirarSincronizacaoFiscal: vi.fn(async () => {}),
  enfileirarConfirmacao: vi.fn(async () => {}),
  enfileirarJobPublicacaoML: vi.fn(async () => 'm'),
  enfileirarPublicacoes: vi.fn(async () => ['m']),
}));
vi.mock('../../_shared/ml/formato-publicacao.ts', () => ({
  formatoRepoSupabase: () => ({}),
  lerFormatoPublicacao: async () => 'desconhecido',
  confirmarFormatoPublicacao: async () => {},
}));
vi.mock('../../_shared/ml/trava-item.ts', async (original) => {
  const real = await original<typeof import('../../_shared/ml/trava-item')>();
  return { ...real, reservarEscrita: f.reservar, acordarEscritaAdiada: f.acordar };
});
vi.mock('../../_shared/ml/token.ts', () => ({ getValidAccessTokenConexao: f.token }));
vi.mock('../../_shared/canais/conexao.ts', () => ({ resolverConexao: async () => ({ id: 'conn-1' }) }));
vi.mock('../../_shared/ai/modelos.ts', () => ({ resolverModeloTexto: async () => 'modelo' }));
vi.mock('../../_shared/publicacao/guard-reajuste.ts', () => ({ exigirSemReajusteAtivo: async () => {} }));
vi.mock('../../_shared/fiscal/gate.ts', () => ({ exigirFiscalCompletoSePreciso: async () => false }));
vi.mock('../../_shared/lote/finalizar.ts', () => ({ talvezFinalizarLote: async () => {} }));
vi.mock('../../_shared/anuncios/espelhar.ts', () => ({
  espelharAnuncioExterno: async () => { f.ordem.push('espelhar'); if (f.espelharTrava) await new Promise(() => {}); },
}));
vi.mock('../../_shared/confirmacao/registrar.ts', () => ({
  agendarConfirmacao: async () => {}, registrarConfirmacao: async () => {},
  itemConfirmarCriado: () => null, itemConfirmarLegacy: () => null,
}));
vi.mock('../../_shared/canais/registry.ts', () => ({
  getConnector: () => ({
    garantirDescricao: async () => {},
    subirFoto: async () => { f.eventos.push('subirFoto'); return 'FOTO'; },
    lerStatus: async () => { f.eventos.push('lerStatus'); return {}; },
    criarAnuncio: async (_c: unknown, a: { antesDoPost?: () => boolean }) => {
      f.eventos.push('criar');
      f.aoCriar?.();
      if (a.antesDoPost && !a.antesDoPost()) {
        return { ok: false, erro: { codigo: 'INDISPONIVEL', mensagemOperador: 'prazo', retentavel: true, status: 503 } };
      }
      if (f.criarErro) return { ok: false, erro: f.criarErro };
      if (f.criarFormatoUp) {
        return { ok: false, erro: { codigo: 'FORMATO_INCOMPATIVEL', mensagemOperador: 'item plano', retentavel: false } };
      }
      f.eventos.push('POST');
      return { ok: true, valor: { itemExternoId: 'MLBN', variacoesExternas: {} } };
    },
    atualizarAnuncio: async (c: { getToken: () => Promise<string> }, a: { itemExternoId: string; antesDoPut?: () => Promise<boolean> }) => {
      await c.getToken();
      f.eventos.push(`GET:${a.itemExternoId}`);
      if (f.recusa400Em === a.itemExternoId) return { ok: false, erro: { codigo: 'DESCONHECIDO', mensagemOperador: 'inválido', retentavel: false, status: 400 } };
      if (f.falhaGetEm === a.itemExternoId) return { ok: false, erro: { codigo: 'DESCONHECIDO', mensagemOperador: 'GET 503', retentavel: true, status: 503 } };
      if (a.antesDoPut && !(await a.antesDoPut())) return { ok: false, erro: { codigo: 'DESCONHECIDO', mensagemOperador: 'x', retentavel: false, status: 409 } };
      f.eventos.push(`PUT:${a.itemExternoId}`);
      f.aoPut?.();
      if (f.putAmbiguo) return { ok: false, erro: { codigo: 'DESCONHECIDO', mensagemOperador: 'boom', retentavel: true, status: 503, putSaiu: true } };
      return { ok: true, valor: { variacoesExternas: {} } };
    },
  }),
}));

import { enfileirarPublicacoes } from '../../_shared/queue.ts';

let handler: (req: Request) => Promise<Response>;
beforeAll(async () => {
  vi.stubGlobal('Deno', { serve: f.serve, env: { get: () => 'http://localhost' } });
  await import('../index.ts');
  handler = f.serve.mock.calls[0][0] as (req: Request) => Promise<Response>;
});

const cor = (codigo: string, nome: string, preco: number, over: Linha = {}): Linha => ({
  id: codigo, codigo, cor: nome, estoque: 5, preco_publicacao: preco, preco_publicado_ml: preco, gtin: null,
  ml_picture_id: 'P', ml_variation_id: '1', ...over,
});

beforeEach(() => {
  f.familia = { id: 'fam-1', org_id: 'org-1', user_id: 'user-1', codigo_pai: '000', status: 'publicando', ml_item_id: 'MLB0',
    titulo_ml: 'T', nome_pai: 'N', descricao_ml: null, categoria_ml_id: 'MLB1', atributos_ml: [], tipo_aviamento: 'outro',
    atributos_faltantes: [] };
  f.linhas = [
    { particao: 0, item_externo_id: 'MLB0', variacoes_externas: { A: {} }, titulo: 'T' },
    { particao: 1, item_externo_id: 'MLB1', variacoes_externas: { B: {} }, titulo: 'T2' },
  ];
  f.variacoes = [cor('A', 'Azul', 10), cor('B', 'Rosa', 20)];
  f.eventos = []; f.updatesFamilia = [];
  f.reservar.mockReset();
  f.reservar.mockImplementation(async () => f.reserva);
  f.reserva = { tipo: 'livre', dono: 'dono-split', posseAdiada: null };
  f.acordar.mockClear();
  f.criarFormatoUp = false;
  f.putAmbiguo = false;
  f.falhaGetEm = null;
  f.variacoesErr = false; f.familiaErr = false; f.familiaUpdateErr = false;
  f.relogio = 0; f.aoPut = null; f.froms = []; f.token.mockClear(); f.recusa400Em = null;
  f.ordem = []; f.espelharTrava = false; f.criarErro = null; f.aoCriar = null;
  vi.spyOn(Date, 'now').mockImplementation(() => f.relogio);
  vi.mocked(enfileirarPublicacoes).mockClear();
});

const rodar = async (job: Linha = {}) => handler(new Request('http://localhost', {
  method: 'POST', body: JSON.stringify({ familia_id: 'fam-1', lote_id: 'lote-1', ...job }),
}));

describe('publicar-split-ml — trava de escrita (ADR-0201)', () => {
  it('cor nova numa partição com item travado → nenhum upload, GET nem PUT; 200; família continua publicando', async () => {
    f.variacoes = [cor('A', 'Azul', 10), cor('B', 'Rosa', 20), cor('C', 'Verde', 20, { ml_variation_id: null, ml_picture_id: null, imagem_path: 'x.jpg' })];
    f.reserva = { tipo: 'adiada', adiadaId: 'ad1' };
    const r = await rodar();
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ adiado: true });
    expect(f.reservar).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      orgId: 'org-1', familiaId: 'fam-1', loteId: 'lote-1', endpoint: 'publicar-split-ml', itens: ['MLB0', 'MLB1'],
    }));
    expect(f.eventos).toEqual([]);
    expect(f.updatesFamilia.filter((u) => 'status' in u)).toEqual([]);
  });

  it('2 partições sequenciais → cada PUT estende a trava antes de sair; solta só no fim', async () => {
    const r = await rodar();
    expect(r.status).toBe(200);
    expect(f.eventos).toEqual(['GET:MLB0', 'estender', 'PUT:MLB0', 'GET:MLB1', 'estender', 'PUT:MLB1', 'soltar']);
  });

  // Revisão Fable (17/12): PUT liberado e sem resposta definitiva pode ter sido aplicado; retry o repetiria (estoque absoluto).
  it('PUT da partição com resposta ambígua (putSaiu) → erro "confira" (200), nunca 5xx/retry, trava mantida', async () => {
    f.putAmbiguo = true;
    const r = await rodar();
    expect(r.status).toBe(200);
    expect(f.eventos.filter((e) => e.startsWith('PUT'))).toEqual(['PUT:MLB0']);
    expect(f.eventos).not.toContain('soltar');
    const erro = f.updatesFamilia.find((u) => u.status === 'erro');
    expect(String(erro?.erro_mensagem)).toMatch(/Confira o anúncio antes de clicar em Reenviar/);
  });

  it('partição 1 com PUT ok e partição 2 com GET 5xx → erro "confira" (200), 1 PUT, nunca retry', async () => {
    f.falhaGetEm = 'MLB1';
    const r = await rodar();
    expect(r.status).toBe(200);
    expect(f.eventos.filter((e) => e.startsWith('PUT'))).toEqual(['PUT:MLB0']);
    const erro = f.updatesFamilia.find((u) => u.status === 'erro');
    expect(String(erro?.erro_mensagem)).toMatch(/Confira o anúncio antes de clicar em Reenviar/);
  });

  it('GET 5xx na 1ª partição (nada escrito) → 500, a fila retenta', async () => {
    f.falhaGetEm = 'MLB0';
    const r = await rodar();
    expect(r.status).toBe(500);
    expect(f.eventos.filter((e) => e.startsWith('PUT'))).toEqual([]);
  });

  it('somenteEstoque sem cor nova → dispensado (não reserva)', async () => {
    await rodar({ somenteEstoque: true });
    expect(f.reservar).not.toHaveBeenCalled();
    expect(f.eventos.filter((e) => e.startsWith('PUT'))).toHaveLength(2);
  });

  it('falha ao gravar o adiamento → 5xx (a mensagem original repete)', async () => {
    f.reservar.mockImplementation(async () => { throw new Error('gravar escrita adiada: boom'); });
    expect((await rodar()).status).toBe(500);
    expect(f.eventos).toEqual([]);
  });

  it('mensagem de acordar → só a retomada da linha (nunca o conector)', async () => {
    const r = await rodar({ acordar: true, adiada_id: 'ad1' });
    expect(r.status).toBe(200);
    expect(f.acordar).toHaveBeenCalledWith(expect.anything(), 'ad1', expect.objectContaining({ base: 'http://localhost' }));
    expect(f.reservar).not.toHaveBeenCalled();
    expect(f.eventos).toEqual([]);
  });

  // ADR-0160 × ADR-0201 (merge 11/11): o catch solta a trava antes de qualquer saída, inclusive o reroteamento UP.
  it('FORMATO_INCOMPATIVEL com trava adquirida e antes de qualquer PUT → solta a trava; não reroteia (parte no ar)', async () => {
    f.familia = { ...f.familia, ml_item_id: null };
    // Partição 0 ancorada mas ainda sem item (CREATE) vem antes da 1, já no ar: o POST falha antes de qualquer PUT.
    f.linhas = [
      { particao: 0, item_externo_id: null, variacoes_externas: { A: {}, A2: {} }, titulo: 'T' },
      { particao: 1, item_externo_id: 'MLB1', variacoes_externas: { B: {} }, titulo: 'T2' },
    ];
    f.variacoes = [cor('A', 'Azul', 10, { ml_variation_id: null }), cor('A2', 'Bege', 10, { ml_variation_id: null }), cor('B', 'Rosa', 20)];
    f.criarFormatoUp = true;
    const r = await rodar();
    expect(r.status).toBe(200);
    expect(f.reservar).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ itens: ['MLB1'] }));
    expect(f.eventos).toEqual(['criar', 'soltar']);
    expect(enfileirarPublicacoes).not.toHaveBeenCalled();
    expect(f.updatesFamilia.find((u) => u.status === 'erro')?.erro_mensagem).toMatch(/anúncio antigo/);
  });

  it('FORMATO_INCOMPATIVEL sem nada no ar → reroteia ao publish sem reservar trava (nada a travar)', async () => {
    f.familia = { ...f.familia, ml_item_id: null };
    f.linhas = [];
    f.variacoes = [cor('A', 'Azul', 10, { ml_variation_id: null }), cor('A2', 'Bege', 10, { ml_variation_id: null })];
    f.criarFormatoUp = true;
    const r = await rodar();
    expect(await r.json()).toEqual({ ok: true, reroteado: 'publish' });
    expect(f.reservar).not.toHaveBeenCalled();
    expect(f.eventos).toEqual(['criar']);
    expect(enfileirarPublicacoes).toHaveBeenCalledWith([expect.objectContaining({ alvo: 'publish' })], 'user-1');
  });
});

// Rodada 3 (17/12): orçamento da edge, leituras que falham e desfecho que não grava. Nunca retry depois de escrever.
describe('publicar-split-ml — prazo e banco fora (rodada 3)', () => {
  const statusGravados = () => f.updatesFamilia.filter((u) => 'status' in u).map((u) => u.status);

  it('prazo estoura depois da 1ª partição escrita → erro "confira" (200), 1 PUT, nunca retry', async () => {
    f.aoPut = () => { f.relogio = 80_000; };
    const r = await rodar();
    expect(r.status).toBe(200);
    expect(f.eventos.filter((e) => e.startsWith('PUT'))).toEqual(['PUT:MLB0']);
    const erro = f.updatesFamilia.find((u) => u.status === 'erro');
    expect(String(erro?.erro_mensagem)).toMatch(/Confira o anúncio antes de clicar em Reenviar/);
  });

  // Rodada 5 (17/12): partição 0 escrita; criar a 1 consulta o schema (lento) e o prazo estoura antes do POST.
  it('prazo estoura durante o schema da partição seguinte → nenhum POST, erro "confira" (200), nunca retry', async () => {
    f.linhas = [
      { particao: 0, item_externo_id: 'MLB0', variacoes_externas: { A: {} }, titulo: 'T' },
      { particao: 1, item_externo_id: null, variacoes_externas: { B: {} }, titulo: 'T2' },
    ];
    f.variacoes = [cor('A', 'Azul', 10), cor('B', 'Rosa', 20, { ml_variation_id: null })];
    f.aoCriar = () => { f.relogio = 80_000; };
    const r = await rodar();
    expect(r.status).toBe(200);
    expect(f.eventos.filter((e) => e.startsWith('PUT'))).toEqual(['PUT:MLB0']);
    expect(f.eventos).toContain('criar');
    expect(f.eventos).not.toContain('POST');
    const erro = f.updatesFamilia.find((u) => u.status === 'erro');
    expect(String(erro?.erro_mensagem)).toMatch(/Confira o anúncio antes de clicar em Reenviar/);
  });

  it('prazo estourado antes do 1º PUT → 500 (retry), nenhum PUT, nenhum status gravado', async () => {
    f.relogio = 0;
    let lidas = 0;
    vi.spyOn(Date, 'now').mockImplementation(() => (lidas++ === 0 ? 0 : 80_000));   // 1ª leitura = início
    const r = await rodar({ somenteEstoque: true });
    expect(r.status).toBe(500);
    expect(f.eventos.filter((e) => e.startsWith('PUT'))).toEqual([]);
    expect(statusGravados()).toEqual([]);
  });

  it('leitura das variações falha → 500 (retry), 0 PUT, nunca "Sem cores"', async () => {
    f.variacoesErr = true;
    const r = await rodar();
    expect(r.status).toBe(500);
    expect(await r.text()).toMatch(/ler variações/);
    expect(f.eventos.filter((e) => e.startsWith('PUT'))).toEqual([]);
    expect(statusGravados()).toEqual([]);
  });

  it('leitura da família falha → 500 (retry), não 404', async () => {
    f.familiaErr = true;
    const r = await rodar();
    expect(r.status).toBe(500);
    expect(f.eventos).toEqual([]);
  });

  it('relógio passa de 130 s logo depois do 1º PUT → 200 já, 1 PUT, nenhuma consulta ao banco depois do corte', async () => {
    f.aoPut = () => { f.relogio = 131_000; };
    const erroLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await rodar();
    erroLog.mockRestore();
    expect(r.status).toBe(200);
    expect(f.eventos.filter((e) => e.startsWith('PUT'))).toEqual(['PUT:MLB0']);
    expect(f.froms.filter((c) => c.t >= 130_000)).toEqual([]);
    expect(f.eventos).not.toContain('soltar');
  });

  it('token lido uma vez por mensagem, com 2 partições', async () => {
    const r = await rodar();
    expect(r.status).toBe(200);
    expect(f.eventos.filter((e) => e.startsWith('PUT'))).toHaveLength(2);
    expect(f.token).toHaveBeenCalledTimes(1);
  });

  it('erro definitivo (400) depois de uma partição escrita → erro com "confira" (200), nunca retry', async () => {
    f.recusa400Em = 'MLB1';
    const r = await rodar();
    expect(r.status).toBe(200);
    expect(f.eventos.filter((e) => e.startsWith('PUT'))).toEqual(['PUT:MLB0']);
    const erro = f.updatesFamilia.find((u) => u.status === 'erro');
    expect(String(erro?.erro_mensagem)).toMatch(/Confira o anúncio antes de clicar em Reenviar/);
  });

  it('"publicado" não grava depois dos PUTs → 200 (a varredura destrava), 1 PUT por partição, nunca retry', async () => {
    f.familiaUpdateErr = true;
    const erroLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await rodar();
    erroLog.mockRestore();
    expect(r.status).toBe(200);
    expect(f.eventos.filter((e) => e.startsWith('PUT'))).toEqual(['PUT:MLB0', 'PUT:MLB1']);
    expect(f.eventos).not.toContain('soltar');
  });

  it('"erro" não grava depois de uma partição escrita → 200, nunca retry', async () => {
    f.familiaUpdateErr = true;
    f.falhaGetEm = 'MLB1';
    const erroLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await rodar();
    erroLog.mockRestore();
    expect(r.status).toBe(200);
    expect(f.eventos.filter((e) => e.startsWith('PUT'))).toEqual(['PUT:MLB0']);
  });
});

// Rodada 4 (17/12): tudo depois do 1º envio cabe no orçamento (~140 s) e termina em 'publicado' ou 'erro' "confira", 200.
describe('publicar-split-ml — cauda pós-envio, POST ambíguo e token (rodada 4)', () => {
  afterEach(() => { vi.useRealTimers(); });
  const statusGravados = () => f.updatesFamilia.filter((u) => 'status' in u).map((u) => u.status);
  const criarUmaParticao = () => {
    f.familia = { ...f.familia, ml_item_id: null };
    f.linhas = [];
    f.variacoes = [cor('A', 'Azul', 10, { ml_variation_id: null }), cor('A2', 'Bege', 10, { ml_variation_id: null })];
  };

  it('efeito secundário que não responde depois dos PUTs → 200 antes de 145 s, 1 PUT por partição, "publicado" gravado antes', async () => {
    vi.mocked(Date.now).mockRestore();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: 0 });
    let puts = 0;
    f.aoPut = () => { if (++puts === 2) vi.setSystemTime(100_000); };
    f.espelharTrava = true;
    const erroLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    let respondeuEm: number | null = null;
    const p = rodar().then((r) => { respondeuEm = Date.now(); return r; });
    await vi.advanceTimersByTimeAsync(60_000);
    const r = await p;
    erroLog.mockRestore();
    expect(r.status).toBe(200);
    expect(respondeuEm).not.toBeNull();
    expect(respondeuEm!).toBeLessThan(145_000);
    expect(f.eventos.filter((e) => e.startsWith('PUT'))).toEqual(['PUT:MLB0', 'PUT:MLB1']);
    expect(f.ordem.indexOf('status:publicado')).toBeGreaterThanOrEqual(0);
    expect(f.ordem.indexOf('status:publicado')).toBeLessThan(f.ordem.indexOf('espelhar'));
  });

  it('POST de criação sem resposta (timeout, sem status) → erro "confira" (200), 1 POST, nunca retry', async () => {
    criarUmaParticao();
    f.criarErro = { codigo: 'DESCONHECIDO', mensagemOperador: 'The operation was aborted', retentavel: false, raw: { postAmbiguo: true } };
    const r = await rodar();
    expect(r.status).toBe(200);
    expect(f.eventos.filter((e) => e === 'criar')).toHaveLength(1);
    const erro = f.updatesFamilia.find((u) => u.status === 'erro');
    expect(String(erro?.erro_mensagem)).toMatch(/Confira o anúncio antes de clicar em Reenviar/);
  });

  it('POST de criação com 5xx → erro "confira" (200), nunca retry (anúncio duplicado)', async () => {
    criarUmaParticao();
    f.criarErro = { codigo: 'DESCONHECIDO', mensagemOperador: 'ML 503', retentavel: false, status: 503, raw: { postAmbiguo: true } };
    const r = await rodar();
    expect(r.status).toBe(200);
    expect(String(f.updatesFamilia.find((u) => u.status === 'erro')?.erro_mensagem)).toMatch(/Confira o anúncio/);
  });

  it('erro de criação sem POST enviado (sem raw.postAmbiguo, ex.: 503 do prazo) → 500 (retry), nunca "confira"', async () => {
    criarUmaParticao();
    f.criarErro = { codigo: 'DESCONHECIDO', mensagemOperador: 'prazo', retentavel: true, status: 503 };
    const r = await rodar();
    expect(r.status).toBe(500);
    expect(statusGravados()).toEqual([]);
  });

  it('POST de criação com 429 respondido (recusa, nada criado) → 500 (retry), nenhum status gravado', async () => {
    criarUmaParticao();
    f.criarErro = { codigo: 'RATE_LIMIT', mensagemOperador: 'ML 429', retentavel: true, status: 429 };
    const r = await rodar();
    expect(r.status).toBe(500);
    expect(statusGravados()).toEqual([]);
  });

  it('token morto (invalid_grant 400) → erro já na 1ª tentativa (200), nenhuma chamada ao ML', async () => {
    f.token.mockRejectedValueOnce(Object.assign(new Error('ML /oauth/token 400: invalid_grant'), { status: 400 }));
    const r = await rodar();
    expect(r.status).toBe(200);
    expect(f.eventos.filter((e) => e.startsWith('GET') || e.startsWith('PUT'))).toEqual([]);
    expect(String(f.updatesFamilia.find((u) => u.status === 'erro')?.erro_mensagem)).toMatch(/invalid_grant/);
  });

  it('token ilegível (banco fora, sem status) → 500 (retry), nada enviado nem gravado', async () => {
    f.token.mockRejectedValueOnce(new Error('get_connection_tokens: timeout'));
    const r = await rodar();
    expect(r.status).toBe(500);
    expect(f.eventos.filter((e) => e.startsWith('GET') || e.startsWith('PUT'))).toEqual([]);
    expect(statusGravados()).toEqual([]);
  });
});
