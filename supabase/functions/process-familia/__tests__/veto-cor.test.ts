import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AtributoSchema } from '../../_shared/categoria/schema';
import type { TituloSlots } from '../../_shared/ai/titulo-slots';

// Emenda ADR-0044 (2026-12-02): no CREATE, Beleza sem atributo de cor → título sem cor cravada e,
// em família de 1 variação com cor do texto, campo descartado depois do título validado.
const attr = (id: string): AtributoSchema => ({
  id, nome: id, required: false, conditionalRequired: false, valueType: 'string', valores: [], allowedUnits: [], tags: [],
});
const slots = (s: Partial<TituloSlots>): TituloSlots => ({
  produto: '', marca: '', modelo: '', medida: '', quantidade: '', material: '', variacao: '', compatibilidade: '',
  aplicacao: '', sinonimo: '', publico: '', caracteristica: '', caracteristica2: '', ...s,
});

type Entrada = { tipo: 'titulo' } | { tipo: 'update'; tabela: string; valor: Record<string, unknown>; filtros: unknown[][]; select?: string };
const f = vi.hoisted(() => ({
  serve: vi.fn(),
  claimed: null as Record<string, unknown> | null,
  variacoes: [] as Array<Record<string, unknown>>,
  slots: {} as Record<string, string>,
  descricao: 'Descrição do produto.',
  categoriaFinal: 'MLB1265',
  schemas: {} as Record<string, unknown[]>,
  raizes: {} as Record<string, string | null | 'pendura'>,
  linhasCor: [{ id: 'v-1' }] as Array<{ id: string }> | null,
  log: [] as Array<Record<string, unknown>>,
}));

