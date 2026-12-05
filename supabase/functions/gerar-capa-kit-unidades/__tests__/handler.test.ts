import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Padrão copiado de `gerar-foto-kit/__tests__/handler.test.ts` (mocks `vi.hoisted`, PNG vertical 896×1200).
const png = (l: number, a: number) => {
  const be = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  return btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, ...be(l), ...be(a), 8, 6, 0, 0, 0));
};
const PNG_VERTICAL = png(896, 1200);

const f = vi.hoisted(() => ({
  serve: vi.fn(),
  admin: true,
  support: undefined as unknown,
  consultas: [] as Array<{ t: string; filtros: Record<string, unknown> }>,
  rpcs: [] as Array<Record<string, unknown>>,
  modulos: ['imagem_ia'] as string[],
  base: null as unknown,
  moderadas: [] as string[],
  moderacaoPedida: [] as string[][],
  imagemFalha: false,
  erroImagem: 'provedor caiu',
  codigoErro: undefined as unknown,
  objetos: new Set<string>(),
  insertErro: '' as string,
  reservaForcada: '' as string,
  semUsage: false,
  downloadFalha: false,
  downloadTimeout: false,
  atrasoModeracaoMs: 0,
  deslocamento: 0,
  auditorias: [] as string[],
  listaErro: false,
  imagemB64: '',
  custo: 0.041 as number | undefined,
  chamadasImagem: [] as Array<Record<string, unknown>>,
  chamadasVisao: 0,
  verificacoes: [] as unknown[],
  pedidosVerificacao: [] as Array<Record<string, unknown>>,
  linhas: [] as Array<Record<string, unknown>>,
  uploads: [] as string[],
  downloads: [] as string[],
  escritasProibidas: [] as string[],
  /** Linha gravada por um pedido concorrente: a RPC devolve 23505 depois de vê-la. */
  corrida: null as Record<string, unknown> | null,
}));

vi.mock('../../_shared/cors.ts', () => ({ corsHeaders: {}, handleOptions: () => new Response() }));
vi.mock('../../_shared/auth.ts', () => ({
  requireUserOrg: vi.fn(async () => ({ userId: 'u1', orgId: 'org-1', isAdmin: f.admin, support: f.support })),
}));
vi.mock('../../_shared/support-audit.ts', () => ({
  auditarOperacaoSuporte: vi.fn(async (_a: unknown, _c: unknown, _t: unknown, r: string) => { f.auditorias.push(r); }),
}));
vi.mock('../../_shared/canais/conexao.ts', () => ({ resolverConexaoEstrita: vi.fn(async () => ({ id: 'cx' })) }));
vi.mock('../../_shared/ml/token.ts', () => ({ getValidAccessTokenConexao: vi.fn(async () => 'tok') }));
vi.mock('../../criar-kit-variacao/fotos-moderadas.ts', () => ({
  fotosEmItemModerado: vi.fn(async (_a: unknown, _o: unknown, _t: unknown, paths: string[]) => {
    f.moderacaoPedida.push(paths);
    f.deslocamento += f.atrasoModeracaoMs;
    return f.moderadas;
  }),
}));
const N = 3;
const APROVADA = { quantidade_produtos: N, texto_novo: false, fundo_neutro: true, mesmo_produto: true, observacao: 'ok' };
const ERRADA = { ...APROVADA, quantidade_produtos: 4, observacao: 'quatro unidades' };
vi.mock('../../_shared/ai/client.ts', () => ({
  openrouterClient: () => ({
    chat: { completions: { create: async (a: Record<string, unknown>) => {
      if (a.modalities) {
        f.chamadasImagem.push(a);
        if (f.imagemFalha) {
          throw Object.assign(new Error(f.erroImagem), {
            status: 500, code: f.codigoErro, headers: { authorization: 'Bearer sk-or-v1-SEGREDO' },
          });
        }
        return {
          choices: [{ message: { images: [{ image_url: { url: `data:image/png;base64,${f.imagemB64}` } }] } }],
          ...(f.semUsage ? {} : { usage: { prompt_tokens: 3000, completion_tokens: 1290, ...(f.custo !== undefined ? { cost: f.custo } : {}) } }),
        };
      }
      f.chamadasVisao++;
      const nome = (a.response_format as { json_schema?: { name?: string } } | undefined)?.json_schema?.name;
      if (nome !== 'verificacao_unidades') throw new Error(`visão inesperada: ${nome}`);
      f.pedidosVerificacao.push(a);
      const v = f.verificacoes.length > 0 ? f.verificacoes.shift() : APROVADA;
      if (v === 'erro') throw Object.assign(new Error('visão caiu'), { status: 503 });
      return { choices: [{ message: { content: JSON.stringify(v) } }], usage: { prompt_tokens: 1200, completion_tokens: 300, cost: 0.005 } };
    } } },
  }),
}));

