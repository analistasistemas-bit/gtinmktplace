import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AtributoSchema } from '../../_shared/categoria/schema';

// Emenda ADR-0044 (2026-12-02): a regeneração aplica o mesmo veto de cor do worker, sem escrever
// em `variacoes`.
const attr = (id: string): AtributoSchema => ({
  id, nome: id, required: false, conditionalRequired: false, valueType: 'string', valores: [], allowedUnits: [], tags: [],
});
const SLOTS = {
  produto: 'Shampoo', marca: 'Natuplant', modelo: 'Rosa Mosqueta', medida: '300ml', quantidade: '', material: '',
  variacao: 'Rosa', compatibilidade: '', aplicacao: '', sinonimo: '', publico: '', caracteristica: '', caracteristica2: '',
};

const f = vi.hoisted(() => ({
  serve: vi.fn(),
  familia: null as Record<string, unknown> | null,
  tabelasAdmin: [] as string[],
  updates: [] as Array<{ tabela: string; valor: unknown }>,
  schema: (async () => []) as () => Promise<unknown>,
  raiz: (async () => 'MLB1246') as () => Promise<string | null>,
  token: (async () => 'tok') as () => Promise<string>,
  descricao: 'Descrição.',
}));

vi.mock('../../_shared/auth.ts', () => ({ requireUserOrg: vi.fn(async () => ({ orgId: 'org-1', userId: 'u-1' })) }));
vi.mock('../../_shared/support-audit.ts', () => ({ auditarOperacaoSuporte: vi.fn(async () => {}) }));
vi.mock('../../_shared/ai/modelos.ts', () => ({ resolverModeloTexto: vi.fn(async () => 'modelo') }));
vi.mock('../../_shared/ai/copywriter.ts', () => ({
  gerarCopy: vi.fn(async () => ({
    titulo_slots: { ...SLOTS }, tipo_produto_busca: '', descricao: f.descricao,
    tokens_input: 1, tokens_output: 1, custo_centavos: 1,
  })),
}));
vi.mock('../../_shared/ai/titulo-pos.ts', async (orig) => {
  const real = await orig<typeof import('../../_shared/ai/titulo-pos')>();
  return { ...real, diagnosticarTitulo: vi.fn(real.diagnosticarTitulo) };
});
// ADR-0213: aqui se testa o veto da fase 1 via diagnosticarTitulo; o título de cosmético é neutralizado.
vi.mock('../../_shared/ai/titulo-beleza.ts', () => ({ tituloBeleza: vi.fn(() => null) }));
vi.mock('../../_shared/ai/copywriter-prompt.ts', async (orig) => {
  const real = await orig<typeof import('../../_shared/ai/copywriter-prompt')>();
  return { ...real, posProcessarDescricao: vi.fn(real.posProcessarDescricao) };
});
vi.mock('../../_shared/canais/conexao.ts', () => ({ resolverConexao: vi.fn(async () => ({ id: 'cx-1', orgId: 'org-1' })) }));
vi.mock('../../_shared/ml/token.ts', () => ({ getValidAccessTokenConexao: vi.fn(() => f.token()) }));
vi.mock('../../_shared/categoria/schema.ts', async (orig) => {
  const real = await orig<typeof import('../../_shared/categoria/schema')>();
  return { ...real, lerSchemaAtributos: vi.fn(() => f.schema()) };
});
vi.mock('../../_shared/categoria/raiz.ts', async (orig) => {
  const real = await orig<typeof import('../../_shared/categoria/raiz')>();
  return { ...real, lerRaizCategoria: vi.fn(() => f.raiz()) };
});
vi.mock('../../_shared/supabase.ts', () => {
  const cliente = (registrar: boolean) => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u-1' } } }) },
    from: (tabela: string) => {
      if (registrar) f.tabelasAdmin.push(tabela);
      const q: Record<string, unknown> = {
        select: () => q, eq: () => q,
        update: (valor: unknown) => { f.updates.push({ tabela, valor }); return q; },
        maybeSingle: async () => ({ data: f.familia, error: null }),
        then: (res: (v: unknown) => void) => res({ data: null, error: null }),
      };
      return q;
    },
  });
  return { userClient: () => cliente(false), adminClient: () => cliente(true) };
});