vi.mock('../../_shared/queue.ts', () => ({ verificarAssinatura: vi.fn(async () => true) }));
vi.mock('../../_shared/ai/client.ts', () => ({ openrouterClient: () => ({}) }));
vi.mock('../../_shared/redis/cache-cor.ts', () => ({ cacheCorGet: vi.fn(async () => null), cacheCorSet: vi.fn(async () => {}) }));
vi.mock('../../_shared/ai/vision.ts', () => ({ extrairCorPorVision: vi.fn() }));
vi.mock('../../_shared/ai/modelos.ts', () => ({ resolverModeloTexto: vi.fn(async () => 'modelo') }));
vi.mock('../../_shared/ai/copywriter.ts', () => ({
  gerarCopy: vi.fn(async () => ({
    titulo_slots: { ...f.slots }, tipo_produto_busca: '', descricao: f.descricao,
    tokens_input: 1, tokens_output: 1, custo_centavos: 1,
  })),
}));
vi.mock('../../_shared/ai/titulo-pos.ts', async (orig) => {
  const real = await orig<typeof import('../../_shared/ai/titulo-pos')>();
  return {
    ...real,
    diagnosticarTitulo: vi.fn((s: Parameters<typeof real.diagnosticarTitulo>[0], fonte: Parameters<typeof real.diagnosticarTitulo>[1]) => {
      f.log.push({ tipo: 'titulo' });
      return real.diagnosticarTitulo(s, fonte);
    }),
  };
});
// ADR-0213: aqui se testa o veto da fase 1 via diagnosticarTitulo; o título de cosmético é neutralizado.
vi.mock('../../_shared/ai/titulo-beleza.ts', () => ({ tituloBeleza: vi.fn(() => null) }));
vi.mock('../../_shared/ai/copywriter-prompt.ts', async (orig) => {
  const real = await orig<typeof import('../../_shared/ai/copywriter-prompt')>();
  return { ...real, posProcessarDescricao: vi.fn(real.posProcessarDescricao) };
});
vi.mock('../../_shared/cor/sem-atributo.ts', async (orig) => {
  const real = await orig<typeof import('../../_shared/cor/sem-atributo')>();
  return { ...real, removerCorDosSlots: vi.fn(real.removerCorDosSlots) };
});
vi.mock('../../_shared/ml/concorrencia.ts', () => ({
  buscarConcorrencia: vi.fn(async () => ({ vendedores: 3, preco_min: 50, origem: 'titulo', classe: 'media', ofertas: null })),
}));
vi.mock('../../_shared/promocoes/deps.ts', () => ({ criarTarifaEm: vi.fn() }));
vi.mock('../../_shared/preco/piso-lider.ts', () => ({ calcularPrecoLiderMaisVendas: vi.fn() }));
vi.mock('../../_shared/ml/token.ts', () => ({ getValidAccessTokenConexao: vi.fn(async () => 'tok') }));
vi.mock('../../_shared/canais/conexao.ts', () => ({
  resolverConexao: vi.fn(async () => ({ id: 'cx-1', orgId: 'org-1', canal: 'mercado_livre', contaExternaId: null, expiresAt: null })),
}));
vi.mock('../../_shared/canais/registry.ts', () => ({ getConnector: vi.fn(() => ({})) }));
vi.mock('../../_shared/anuncios/pre-subir-fotos.ts', () => ({ preSubirFotosFamilia: vi.fn(async () => 0) }));
vi.mock('../../_shared/ml/listing-prices.ts', () => ({ buscarListingPrice: vi.fn(), buscarComissaoParaPreco: vi.fn(), comissaoDe: vi.fn() }));
vi.mock('../../_shared/ml/frete.ts', () => ({ buscarFreteVendedor: vi.fn(async () => 0) }));
vi.mock('../../_shared/categoria/resolver-atributos-genericos.ts', () => ({
  resolverAtributosGenericos: vi.fn(async (categoriaId: string, _i: unknown, deps: { lerSchema: (id: string) => Promise<unknown> }) => {
    await deps.lerSchema(categoriaId);
    return { atributosMl: [], faltantes: [], porFoto: [] };
  }),
}));
vi.mock('../../_shared/ai/atributos-visao.ts', () => ({ atributosPorVisaoLLM: vi.fn() }));
vi.mock('../../_shared/categoria/resolver.ts', async (orig) => {
  const real = await orig<typeof import('../../_shared/categoria/resolver')>();
  return {
    ...real,
    resolverCategoria: vi.fn(async () => ({ tipo: 'outro', categoriaId: f.categoriaFinal, categoriaNome: 'Cat', origem: 'preditor' })),
  };
});
vi.mock('../../_shared/ml/catalogo.ts', () => ({
  buscarProdutoCatalogoPorGtin: vi.fn(), buscarCategoriaFicha: vi.fn(), buscarFichasCatalogoPorTexto: vi.fn(),
}));
vi.mock('../../_shared/ml/domain-discovery.ts', () => ({
  buscarCategoriaPreditor: vi.fn(), buscarDominioCategoria: vi.fn(), buscarNomeCategoria: vi.fn(),
}));
vi.mock('../sugestao-catalogo.ts', () => ({ calcularSugestaoCatalogo: vi.fn(async () => null) }));
vi.mock('../../_shared/categoria/schema.ts', async (orig) => {
  const real = await orig<typeof import('../../_shared/categoria/schema')>();
  return { ...real, lerSchemaAtributos: vi.fn(async (_t: string, id: string) => f.schemas[id] ?? []) };
});
vi.mock('../../_shared/categoria/raiz.ts', async (orig) => {
  const real = await orig<typeof import('../../_shared/categoria/raiz')>();
  return {
    ...real,
    lerRaizCategoria: vi.fn((id: string) => (f.raizes[id] === 'pendura' ? new Promise(() => {}) : Promise.resolve(f.raizes[id] ?? null))),
  };
});
vi.mock('../../_shared/ai/categoria-llm.ts', () => ({ desempatarCategoriaLLM: vi.fn() }));
vi.mock('../../_shared/ai/atributos-llm.ts', () => ({ preencherAtributosClosedSet: vi.fn(), desempatarAtributosLLM: vi.fn() }));
vi.mock('../../_shared/ml/mercado.ts', () => ({ analisarMercado: vi.fn() }));
vi.mock('../../_shared/categoria/marca-org.ts', async (orig) => {
  const real = await orig<typeof import('../../_shared/categoria/marca-org')>();
  return { ...real, lerMarcaOrg: vi.fn(async () => ({ marcaPadrao: null })) };
});
vi.mock('../../_shared/supabase.ts', () => ({
  adminClient: () => ({
    from: (tabela: string) => {
      let atualizacao: Entrada | null = null;
      let leitura = false;
      const q: Record<string, unknown> = {
        update: (valor: Record<string, unknown>) => {
          atualizacao = { tipo: 'update', tabela, valor, filtros: [] };
          return q;
        },
        select: (cols: string) => {
          if (atualizacao && atualizacao.tipo === 'update') atualizacao.select = cols; else leitura = true;
          return q;
        },
        eq: (...a: unknown[]) => { if (atualizacao && atualizacao.tipo === 'update') atualizacao.filtros.push(['eq', ...a]); return q; },
        in: (...a: unknown[]) => { if (atualizacao && atualizacao.tipo === 'update') atualizacao.filtros.push(['in', ...a]); return q; },
        limit: () => q,
        maybeSingle: async () => {
          if (tabela === 'configuracoes') return { data: { aliquotas_confirmadas_em: '2026-01-01', aliquota_nacional_pct: 8 }, error: null };
          return { data: f.claimed, error: null };
        },
        then: (res: (v: unknown) => void) => {
          if (atualizacao) {
            f.log.push(atualizacao as unknown as Record<string, unknown>);
            const sel = (atualizacao as { select?: string }).select;
            return res({ data: sel ? f.linhasCor : null, error: null });
          }
          return res({ data: leitura && tabela === 'variacoes' ? f.variacoes : null, error: null });
        },
      };
      return q;
    },
  }),
}));