function tabela(t: string) {
  const filtros: Record<string, unknown> = {};
  let op: 'select' | 'insert' | 'update' | 'delete' = 'select';
  let payload: Record<string, unknown> = {};
  const casam = () => f.linhas.filter((l) => l.org_id === filtros.org_id && l.request_id === filtros.request_id
    && (filtros.tentativa === undefined || Number(l.tentativa ?? 1) === filtros.tentativa)
    && (filtros.familia_base_id === undefined || l.familia_base_id === filtros.familia_base_id)
    && (filtros.n === undefined || l.n === filtros.n)
    && (filtros['status[]'] === undefined || (filtros['status[]'] as unknown[]).includes(l.status)));
  const achar = () => casam()[0];
  const q: Record<string, unknown> = {
    select: () => q,
    order: () => q,
    eq: (c: string, v: unknown) => { filtros[c] = v; return q; },
    in: (c: string, v: unknown[]) => { filtros[`${c}[]`] = v; return q; },
    lt: (c: string, v: unknown) => { filtros[`${c}<`] = v; return q; },
    insert: (row: Record<string, unknown>) => {
      if (t !== 'kit_variacao_imagens') f.escritasProibidas.push(t);
      op = 'insert'; payload = row; return q;
    },
    update: (row: Record<string, unknown>) => {
      if (t !== 'kit_variacao_imagens') f.escritasProibidas.push(t);
      op = 'update'; payload = row; return q;
    },
    delete: () => { op = 'delete'; return q; },
    maybeSingle: async () => {
      if (t === 'organizations') return { data: { modulos_habilitados: f.modulos }, error: null };
      if (t === 'configuracoes') return { data: { ai_model_imagem: null }, error: null };
      if (t === 'familias') { f.consultas.push({ t, filtros: { ...filtros } }); return { data: f.base, error: null }; }
      if (t === 'kit_variacao_imagens') { const l = achar(); return { data: l ? { ...l } : null, error: null }; }
      return { data: null, error: null };
    },
    then: (res: (v: unknown) => void) => {
      if (t === 'profiles') { f.consultas.push({ t, filtros: { ...filtros } }); return res({ data: [{ id: 'u1' }], error: null }); }
      if (t === 'kit_variacao_imagens') {
        if (op === 'select') {
          return res({ data: casam().map((l) => ({ ...l })).sort((a, b) => Number(a.tentativa ?? 1) - Number(b.tentativa ?? 1)), error: null });
        }
        if (op === 'insert') {
          f.escritasProibidas.push('insert direto (a reserva é pela RPC)');
        } else if (op === 'update') {
          const l = achar();
          const casa = l && (filtros.status === undefined || l.status === filtros.status);
          if (casa) Object.assign(l, payload);
          return res({ data: casa ? [{ ...l }] : [], error: null });
        } else if (op === 'delete') {
          const l = achar();
          const casa = l && (filtros.status === undefined || l.status === filtros.status)
            && (filtros['criado_em<'] === undefined || String(l.criado_em) < String(filtros['criado_em<']));
          if (casa) f.linhas = f.linhas.filter((x) => x !== l);
        }
      }
      return res({ data: null, error: null });
    },
  };
  return q;
}

// RPC `kit_capa_unidades_reservar_v2` (ADR-0215): conta (org, base, n) nas últimas 24 h e insere, com `p_correcao`, a
// reserva na mesma transação; unique (org, request, tentativa) + uma viva por pedido → 23505.
async function rpc(nome: string, a: Record<string, unknown>) {
  if (nome !== 'kit_capa_unidades_reservar_v2') throw new Error(`rpc inesperada: ${nome}`);
  f.rpcs.push(a);
  if (f.insertErro) return { data: null, error: { code: f.insertErro, message: 'x' } };
  if (f.reservaForcada) return { data: f.reservaForcada, error: null };
  if (f.corrida) { f.linhas.push(f.corrida); f.corrida = null; return { data: null, error: { code: '23505', message: 'duplicate' } }; }
  const desde = new Date(Date.now() - 24 * 60 * 60_000).toISOString();
  const usadas = f.linhas.filter((l) => l.org_id === a.p_org_id && l.familia_base_id === a.p_familia_base_id
    && l.n === a.p_n && String(l.criado_em) >= desde).length;
  if (usadas >= 6) return { data: 'teto', error: null };
  const mesmo = f.linhas.filter((l) => l.org_id === a.p_org_id && l.request_id === a.p_request_id);
  if (mesmo.some((l) => Number(l.tentativa) === a.p_tentativa || l.status !== 'recusada')) {
    return { data: null, error: { code: '23505', message: 'duplicate' } };
  }
  f.linhas.push({
    org_id: a.p_org_id, request_id: a.p_request_id, tentativa: a.p_tentativa, status: 'pendente', familia_base_id: a.p_familia_base_id,
    cores: null, rotulo: null, n: a.p_n, modelo: a.p_modelo, criado_por: a.p_criado_por, correcao_operador: a.p_correcao ?? null, criado_em: new Date(Date.now()).toISOString(),
  });
  return { data: 'ok', error: null };
}

