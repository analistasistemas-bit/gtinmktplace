import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AtributoSchema } from '../../_shared/categoria/schema';
import type { TituloSlots } from '../../_shared/ai/titulo-slots';

// ADR-0213 (fase 2): cosmético (raiz MLB1246 sem COLOR) → título pelo nome da planilha, sem diagnosticarTitulo.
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
  raizes: {} as Record<string, string | null>,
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
    lerRaizCategoria: vi.fn((id: string) => (f.raizes[id] === 'pendura' ? new Promise(() => {}) : f.raizes[id] === 'rejeita' ? Promise.reject(new Error('raiz')) : Promise.resolve(f.raizes[id] ?? null))),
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


const ATUAL = (slotsT: TituloSlots, nome: string) => ({
  nomePai: nome, descricaoPai: '', tipoProdutoBusca: '', cores: [], coresVetadas: [], fornecedor: null, grade: false, genero: null,
  nomesVariacoes: [nome],
});

describe('process-familia — título de cosmético (ADR-0213)', () => {
  const ramo = (nome: string, produto: string, medida = '') => {
    f.claimed = claimed({ nome_pai: nome });
    f.variacoes = [variacao({ cor: null, cor_origem: null, nome })];
    f.slots = slots({ produto, medida });
  };

  it('ramo (BRAND, MLB1246), sem cor candidata → título pelo nome, sem diagnosticarTitulo', async () => {
    ramo('BOX SOS ANTIQUEDA', 'Box');
    const r = await post();
    expect(r.status).toBe(200);
    expect(familiaFinal()).toMatchObject({ titulo_ml: 'Box SOS Antiqueda', titulo_descartes: [], status: 'pronto' });
    expect(diagnosticarTitulo).not.toHaveBeenCalled();
  });

  it('ramo → descricao_ml abre com 🧴; fora do ramo (raiz MLB1368) o 🧵 fica', async () => {
    f.descricao = '🧵 HIDRATAÇÃO\n\nTexto.';
    ramo('BOX SOS ANTIQUEDA', 'Box');
    await post();
    expect(String(familiaFinal()?.descricao_ml).startsWith('🧴 HIDRATAÇÃO')).toBe(true);
    ramo('Linha Fina', 'Linha');
    f.categoriaFinal = 'MLB430146';
    await post();
    expect(String(familiaFinal()?.descricao_ml).startsWith('🧵 HIDRATAÇÃO')).toBe(true);
  });

  it('grade (P/M) no ramo → título por diagnosticarTitulo E descrição mantém o 🧵', async () => {
    f.descricao = '🧵 HIDRATAÇÃO\n\nTexto.';
    ramo('BOX SOS ANTIQUEDA', 'Box');
    f.variacoes = [
      variacao({ cor: null, cor_origem: null, nome: 'BOX SOS ANTIQUEDA', tamanho: 'P' }),
      variacao({ id: 'v-2', codigo: 'C2', cor: null, cor_origem: null, nome: 'BOX SOS ANTIQUEDA', tamanho: 'M' }),
    ];
    const r = await post();
    expect(r.status).toBe(200);
    expect(diagnosticarTitulo).toHaveBeenCalledTimes(1);
    const desc = String(familiaFinal()?.descricao_ml);
    expect(desc.startsWith('🧵 HIDRATAÇÃO')).toBe(true);
    expect(desc).not.toContain('🧴');
  });

  it('schema com COLOR (franja) → diagnosticarTitulo', async () => {
    ramo('BOX SOS ANTIQUEDA', 'Box');
    f.categoriaFinal = 'MLB9999';
    await post();
    expect(diagnosticarTitulo).toHaveBeenCalledTimes(1);
  });

  it('raiz pendurada → diagnosticarTitulo com os argumentos de hoje', async () => {
    ramo('BOX SOS ANTIQUEDA', 'Box');
    f.raizes.MLB1265 = 'pendura';
    const r = await post();
    expect(r.status).toBe(200);
    expect(diagnosticarTitulo).toHaveBeenCalledWith(f.slots, ATUAL(f.slots, 'BOX SOS ANTIQUEDA'));
  }, 10_000);

  it('raiz rejeita → diagnosticarTitulo com os argumentos de hoje', async () => {
    ramo('BOX SOS ANTIQUEDA', 'Box');
    f.raizes.MLB1265 = 'rejeita';
    await post();
    expect(diagnosticarTitulo).toHaveBeenCalledWith(f.slots, ATUAL(f.slots, 'BOX SOS ANTIQUEDA'));
  });

  it('ramo, mas tituloBeleza devolve null → diagnosticarTitulo', async () => {
    ramo('Natuplant 300ml', 'Shampoo', '300ml');
    await post();
    expect(diagnosticarTitulo).toHaveBeenCalledTimes(1);
  });

  it('com cor candidata → título pelo nome E o update que zera a cor de variacoes acontece', async () => {
    f.claimed = claimed({ nome_pai: 'Shampoo Rosa Mosqueta 300ml' });
    f.variacoes = [variacao({ nome: 'Shampoo Rosa Mosqueta 300ml' })];
    f.slots = slots({ produto: 'Shampoo', medida: '300ml' });
    const r = await post();
    expect(r.status).toBe(200);
    expect(familiaFinal()).toMatchObject({ titulo_ml: 'Shampoo Rosa Mosqueta 300ml' });
    expect(diagnosticarTitulo).not.toHaveBeenCalled();
    expect(updatesCor()).toHaveLength(1);
    expect(updatesCor()[0].valor).toEqual({ cor: null, cor_origem: null });
  });
});