import { gerarCopy } from '../../_shared/ai/copywriter';
import { diagnosticarTitulo } from '../../_shared/ai/titulo-pos';
import { posProcessarDescricao } from '../../_shared/ai/copywriter-prompt';
import { resolverConexao } from '../../_shared/canais/conexao';
import { getValidAccessTokenConexao } from '../../_shared/ml/token';
import { lerSchemaAtributos } from '../../_shared/categoria/schema';

let handler: (req: Request) => Promise<Response>;
beforeAll(async () => {
  vi.stubGlobal('Deno', { serve: f.serve, env: { get: () => undefined } });
  await import('../index.ts');
  handler = f.serve.mock.calls[0][0] as (req: Request) => Promise<Response>;
});

const variacao = (cor: string | null, cor_origem: string | null, nome = 'Shampoo Natuplant Rosa Mosqueta 300ml') => ({
  codigo: `C-${cor}`, nome, cor, cor_origem, preco: 10, tamanho: null, excluida_da_publicacao: false,
});
const familia = (over: Record<string, unknown> = {}) => ({
  id: 'fam-1', org_id: 'org-1', nome_pai: 'Shampoo Natuplant Rosa Mosqueta 300ml', descricao_pai: '', unidade: 'UN',
  fornecedor: null, genero: null, categoria_ml_id: 'MLB1265', operacao: 'CREATE',
  kit_multiplicador: null, kit_variacao_pedido: null, variacoes: [variacao('Rosa', 'descricao')], ...over,
});
const post = () => handler(new Request('http://localhost', {
  method: 'POST', headers: { authorization: 'Bearer t' }, body: JSON.stringify({ familia_id: 'fam-1' }),
}));
const fonteTitulo = () => vi.mocked(diagnosticarTitulo).mock.calls.at(-1)![1];
const coresCopy = () => vi.mocked(gerarCopy).mock.calls.at(-1)![0].variacoes.map((v) => v.cor);
const coresDescricao = () => vi.mocked(posProcessarDescricao).mock.calls.at(-1)![3].map((v) => v.cor);

beforeEach(() => {
  vi.clearAllMocks();
  f.descricao = 'Descrição.';
  f.tabelasAdmin = [];
  f.updates = [];
  f.schema = async () => [attr('BRAND')];
  f.raiz = async () => 'MLB1246';
  f.token = async () => 'tok';
});