vi.mock('../../_shared/supabase.ts', () => ({
  adminClient: () => ({
    from: tabela,
    rpc,
    storage: {
      from: () => ({
        download: async (p: string) => {
          f.downloads.push(p);
          if (f.downloadFalha) return { data: null, error: { message: 'Object not found' } };
          if (f.downloadTimeout) throw Object.assign(new Error('prazo esgotado'), { name: 'TimeoutError' });
          return { data: new Blob([`foto ${p}`], { type: 'image/jpeg' }), error: null };
        },
        upload: async (p: string) => { f.uploads.push(p); f.objetos.add(p); return { data: { path: p }, error: null }; },
        list: async (pasta: string, o: { search: string }) => (f.listaErro ? { data: null, error: { message: 'x' } } : {
          data: [...f.objetos].filter((x) => x.startsWith(`${pasta}/${o.search}`)).map((x) => ({ name: x.slice(pasta.length + 1) })),
          error: null,
        }),
        createSignedUrl: async (p: string) => ({ data: { signedUrl: `https://x/${p}?t=1` }, error: null }),
      }),
    },
  }),
}));

let handler: (req: Request) => Promise<Response>;
const agoraReal = Date.now.bind(Date);
beforeAll(async () => {
  vi.spyOn(Date, 'now').mockImplementation(() => agoraReal() + f.deslocamento);
  vi.stubGlobal('Deno', { serve: f.serve, env: { get: () => undefined } });
  await import('../index.ts');
  handler = f.serve.mock.calls[0][0] as (req: Request) => Promise<Response>;
});
const REQ = '11111111-1111-4111-8111-111111111111';
const FAM = '22222222-2222-4222-8222-222222222222';
const OUTRA = '33333333-3333-4333-8333-333333333333';
const CAPA = 'org-1/lote/capa.jpg';
const PATH = `org-1/kit-variacao-ia/${REQ}.png`;
beforeEach(() => {
  f.admin = true; f.modulos = ['imagem_ia']; f.moderadas = []; f.moderacaoPedida = [];
  f.imagemFalha = false; f.erroImagem = 'provedor caiu'; f.codigoErro = undefined; f.objetos = new Set();
  f.insertErro = ''; f.reservaForcada = ''; f.corrida = null; f.semUsage = false; f.downloadFalha = false; f.downloadTimeout = false; f.atrasoModeracaoMs = 0; f.deslocamento = 0; f.auditorias = []; f.listaErro = false; f.support = undefined; f.consultas = []; f.rpcs = []; f.imagemB64 = PNG_VERTICAL; f.custo = 0.041; f.chamadasImagem = []; f.chamadasVisao = 0;
  f.verificacoes = []; f.pedidosVerificacao = []; f.linhas = []; f.uploads = []; f.downloads = []; f.escritasProibidas = [];
  f.base = { capa_storage_path: CAPA, variacoes: [{ imagem_path: 'org-1/lote/var.jpg' }] };
});
const post = (b: unknown) => handler(new Request('http://localhost', { method: 'POST', body: JSON.stringify(b) }));
const ok = { request_id: REQ, familia_base_id: FAM, n: N };
const agoraMenos = (ms: number) => new Date(Date.now() - ms).toISOString();
const linhaUnidades = (x: Record<string, unknown>) => ({
  org_id: 'org-1', request_id: crypto.randomUUID(), tentativa: 1, status: 'recusada', familia_base_id: FAM, cores: null,
  rotulo: null, n: N, custo_usd: 0.05, verificacao: { aprovado: false, itens: [], motivos: ['x'] }, criado_em: agoraMenos(60_000), ...x,
});
const semIA = () => { expect(f.chamadasImagem).toHaveLength(0); expect(f.chamadasVisao).toBe(0); };