import { diagnosticarTitulo } from '../../_shared/ai/titulo-pos';
import { posProcessarDescricao } from '../../_shared/ai/copywriter-prompt';
import { removerCorDosSlots } from '../../_shared/cor/sem-atributo';
import { lerRaizCategoria } from '../../_shared/categoria/raiz';

let handler: (req: Request) => Promise<Response>;
beforeAll(async () => {
  vi.stubGlobal('Deno', { serve: f.serve, env: { get: () => undefined } });
  await import('../index.ts');
  handler = f.serve.mock.calls[0][0] as (req: Request) => Promise<Response>;
});

const NOME = 'Shampoo Natuplant Rosa Mosqueta 300ml';
const variacao = (over: Record<string, unknown> = {}) => ({
  id: 'v-1', codigo: 'C1', gtin: null, cor: 'Rosa', cor_origem: 'descricao', nome: NOME, tamanho: null,
  excluida_da_publicacao: false, preco: 30, custo: 10, preco_editado_pelo_operador: false, imagem_path: null,
  peso_gramas: 300, altura_cm: 10, largura_cm: 5, comprimento_cm: 5, ...over,
});
const claimed = (over: Record<string, unknown> = {}) => ({
  id: 'fam-1', user_id: 'u-1', org_id: 'org-1', nome_pai: NOME, descricao_pai: '', lote_id: 'lote-1', operacao: 'CREATE',
  fornecedor: null, marca: null, origem: 'nacional', unidade: 'UN', categoria_ml_id: null, tipo_aviamento: null,
  atributos_ml: null, atributos_faltantes: null, atributos_editados_pelo_operador: false, variacao_principal_codigo: 'C1',
  kit_multiplicador: null, kit_variacao_pedido: null, titulo_ml: null, genero: null, grade_tamanho: null, ...over,
});
const post = () => handler(new Request('http://localhost', {
  method: 'POST', body: JSON.stringify({ familia_id: 'fam-1', lote_id: 'lote-1' }),
}));
const fonteTitulo = () => vi.mocked(diagnosticarTitulo).mock.calls.at(-1)![1];
const vetadas = () => fonteTitulo().coresVetadas ?? [];
type Update = { tipo: 'update'; tabela: string; valor: Record<string, unknown>; filtros: unknown[][]; select?: string };
const updatesCor = () => f.log.filter((e): e is Update => e.tipo === 'update' && e.tabela === 'variacoes' && 'cor' in (e as Update).valor);
const familiaFinal = () => f.log.filter((e): e is Update => e.tipo === 'update' && e.tabela === 'familias').at(-1)?.valor;

beforeEach(() => {
  vi.clearAllMocks();
  f.log = [];
  f.claimed = claimed();
  f.variacoes = [variacao()];
  f.slots = slots({ produto: 'Shampoo', marca: 'Natuplant', modelo: 'Rosa Mosqueta', medida: '300ml', variacao: 'Rosa' });
  f.descricao = 'Descrição do produto.';
  f.categoriaFinal = 'MLB1265';
  f.schemas = { MLB1265: [attr('BRAND')], MLB9999: [attr('BRAND'), attr('COLOR')], MLB430146: [attr('BRAND')], MLB47592: [attr('BRAND')] };
  f.raizes = { MLB1265: 'MLB1246', MLB9999: 'MLB1246', MLB430146: 'MLB1368', MLB47592: 'MLB1368' };
  f.linhasCor = [{ id: 'v-1' }];
});