describe('regenerar-copy-familia — veto de cor em Beleza', () => {
  it('Beleza 1 variação Rosa/descricao → veta, copy sem a cor, nada em variacoes', async () => {
    f.familia = familia();
    const r = await post();
    expect(r.status).toBe(200);
    expect(fonteTitulo()).toMatchObject({ cores: ['Rosa'], coresVetadas: ['Rosa'] });
    expect(coresCopy()).toEqual([null]);
    expect(coresDescricao()).toEqual([null]);
    expect((await r.json()).titulo).toBe('Shampoo Natuplant Rosa Mosqueta 300ml');
    expect(f.tabelasAdmin).not.toContain('variacoes');
    expect(f.updates.map((u) => u.tabela)).toEqual(['familias']);
  });

  const COPY_COM_SECAO = [
    'Shampoo Natuplant com óleo de Rosa Mosqueta, na cor Rosa.', 'Mantém a cor Rosa Mosqueta dos cabelos.',
    'Ingredientes: extrato de flores (Rosa), glicerina.', '', '🎨 CORES DISPONÍVEIS', '- Rosa',
    'A tonalidade pode variar conforme a tela do dispositivo.', '', '📦 CONTEÚDO DA EMBALAGEM', '• 1 unidade',
  ].join('\n');

  it.each<[string, ReturnType<typeof variacao>]>([
    ['cor Rosa/descricao', variacao('Rosa', 'descricao')],
    ['cor já nula no banco (descarte persistido)', variacao(null, null)],
  ])('%s: a copy é pedida sem cor (o prompt proíbe a seção 🎨); a regeneração não limpa texto', async (_n, v) => {
    f.familia = familia({ variacoes: [v] });
    f.descricao = COPY_COM_SECAO;
    const r = await post();
    const { descricao } = await r.json();
    expect(coresCopy()).toEqual([null]);
    // IA desobediente: a seção fica (mesmo risco de qualquer produto sem cor no main).
    expect(descricao).toMatch(/CORES DISPON/);
    expect(descricao).toContain('óleo de Rosa Mosqueta, na cor Rosa.');
    expect(descricao).toContain('Mantém a cor Rosa Mosqueta dos cabelos.');
    expect(descricao).toContain('extrato de flores (Rosa), glicerina.');
  });

  it('2 variações (Rosa/descricao + Outra "Café") → veta Rosa, copy com as cores originais', async () => {
    f.familia = familia({ variacoes: [variacao('Rosa', 'descricao'), variacao('Outra', 'vision', 'Shampoo Café')] });
    await post();
    expect(fonteTitulo()).toMatchObject({ cores: ['Rosa'], coresVetadas: ['Rosa'] });
    expect(coresCopy()).toEqual(['Rosa', 'Outra']);
  });

  it('cor já null com nome → veta a cor extraída; duas chamadas iguais', async () => {
    f.familia = familia({ variacoes: [variacao(null, null)] });
    await post();
    const primeira = fonteTitulo();
    await post();
    expect(primeira).toMatchObject({ cores: [], coresVetadas: ['Rosa'] });
    expect(fonteTitulo()).toEqual(primeira);
  });

  it('categoria com COLOR → sem veto', async () => {
    f.familia = familia();
    f.schema = async () => [attr('BRAND'), attr('COLOR')];
    await post();
    expect(fonteTitulo().coresVetadas ?? []).toEqual([]);
    expect(coresCopy()).toEqual(['Rosa']);
  });

  it('lápis em MLB1368 → sem veto', async () => {
    f.familia = familia({ categoria_ml_id: 'MLB1368', nome_pai: 'Lápis de Cor Preto', variacoes: [variacao('Preto', 'descricao', 'Lápis de Cor Preto')] });
    f.raiz = async () => 'MLB1368';
    await post();
    expect(fonteTitulo().coresVetadas ?? []).toEqual([]);
  });

  it.each([
    ['kit_variacao_pedido', { kit_variacao_pedido: 'hash' }],
    ['kit_multiplicador', { kit_multiplicador: 3 }],
  ])('kit (%s) → 200, sem conexão, argumentos de hoje', async (_n, over) => {
    f.familia = familia(over);
    const r = await post();
    expect(r.status).toBe(200);
    expect(resolverConexao).not.toHaveBeenCalled();
    expect(fonteTitulo().coresVetadas ?? []).toEqual([]);
    expect(coresCopy()).toEqual(['Rosa']);
  });

  it('família sem cor → sem veto (a conexão é lida para o título de cosmético, ADR-0213)', async () => {
    f.familia = familia({ nome_pai: 'Shampoo Hidratante', variacoes: [variacao(null, null, 'Shampoo Hidratante')] });
    await post();
    expect(fonteTitulo().coresVetadas ?? []).toEqual([]);
  });

  it('schema pendurado → 200 no prazo, sem veto', async () => {
    f.familia = familia();
    f.schema = () => new Promise(() => {});
    const r = await post();
    expect(r.status).toBe(200);
    expect(lerSchemaAtributos).toHaveBeenCalled();
    expect(fonteTitulo().coresVetadas ?? []).toEqual([]);
  }, 10_000);

  it('token rejeita → 200, sem veto', async () => {
    f.familia = familia();
    f.token = async () => { throw new Error('token'); };
    const r = await post();
    expect(r.status).toBe(200);
    expect(getValidAccessTokenConexao).toHaveBeenCalled();
    expect(fonteTitulo().coresVetadas ?? []).toEqual([]);
  });
});
