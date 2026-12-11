import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AtributoSchema } from '../../_shared/categoria/schema';

// ADR-0213 (fase 2): a regeneração aplica o mesmo título de cosmético do worker.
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
  slots: {} as Record<string, string>,
}));

vi.mock('../../_shared/auth.ts', () => ({ requireUserOrg: vi.fn(async () => ({ orgId: 'org-1', userId: 'u-1' })) }));
vi.mock('../../_shared/support-audit.ts', () => ({ auditarOperacaoSuporte: vi.fn(async () => {}) }));
vi.mock('../../_shared/ai/modelos.ts', () => ({ resolverModeloTexto: vi.fn(async () => 'modelo') }));
vi.mock('../../_shared/ai/copywriter.ts', () => ({
  gerarCopy: vi.fn(async () => ({
    titulo_slots: { ...SLOTS, ...f.slots }, tipo_produto_busca: '', descricao: f.descricao,
    tokens_input: 1, tokens_output: 1, custo_centavos: 1,
  })),
}));
vi.mock('../../_shared/ai/titulo-pos.ts', async (orig) => {
  const real = await orig<typeof import('../../_shared/ai/titulo-pos')>();
  return { ...real, diagnosticarTitulo: vi.fn(real.diagnosticarTitulo) };
});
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
  f.slots = { produto: 'Box', medida: '' };
  f.tabelasAdmin = [];
  f.updates = [];
  f.schema = async () => [attr('BRAND')];
  f.raiz = async () => 'MLB1246';
  f.token = async () => 'tok';
});


describe('regenerar-copy-familia — título de cosmético (ADR-0213)', () => {
  const ramo = (over: Record<string, unknown> = {}) => familia({
    nome_pai: 'BOX SOS ANTIQUEDA', variacoes: [variacao(null, null, 'BOX SOS ANTIQUEDA')], ...over,
  });
  const titulo = async (r: Response) => (await r.json()).titulo;

  it('ramo → mesmo título do worker, sem diagnosticarTitulo', async () => {
    f.familia = ramo();
    const r = await post();
    expect(r.status).toBe(200);
    expect(await titulo(r)).toBe('Box SOS Antiqueda');
    expect(f.updates[0].valor).toMatchObject({ titulo_ml: 'Box SOS Antiqueda', titulo_descartes: [] });
    expect(diagnosticarTitulo).not.toHaveBeenCalled();
  });

  it('ramo → descricao_ml abre com 🧴; fora do ramo o 🧵 fica', async () => {
    f.descricao = '🧵 HIDRATAÇÃO\n\nTexto.';
    f.familia = ramo();
    await post();
    expect(String((f.updates[0].valor as Record<string, unknown>).descricao_ml).startsWith('🧴 HIDRATAÇÃO')).toBe(true);
    f.updates = [];
    f.raiz = async () => 'MLB1368';
    await post();
    expect(String((f.updates[0].valor as Record<string, unknown>).descricao_ml).startsWith('🧵 HIDRATAÇÃO')).toBe(true);
  });

  it('grade (P/M) no ramo → título por diagnosticarTitulo E descrição mantém o 🧵', async () => {
    f.descricao = '🧵 HIDRATAÇÃO\n\nTexto.';
    f.familia = ramo({ variacoes: [
      { ...variacao(null, null, 'BOX SOS ANTIQUEDA'), codigo: 'C-P', tamanho: 'P' },
      { ...variacao(null, null, 'BOX SOS ANTIQUEDA'), codigo: 'C-M', tamanho: 'M' },
    ] });
    const r = await post();
    expect(r.status).toBe(200);
    expect(diagnosticarTitulo).toHaveBeenCalledTimes(1);
    const desc = String((f.updates[0].valor as Record<string, unknown>).descricao_ml);
    expect(desc.startsWith('🧵 HIDRATAÇÃO')).toBe(true);
    expect(desc).not.toContain('🧴');
  });

  it('kit → caminho de hoje', async () => {
    f.familia = ramo({ kit_multiplicador: 3 });
    await post();
    expect(resolverConexao).not.toHaveBeenCalled();
    expect(diagnosticarTitulo).toHaveBeenCalledTimes(1);
  });

  it('schema com COLOR → diagnosticarTitulo', async () => {
    f.familia = ramo();
    f.schema = async () => [attr('BRAND'), attr('COLOR')];
    await post();
    expect(diagnosticarTitulo).toHaveBeenCalledTimes(1);
  });

  it('raiz rejeita → diagnosticarTitulo com os argumentos de hoje', async () => {
    f.familia = ramo();
    f.raiz = async () => { throw new Error('raiz'); };
    await post();
    expect(diagnosticarTitulo).toHaveBeenCalledWith({ ...SLOTS, produto: 'Box', medida: '' }, {
      nomePai: 'BOX SOS ANTIQUEDA', descricaoPai: '', tipoProdutoBusca: '', cores: [], coresVetadas: [],
      fornecedor: null, grade: false, genero: null, nomesVariacoes: ['BOX SOS ANTIQUEDA'],
    });
  });

  it('tituloBeleza devolve null → diagnosticarTitulo', async () => {
    f.familia = ramo({ nome_pai: 'Natuplant 300ml', variacoes: [variacao(null, null, 'Natuplant 300ml')] });
    f.slots = { produto: 'Shampoo', medida: '300ml' };
    await post();
    expect(diagnosticarTitulo).toHaveBeenCalledTimes(1);
  });
});