describe('process-familia — veto de cor em Beleza', () => {
  it('CREATE Beleza 1 variação → veta, descarta o campo com 4 filtros depois do título', async () => {
    const r = await post();
    expect(r.status).toBe(200);
    expect(vetadas()).toEqual(['Rosa']);
    expect(familiaFinal()).toMatchObject({ titulo_ml: 'Shampoo Natuplant Rosa Mosqueta 300ml', status: 'pronto' });
    const [up] = updatesCor();
    expect(updatesCor()).toHaveLength(1);
    expect(up.valor).toEqual({ cor: null, cor_origem: null });
    expect(up.filtros).toEqual([
      ['eq', 'id', 'v-1'], ['eq', 'familia_id', 'fam-1'], ['eq', 'cor_origem', 'descricao'], ['eq', 'cor', 'Rosa'],
    ]);
    expect(up.select).toBe('id');
    expect(f.log.indexOf(up)).toBeGreaterThan(f.log.findIndex((e) => e.tipo === 'titulo'));
    expect(vi.mocked(posProcessarDescricao).mock.calls.at(-1)![3].map((v) => v.cor)).toEqual([null]);
  });

  it('descarte confirmado → descricao_ml final sem a seção de cores; prosa intacta', async () => {
    f.descricao = [
      'Shampoo Natuplant com óleo de Rosa Mosqueta, na cor Rosa.',
      'Mantém a cor Rosa Mosqueta dos cabelos.',
      'Ingredientes: extrato de flores (Rosa), glicerina.',
      '',
      '🎨 CORES DISPONÍVEIS',
      '- Rosa',
      'A tonalidade pode variar conforme a tela do dispositivo.',
      '',
      '📦 O QUE VOCÊ RECEBE',
      '• 1 unidade',
    ].join('\n');
    await post();
    const descricao = String(familiaFinal()!.descricao_ml);
    expect(descricao).not.toMatch(/CORES DISPON/);
    expect(descricao).not.toMatch(/tonalidade/);
    expect(descricao).toContain('📦 O QUE VOCÊ RECEBE');
    expect(descricao).not.toMatch(/^- Rosa$/m);
    expect(descricao).toContain('óleo de Rosa Mosqueta, na cor Rosa.');
    expect(descricao).toContain('Mantém a cor Rosa Mosqueta dos cabelos.');
    expect(descricao).toContain('extrato de flores (Rosa), glicerina.');
  });

  it('update com 0 linhas (edição concorrente) → seção de cores fica', async () => {
    f.linhasCor = [];
    f.descricao = 'Shampoo com óleo de Rosa Mosqueta.\n\n🎨 CORES DISPONÍVEIS\n- Rosa\n\n📦 O QUE VOCÊ RECEBE\n• 1 unidade';
    await post();
    expect(String(familiaFinal()!.descricao_ml)).toMatch(/🎨 CORES DISPONÍVEIS\n\n- Rosa/);
  });

  it('update com 0 linhas → não lança, descrição com a cor lida', async () => {
    f.linhasCor = [];
    const r = await post();
    expect(r.status).toBe(200);
    expect(familiaFinal()).toMatchObject({ status: 'pronto' });
    expect(updatesCor()).toHaveLength(1);
    expect(vi.mocked(posProcessarDescricao).mock.calls.at(-1)![3].map((v) => v.cor)).toEqual(['Rosa']);
  });

  it('TituloInviavelError → nenhum update de cor', async () => {
    f.slots = slots({ produto: 'Shampoo Hidratante Reconstrutor Profissional Natuplant Rosa Mosqueta', medida: '300ml', variacao: 'Rosa' });
    await post();
    expect(familiaFinal()).toMatchObject({ status: 'erro' });
    expect(updatesCor()).toEqual([]);
  });

  // Revisão do delta (Diego, decisão A): cor com código não é vetada — título e campo de hoje.
  it('"Shampoo 12 Rosa" com cor "Rosa 12" → sem veto, título igual ao caminho sem a opção', async () => {
    f.claimed = claimed({ nome_pai: 'Shampoo 12 Rosa' });
    f.variacoes = [variacao({ cor: 'Rosa 12', nome: 'Shampoo 12 Rosa' })];
    f.slots = slots({ produto: 'Shampoo', variacao: 'Rosa 12' });
    await post();
    expect(vetadas()).toEqual([]);
    const { coresVetadas: _ignorada, ...semOpcao } = fonteTitulo();
    const real = await vi.importActual<typeof import('../../_shared/ai/titulo-pos')>('../../_shared/ai/titulo-pos');
    expect(familiaFinal()!.titulo_ml).toBe(real.diagnosticarTitulo(vi.mocked(diagnosticarTitulo).mock.calls.at(-1)![0], semOpcao).titulo);
    expect(familiaFinal()!.titulo_ml).toBe('Shampoo Rosa 12');
    expect(updatesCor()).toEqual([]);
    expect(vi.mocked(removerCorDosSlots).mock.calls.some((c) => (c[1] as string[]).includes('Rosa 12'))).toBe(false);
  });

  it('2 variações → veta, nenhum update de cor', async () => {
    f.variacoes = [variacao(), variacao({ id: 'v-2', codigo: 'C2', nome: `${NOME} 1L` })];
    await post();
    expect(vetadas()).toEqual(['Rosa']);
    expect(updatesCor()).toEqual([]);
  });

  it('categoria anterior Beleza → final COLOR: sem veto nem update', async () => {
    f.claimed = claimed({ categoria_ml_id: 'MLB1265' });
    f.categoriaFinal = 'MLB9999';
    await post();
    expect(vetadas()).toEqual([]);
    expect(updatesCor()).toEqual([]);
  });

  it('categoria anterior COLOR → final Beleza: veto presente', async () => {
    f.claimed = claimed({ categoria_ml_id: 'MLB9999' });
    await post();
    expect(vetadas()).toEqual(['Rosa']);
  });

  it('lápis (raiz MLB1368) → sem veto nem update', async () => {
    f.claimed = claimed({ nome_pai: 'Lápis de Cor Preto' });
    f.variacoes = [variacao({ cor: 'Preto', nome: 'Lápis de Cor Preto' })];
    f.slots = slots({ produto: 'Lápis de Cor', variacao: 'Preto' });
    f.categoriaFinal = 'MLB430146';
    await post();
    expect(vetadas()).toEqual([]);
    expect(updatesCor()).toEqual([]);
    expect(String(familiaFinal()!.titulo_ml)).toContain('Preto');
  });

  it('chaton 5 cores → sem veto', async () => {
    f.claimed = claimed({ nome_pai: 'Chaton Acrílico 6mm' });
    f.variacoes = ['Azul', 'Verde', 'Rosa', 'Preto', 'Branco'].map((cor, i) => variacao({ id: `v-${i}`, codigo: `C${i}`, cor, nome: `Chaton ${cor}` }));
    f.slots = slots({ produto: 'Chaton Acrílico', medida: '6mm' });
    f.categoriaFinal = 'MLB47592';
    await post();
    expect(vetadas()).toEqual([]);
    expect(updatesCor()).toEqual([]);
  });

  it('raiz pendurada → processa sem veto', async () => {
    f.raizes.MLB1265 = 'pendura';
    const r = await post();
    expect(r.status).toBe(200);
    expect(lerRaizCategoria).toHaveBeenCalledWith('MLB1265');
    expect(vetadas()).toEqual([]);
    expect(familiaFinal()).toMatchObject({ status: 'pronto' });
    expect(updatesCor()).toEqual([]);
  }, 10_000);

  it('UPDATE → retorna antes, sem diagnosticarTitulo', async () => {
    f.claimed = claimed({ operacao: 'UPDATE', titulo_ml: 'Título herdado' });
    const r = await post();
    expect(await r.text()).toContain('update parcial');
    expect(diagnosticarTitulo).not.toHaveBeenCalled();
  });

  it('kit → recusa de hoje', async () => {
    f.claimed = claimed({ kit_variacao_pedido: 'hash' });
    const r = await post();
    expect(await r.text()).toContain('Kit vinculado não passa por process-familia');
    expect(diagnosticarTitulo).not.toHaveBeenCalled();
  });
});