describe('gerar-capa-kit-unidades', () => {
  it('org sem imagem_ia → 403 modulo_desligado, sem IA (kit_variacao não é exigido)', async () => {
    f.modulos = ['kit_variacao'];
    const r = await post(ok);
    expect(r.status).toBe(403);
    expect((await r.json()).motivo).toBe('modulo_desligado');
    semIA();
  });

  it('não admin → 403, sem IA', async () => {
    f.admin = false;
    expect((await post(ok)).status).toBe(403);
    semIA();
  });

  it('n fora de 2..6 ou não inteiro, request_id ou familia_base_id inválidos → 400, sem reservar', async () => {
    for (const b of [{ ...ok, n: 1 }, { ...ok, n: 7 }, { ...ok, n: '3' }, { ...ok, n: 2.5 }, { ...ok, request_id: 'x' }, { ...ok, familia_base_id: 'fam-1' }]) {
      expect((await post(b)).status).toBe(400);
    }
    expect(f.linhas).toHaveLength(0);
    semIA();
  });

  it('base de outra org (não achada) → 404, sem reservar', async () => {
    f.base = null;
    expect((await post(ok)).status).toBe(404);
    expect(f.linhas).toHaveLength(0);
  });

  it('aprovada: capa como âncora, grava gerada com cores/rotulo nulos e n, path da org, custo = geração + visão', async () => {
    const r = await post(ok);
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(f.downloads).toEqual([CAPA]);
    expect(f.moderacaoPedida).toEqual([[CAPA]]);
    const pedido = f.chamadasImagem[0];
    expect(pedido.model).toBe('google/gemini-nano-banana-2.1');
    expect((pedido.image_config as { aspect_ratio: string }).aspect_ratio).toBe('1:1');
    const conteudo = (pedido.messages as Array<{ content: Array<{ type: string; text?: string }> }>)[0].content;
    expect(conteudo.filter((c) => c.type === 'image_url')).toHaveLength(1);
    expect(conteudo.filter((c) => c.type === 'text')[1].text).toContain('"quantidade":3');
    // Visão: original + gerada.
    const imgsVerif = (f.pedidosVerificacao[0].messages as Array<{ content: unknown }>)[1].content as Array<{ type: string }>;
    expect(imgsVerif.filter((c) => c.type === 'image_url')).toHaveLength(2);
    expect(j).toMatchObject({ aprovado: true, proxima: false, tentativa: 1, path: PATH });
    expect(j.path.startsWith('org-1/kit-variacao-ia/')).toBe(true);
    expect(j.url).toContain('https://x/');
    expect(j.verificacao).toEqual({ aprovado: true, itens: [], motivos: [] });
    expect(j.originais).toEqual([{ cor: 'Base', urls: [`https://x/${CAPA}?t=1`] }]);
    expect(j.custo_centavos).toBe(5);
    expect(f.linhas).toHaveLength(1);
    expect(f.linhas[0]).toMatchObject({
      org_id: 'org-1', request_id: REQ, status: 'gerada', cores: null, rotulo: null, n: N, familia_base_id: FAM, storage_path: PATH,
    });
    expect(Number(f.linhas[0].custo_usd)).toBeCloseTo(0.046, 6);
    expect(f.objetos.has(PATH)).toBe(true);
    expect(f.escritasProibidas).toEqual([]);
    expect(f.rpcs).toEqual([{
      p_org_id: 'org-1', p_request_id: REQ, p_tentativa: 1, p_familia_base_id: FAM, p_n: N,
      p_modelo: 'google/gemini-nano-banana-2.1', p_criado_por: 'u1', p_correcao: null,
    }]);
  });

  it('base e perfis lidos sempre filtrados pela org do chamador', async () => {
    expect((await post(ok)).status).toBe(200);
    expect(f.consultas.find((c) => c.t === 'familias')?.filtros).toMatchObject({ id: FAM, org_id: 'org-1' });
    expect(f.consultas.find((c) => c.t === 'profiles')?.filtros).toMatchObject({ org_id: 'org-1' });
  });

  it('suporte com escopo full gera; suporte sem escopo full → 403, sem IA', async () => {
    f.admin = false;
    f.support = { scope: 'full' };
    expect((await post(ok)).status).toBe(200);
    f.support = { scope: 'read' };
    f.chamadasImagem = [];
    expect((await post({ ...ok, request_id: '44444444-4444-4444-8444-444444444444' })).status).toBe(403);
    expect(f.chamadasImagem).toHaveLength(0);
  });

  it('base sem capa usa a foto da única variação', async () => {
    f.base = { capa_storage_path: null, variacoes: [{ imagem_path: 'u1/lote/var.jpg' }] };
    expect((await post(ok)).status).toBe(200);
    expect(f.downloads).toEqual(['u1/lote/var.jpg']);
  });

  it('sem capa e sem foto da variação (ou várias variações) → 409 sem_foto_origem, sem reservar nem IA', async () => {
    for (const base of [
      { capa_storage_path: null, variacoes: [{ imagem_path: null }] },
      { capa_storage_path: null, variacoes: [{ imagem_path: 'org-1/a.jpg' }, { imagem_path: 'org-1/b.jpg' }] },
      { capa_storage_path: 'outra-org/lote/capa.jpg', variacoes: [] },
    ]) {
      f.base = base;
      const r = await post(ok);
      expect(r.status).toBe(409);
      expect((await r.json()).motivo).toBe('sem_foto_origem');
    }
    expect(f.linhas).toHaveLength(0);
    semIA();
  });

  it('item da base moderado → 409 sem_foto_origem, sem reservar nem IA', async () => {
    f.moderadas = [CAPA];
    const r = await post(ok);
    expect(r.status).toBe(409);
    expect((await r.json()).motivo).toBe('sem_foto_origem');
    expect(f.linhas).toHaveLength(0);
    semIA();
  });

  it('teto: 6 tentativas da mesma (org, base, n) nas últimas 24 h → 429 teto_diario, sem reservar nem gastar', async () => {
    for (let i = 0; i < 6; i++) f.linhas.push(linhaUnidades({ status: i === 0 ? 'gerada' : 'recusada' }));
    const r = await post(ok);
    expect(r.status).toBe(429);
    expect((await r.json()).motivo).toBe('teto_diario');
    expect(f.linhas).toHaveLength(6);
    semIA();
  });

  it('teto: linhas de outro n, outra base, outra org ou com mais de 24 h não contam', async () => {
    for (let i = 0; i < 5; i++) f.linhas.push(linhaUnidades({}));
    f.linhas.push(linhaUnidades({ n: 4 }), linhaUnidades({ familia_base_id: OUTRA }), linhaUnidades({ org_id: 'org-2' }),
      linhaUnidades({ criado_em: agoraMenos(25 * 60 * 60_000) }));
    expect((await post(ok)).status).toBe(200);
    expect(f.chamadasImagem).toHaveLength(1);
  });

  it('erro da RPC de reserva (fora do 23505) → 500, sem reservar nem IA (fail-closed)', async () => {
    f.insertErro = '40001';
    expect((await post(ok)).status).toBe(500);
    expect(f.linhas).toHaveLength(0);
    semIA();
  });

  it('repetição de pedido já gerado não esbarra no teto e não chama a IA', async () => {
    const a = await (await post(ok)).json();
    for (let i = 0; i < 6; i++) f.linhas.push(linhaUnidades({}));
    const r = await post(ok);
    expect(r.status).toBe(200);
    const b = await r.json();
    expect(b).toMatchObject({ existente: true, aprovado: true, path: a.path });
    expect(b.verificacao).toEqual(a.verificacao);
    expect(b.originais).toEqual(a.originais);
    expect(f.chamadasImagem).toHaveLength(1);
    expect(f.chamadasVisao).toBe(1);
  });

  it('contagem errada → reprovada (recusada, custo registrado), proxima true, motivo; a próxima leva os motivos', async () => {
    f.verificacoes = [ERRADA];
    const j1 = await (await post(ok)).json();
    expect(j1).toMatchObject({ aprovado: false, proxima: true, tentativa: 1 });
    expect(j1.path).toBeUndefined();
    expect(j1.motivos.join(' ')).toMatch(/contei 4 produtos, esperava 3/);
    expect(j1.verificacao).toEqual({ aprovado: false, itens: [], motivos: j1.motivos });
    expect(j1.previa_url).toContain(`${REQ}-t1.png`);
    expect(f.linhas[0]).toMatchObject({ tentativa: 1, status: 'recusada', n: N, cores: null });
    expect(Number(f.linhas[0].custo_usd)).toBeCloseTo(0.046, 6);
    const j2 = await (await post(ok)).json();
    expect(j2).toMatchObject({ aprovado: true, tentativa: 2, path: PATH });
    expect(JSON.stringify(f.chamadasImagem[1].messages)).toContain('contei 4 produtos');
    expect(f.linhas.map((l) => [l.tentativa, l.status])).toEqual([[1, 'recusada'], [2, 'gerada']]);
  });

  it('3 reprovações: proxima false, nunca gerada; repetir não chama a IA', async () => {
    f.verificacoes = [ERRADA, 'erro', { ...APROVADA, texto_novo: true }];
    const js = [];
    for (let i = 0; i < 3; i++) js.push(await (await post(ok)).json());
    expect(js.map((j) => [j.tentativa, j.aprovado, j.proxima])).toEqual([[1, false, true], [2, false, true], [3, false, false]]);
    expect(f.linhas.every((l) => l.status === 'recusada')).toBe(true);
    const j4 = await (await post(ok)).json();
    expect(j4).toMatchObject({ aprovado: false, proxima: false, tentativa: 3, existente: true });
    expect(f.chamadasImagem).toHaveLength(3);
  });

  it('pedido_diferente: mesmo request_id com outro n ou outra base → 409, sem IA', async () => {
    expect((await post(ok)).status).toBe(200);
    for (const b of [{ ...ok, n: 4 }, { ...ok, familia_base_id: OUTRA }]) {
      const r = await post(b);
      expect(r.status).toBe(409);
      expect((await r.json()).motivo).toBe('pedido_diferente');
    }
    expect(f.chamadasImagem).toHaveLength(1);
  });

  it('request_id de uma linha de cores (kit com variação) → 409 pedido_diferente, nunca devolve aquela foto', async () => {
    f.linhas.push({ org_id: 'org-1', request_id: REQ, tentativa: 1, status: 'gerada', familia_base_id: FAM, cores: ['Preto', 'Branco'], rotulo: 'Preto e Branco', n: null, storage_path: PATH, custo_usd: 0.05, criado_em: agoraMenos(1000) });
    const r = await post(ok);
    expect(r.status).toBe(409);
    expect((await r.json()).motivo).toBe('pedido_diferente');
  });

  it('imagem horizontal → reprovada sem visão e sem cobrança, nada no caminho da aprovada', async () => {
    f.imagemB64 = png(1200, 800);
    const r = await post(ok);
    expect(await r.json()).toMatchObject({ aprovado: false, proxima: true });
    expect(f.linhas[0]).toMatchObject({ status: 'recusada' });
    expect(f.pedidosVerificacao).toHaveLength(0);
    expect(f.uploads).not.toContain(PATH);
  });

  it('falha da IA: tentativa fica recusada sem custo (fora da cobrança), consome a tentativa e a próxima gera', async () => {
    f.imagemFalha = true;
    const r = await post(ok);
    expect(r.status).toBe(200);
    const j = await r.json();
    // Falha técnica: proxima false (a UI não gasta a seguinte sozinha); repetir o pedido é manual.
    expect(j).toMatchObject({ aprovado: false, proxima: false, tentativa: 1 });
    expect(j.path).toBeUndefined();
    expect(j.motivos).toEqual(['Falha técnica na geração da foto (sem cobrança).']);
    expect(j.falha_tecnica).toBe(true);
    expect(j.verificacao).toEqual({ aprovado: false, itens: [], motivos: j.motivos });
    expect(f.linhas).toHaveLength(1);
    expect(f.linhas[0]).toMatchObject({ tentativa: 1, status: 'recusada', custo_usd: null });
    f.imagemFalha = false;
    expect(await (await post(ok)).json()).toMatchObject({ aprovado: true, tentativa: 2 });
    // Falha técnica não vira "corrigir" no pedido seguinte.
    expect(JSON.stringify(f.chamadasImagem[1].messages)).not.toContain('corrigir');
    expect(f.linhas.map((l) => [l.tentativa, l.status])).toEqual([[1, 'recusada'], [2, 'gerada']]);
  });

  it('3 falhas da IA no mesmo pedido (repetidas à mão): proxima sempre false; depois da 3ª repetir não chama a IA', async () => {
    f.imagemFalha = true;
    const js = [];
    for (let i = 0; i < 3; i++) js.push(await (await post(ok)).json());
    expect(js.map((j) => [j.tentativa, j.proxima])).toEqual([[1, false], [2, false], [3, false]]);
    expect(await (await post(ok)).json()).toMatchObject({ tentativa: 3, proxima: false, existente: true });
    expect(f.chamadasImagem).toHaveLength(3);
  });

  it('falhas da IA contam no teto: 6 falhas (2 pedidos) → a 7ª tentativa recebe 429 sem IA', async () => {
    f.imagemFalha = true;
    const outro = '55555555-5555-4555-8555-555555555555';
    for (const rid of [REQ, outro]) for (let i = 0; i < 3; i++) await post({ ...ok, request_id: rid });
    expect(f.chamadasImagem).toHaveLength(6);
    const r = await post({ ...ok, request_id: '66666666-6666-4666-8666-666666666666' });
    expect(r.status).toBe(429);
    expect((await r.json()).motivo).toBe('teto_diario');
    expect(f.chamadasImagem).toHaveLength(6);
  });

  it('reserva pendente abandonada vira recusada (sem custo, auditada como falha) e a próxima tentativa gera', async () => {
    f.linhas.push(linhaUnidades({ request_id: REQ, status: 'pendente', custo_usd: null, verificacao: null, criado_em: agoraMenos(10 * 60_000) }));
    expect(await (await post(ok)).json()).toMatchObject({ aprovado: true, tentativa: 2 });
    expect(f.auditorias).toEqual(['failed', 'succeeded']);
    expect(f.linhas.map((l) => [l.tentativa, l.status, l.custo_usd ?? null])).toEqual([[1, 'recusada', null], [2, 'gerada', expect.any(Number)]]);
  });

  it('reserva pendente abandonada conta no teto: 5 tentativas + a abandonada → 429 sem IA', async () => {
    for (let i = 0; i < 5; i++) f.linhas.push(linhaUnidades({}));
    f.linhas.push(linhaUnidades({ request_id: REQ, status: 'pendente', custo_usd: null, verificacao: null, criado_em: agoraMenos(10 * 60_000) }));
    const r = await post(ok);
    expect(r.status).toBe(429);
    expect(f.linhas.find((l) => l.request_id === REQ)).toMatchObject({ status: 'recusada' });
    semIA();
  });

  it('foto de origem ilegível → 409 sem_foto_origem ANTES de reservar: nada gravado, teto intacto, sem IA', async () => {
    f.downloadFalha = true;
    const r = await post(ok);
    expect(r.status).toBe(409);
    expect((await r.json()).motivo).toBe('sem_foto_origem');
    expect(f.rpcs).toHaveLength(0);
    expect(f.linhas).toHaveLength(0);
    semIA();
  });

  it('moderação consome o orçamento → 503 prazo antes do download, sem reservar nem IA', async () => {
    f.atrasoModeracaoMs = 50_000;
    const r = await post(ok);
    expect(r.status).toBe(503);
    expect((await r.json()).motivo).toBe('prazo');
    expect(f.downloads).toHaveLength(0);
    expect(f.rpcs).toHaveLength(0);
    semIA();
  });

  it('download com TimeoutError → 503 prazo (não sem_foto_origem), sem reservar nem IA', async () => {
    f.downloadTimeout = true;
    const r = await post(ok);
    expect(r.status).toBe(503);
    expect((await r.json()).motivo).toBe('prazo');
    expect(f.rpcs).toHaveLength(0);
    expect(f.linhas).toHaveLength(0);
    semIA();
  });

  it('6 falhas de leitura da origem não travam a base: a 7ª (com a capa corrigida) gera', async () => {
    f.downloadFalha = true;
    for (let i = 0; i < 6; i++) expect((await post({ ...ok, request_id: crypto.randomUUID() })).status).toBe(409);
    f.downloadFalha = false;
    expect((await post(ok)).status).toBe(200);
    expect(f.linhas).toHaveLength(1);
  });

  it('sem usage do provedor: custo da geração estimado (> 0), nunca 23514/estado incerto', async () => {
    f.semUsage = true;
    const r = await post(ok);
    expect(r.status).toBe(200);
    expect(f.linhas[0]).toMatchObject({ status: 'gerada' });
    expect(Number(f.linhas[0].custo_usd)).toBeCloseTo(0.055, 6);
  });

  it('pendente_upload: erro ao listar o storage → 500 sem mudar estado nem IA', async () => {
    f.listaErro = true;
    f.linhas.push(linhaUnidades({
      request_id: REQ, status: 'pendente_upload', storage_path: PATH, custo_usd: 0.046,
      verificacao: { aprovado: true, itens: [], motivos: [] }, criado_em: agoraMenos(10 * 60_000), atualizado_em: agoraMenos(10 * 60_000),
    }));
    expect((await post(ok)).status).toBe(500);
    expect(f.linhas[0]).toMatchObject({ status: 'pendente_upload' });
    semIA();
  });

  it('reserva pendente recente → 409 em_andamento, sem IA', async () => {
    f.linhas.push(linhaUnidades({ request_id: REQ, status: 'pendente', verificacao: null, criado_em: agoraMenos(1000) }));
    const r = await post(ok);
    expect(r.status).toBe(409);
    expect((await r.json()).motivo).toBe('em_andamento');
    semIA();
  });

  it('pendente_upload com objeto no storage é recuperado como gerada, sem gerar de novo', async () => {
    f.objetos.add(PATH);
    f.linhas.push(linhaUnidades({
      request_id: REQ, status: 'pendente_upload', storage_path: PATH, custo_usd: 0.046,
      verificacao: { aprovado: true, itens: [], motivos: [], origem_path: CAPA },
      criado_em: agoraMenos(10 * 60_000), atualizado_em: agoraMenos(10 * 60_000),
    }));
    const r = await post(ok);
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j).toMatchObject({ path: PATH, aprovado: true, existente: true });
    expect(j.verificacao).toEqual({ aprovado: true, itens: [], motivos: [] });
    expect(j.originais).toEqual([{ cor: 'Base', urls: [`https://x/${CAPA}?t=1`] }]);
    expect(f.linhas[0]).toMatchObject({ status: 'gerada' });
    semIA();
  });

  it('23505 na reserva → 409 em_andamento, sem IA', async () => {
    f.insertErro = '23505';
    const r = await post(ok);
    expect(r.status).toBe(409);
    expect((await r.json()).motivo).toBe('em_andamento');
    semIA();
  });

  it('log de erro externo não leva payload, headers nem segredo', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    f.imagemFalha = true;
    f.erroImagem = 'falhou: Authorization: Bearer sk-or-v1-SEGREDO1; https://user:SEGREDO3@api.x/v1?key=SEGREDO4 data:image/png;base64,' + 'A'.repeat(500);
    f.codigoErro = 'SEGREDO7 Basic Zm9vOmJhcg==';
    await post(ok);
    const saida = JSON.stringify(spy.mock.calls);
    spy.mockRestore();
    expect(saida).not.toMatch(/SEGREDO|Zm9vOmJhcg|AAAAAAAAAA|falhou|quantidade|reference/);
    expect(saida).toMatch(/gerar-capa-kit-unidades/);
    expect(saida).toMatch(/status\\":500/);
  });

  // ADR-0215: correção do operador na nova geração a partir de uma capa existente.
  describe('correção do operador', () => {
    it('reserva devolve pedido_diferente (corrida com outro texto no mesmo request_id) → 409 pedido_diferente, sem IA', async () => {
      f.linhas.push(origem());
      f.reservaForcada = 'pedido_diferente';
      const r = await post(comCorrecao);
      expect(r.status).toBe(409);
      expect(await r.json()).toEqual({ error: 'request_id já usado em outro pedido.', motivo: 'pedido_diferente' });
      semIA();
    });

    const ORIG = '44444444-4444-4444-8444-444444444444';
    const origem = (x: Record<string, unknown> = {}) => linhaUnidades({ request_id: ORIG, status: 'gerada', storage_path: `org-1/kit-variacao-ia/${ORIG}.png`, ...x });
    const comCorrecao = { ...ok, correcao: 'Fundo mais claro', correcao_de: ORIG };
    const dadosDo = (i: number) => JSON.stringify(f.chamadasImagem[i].messages);
    const CORRIDA_LINHA = linhaUnidades({ request_id: REQ, status: 'pendente', criado_em: new Date().toISOString() });

    it('23505 na reserva (corrida): releitura com outro texto → 409 pedido_diferente; mesmo texto → 409 em_andamento', async () => {
      for (const [texto, motivo] of [['Outro texto', 'pedido_diferente'], [comCorrecao.correcao, 'em_andamento']] as const) {
        f.linhas = [origem()];
        f.corrida = { ...CORRIDA_LINHA, correcao_operador: texto };
        const r = await post(comCorrecao);
        expect(r.status).toBe(409);
        expect((await r.json()).motivo).toBe(motivo);
      }
      semIA();
    });


    it('correção acima de 300 caracteres ou não-texto → 400 correcao_invalida, sem reserva nem IA', async () => {
      f.linhas.push(origem());
      for (const correcao of ['x'.repeat(301), 42]) {
        const r = await post({ ...comCorrecao, correcao });
        expect(r.status).toBe(400);
        expect(await r.json()).toEqual({ error: 'A correção deve ter até 300 caracteres.', motivo: 'correcao_invalida' });
      }
      expect(f.rpcs).toHaveLength(0);
      semIA();
    });

    it('correção sem correcao_de UUID → 400 correcao_invalida', async () => {
      for (const correcao_de of [undefined, 'x', 42]) {
        const r = await post({ ...comCorrecao, correcao_de });
        expect(r.status).toBe(400);
        expect((await r.json()).motivo).toBe('correcao_invalida');
      }
      expect(f.rpcs).toHaveLength(0);
    });

    it('origem de outra org, outra base, outro n, não finalizada ou sem imagem (falha técnica) → 409 origem_invalida, sem foto, reserva nem IA', async () => {
      const casos = [
        origem({ org_id: 'org-2' }),
        origem({ familia_base_id: OUTRA }),
        origem({ n: N + 1 }),
        origem({ status: 'pendente' }),
        origem({ status: 'pendente_upload' }),
        origem({ status: 'recusada', verificacao: { aprovado: false, itens: [], motivos: ['x'], falha_tecnica: true } }),
      ];
      for (const c of casos) {
        f.linhas = [c];
        f.downloads = [];
        const r = await post(comCorrecao);
        expect(r.status).toBe(409);
        expect(await r.json()).toEqual({ error: 'A correção precisa partir de uma capa já gerada deste kit.', motivo: 'origem_invalida' });
        expect(f.linhas).toEqual([c]);
        expect(f.downloads).toHaveLength(0);
      }
      expect(f.rpcs).toHaveLength(0);
      semIA();
    });

    it('pedido novo com correção válida: reserva v2 com p_correcao, prompt com sugestao_operador, resposta com correcao', async () => {
      // Reprovada com prévia (o operador viu a imagem) é origem válida.
      f.linhas.push(origem({ status: 'recusada', verificacao: { aprovado: false, itens: [], motivos: ['x'], previa_path: `org-1/kit-variacao-ia/${ORIG}-t1.png` } }));
      const r = await post({ ...comCorrecao, correcao: '  Fundo mais claro  ' });
      expect(r.status).toBe(200);
      expect(await r.json()).toMatchObject({ aprovado: true, correcao: 'Fundo mais claro' });
      expect(f.rpcs[0]).toMatchObject({ p_correcao: 'Fundo mais claro' });
      expect(f.linhas.find((l) => l.request_id === REQ)).toMatchObject({ status: 'gerada', correcao_operador: 'Fundo mais claro' });
      expect(dadosDo(0)).toContain('sugestao_operador');
      expect(dadosDo(0)).toContain('Fundo mais claro');
      // Repetição com o mesmo texto devolve a capa gravada, com a correção.
      expect(await (await post(comCorrecao)).json()).toMatchObject({ existente: true, correcao: 'Fundo mais claro' });
      expect(f.chamadasImagem).toHaveLength(1);
    });

    it('sem correção: p_correcao null, prompt sem sugestao_operador, resposta correcao null', async () => {
      const j = await (await post(ok)).json();
      expect(j.correcao).toBeNull();
      expect(f.rpcs[0].p_correcao).toBeNull();
      expect(dadosDo(0)).not.toContain('sugestao_operador');
    });

    it('repetição do request_id com outro texto (ou sem texto) → 409 pedido_diferente, sem gerar', async () => {
      f.linhas.push(origem());
      expect((await post(comCorrecao)).status).toBe(200);
      for (const b of [{ ...comCorrecao, correcao: 'Outra coisa' }, ok]) {
        const r = await post(b);
        expect(r.status).toBe(409);
        expect((await r.json()).motivo).toBe('pedido_diferente');
      }
      expect(f.chamadasImagem).toHaveLength(1);
    });

    it('tentativa 2 (anterior reprovada, mesmo texto) leva sugestao_operador; reprovada responde com correcao', async () => {
      f.linhas.push(origem());
      f.verificacoes = [ERRADA];
      const j1 = await (await post(comCorrecao)).json();
      expect(j1).toMatchObject({ aprovado: false, proxima: true, correcao: 'Fundo mais claro' });
      expect(await (await post(comCorrecao)).json()).toMatchObject({ aprovado: true, tentativa: 2, correcao: 'Fundo mais claro' });
      expect(dadosDo(1)).toContain('sugestao_operador');
      expect(f.linhas.filter((l) => l.request_id === REQ).map((l) => l.correcao_operador)).toEqual(['Fundo mais claro', 'Fundo mais claro']);
    });
  });
});
