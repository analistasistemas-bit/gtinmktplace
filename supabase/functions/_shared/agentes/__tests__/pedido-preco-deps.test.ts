import { beforeEach, describe, expect, it, vi } from 'vitest';

// IO do ML e do banco trocados por mocks; a regra (exclusões, foto, cota) é a real.
const io = vi.hoisted(() => ({
  conexao: vi.fn(), token: vi.fn(), lerPrecos: vi.fn(), flags: vi.fn(), config: vi.fn(), banco: vi.fn(),
  lerVivo: vi.fn(), lerOfertas: vi.fn(), lerFaixas: vi.fn(), carregar: vi.fn(), aliquotas: vi.fn(), tarifaEm: vi.fn(), itens: vi.fn(),
  cadastro: vi.fn(), detalhe: vi.fn(),
}));
vi.mock('../../canais/conexao.ts', () => ({ resolverConexaoEstrita: io.conexao }));
vi.mock('../../ml/token.ts', () => ({ getValidAccessTokenConexao: io.token }));
vi.mock('../../ml/preco-comprador.ts', () => ({ criarLeitorPreco: () => ({ lerPrecos: io.lerPrecos }) }));
vi.mock('../../operacoes/reajuste/deps.ts', () => ({ flagsDe: io.flags, configAtacado: io.config, ofertasBanco: io.banco }));
vi.mock('../../operacoes/reajuste/ml.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../operacoes/reajuste/ml.ts')>()),
  criarClienteReajusteML: () => ({ lerVivo: io.lerVivo, lerOfertas: io.lerOfertas, lerFaixas: io.lerFaixas }),
}));
vi.mock('../../promocoes/deps.ts', () => ({ carregarCadastro: io.carregar, lerAliquotas: io.aliquotas, criarTarifaEm: () => io.tarifaEm }));
vi.mock('../../promocoes/ml.ts', () => ({ criarGetJson: () => vi.fn(), buscarItensML: io.itens }));
vi.mock('../deps-banco.ts', () => ({ mlbsDoCadastro: io.cadastro }));
vi.mock('../../ads/campanhas.ts', () => ({ detalheEquilibrioDoMlb: io.detalhe }));

const { comPedido, CotaEsgotada, criarDepsPedido, SemConexaoML } = await import('../pedido-preco-deps.ts');
const { SemAcessoStatusML } = await import('../../operacoes/ml-status.ts');
const { SemAcessoAtacadoML } = await import('../../operacoes/reajuste/ml.ts');

const ORG = 'org-A';
const CX = { id: 'c1', org_id: ORG, criada_por: 'u1', permissoes: ['pedir_preco', 'margens'] };
const vivo = (over = {}) => ({ preco: 100, variacoes: null, status: 'active', sub_status: [], catalog_listing: false, relacoes: [], ...over });
const item = { id: 'MLB1', variacoes: [], categoria: 'C', listing_type_id: 'gold' };
let rpc: ReturnType<typeof vi.fn>;
const admin = () => ({ rpc }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  io.cadastro.mockResolvedValue(new Set(['MLB1']));
  io.conexao.mockResolvedValue({ id: 'm1', orgId: ORG, contaExternaId: '999' });
  io.token.mockResolvedValue('tok');
  io.itens.mockResolvedValue(new Map([['MLB1', item]]));
  io.lerVivo.mockResolvedValue(vivo());
  io.flags.mockResolvedValue(new Map([['MLB1', { ehKit: false, familiaPublicando: false, migracaoPxv: false }]]));
  io.config.mockResolvedValue({ faixas: null, divergente: false });
  io.lerFaixas.mockResolvedValue([]);
  io.lerPrecos.mockResolvedValue(new Map([['MLB1', { preco: 89.9, precoTabela: 100, lidoEm: '2026-12-05T12:00:00Z' }]]));
  io.carregar.mockResolvedValue({ porId: new Map([['v1', { origem: 'importado' }]]) });
  io.aliquotas.mockResolvedValue({ nacional: 8, importado: 16 });
  io.detalhe.mockResolvedValue({
    acosPct: 20, motivo: null,
    pior: { variacao_id: 'v1', sku: 'S', custo: 30, comissao: 12, frete: 10, imposto: 16, liquido: 62, margemPct: 20 },
  });
  rpc = vi.fn(async (nome: string) => (nome === 'reajuste_codigo_pai' ? { data: 'P1', error: null } : { data: [{ variacao_id: 'v1' }], error: null }));
});

describe('comPedido (edge agentes)', () => {
  it('401 no ML (token vencido, ex.: leitura do atacado) → sem_conexao_ml, não indisponivel', async () => {
    expect(await comPedido(async () => { throw new SemAcessoAtacadoML(401); }))
      .toEqual({ estado: 'sem_conexao_ml' });
    expect(await comPedido(async () => { throw new SemAcessoStatusML('ML 401 ao ler o anúncio'); }))
      .toEqual({ estado: 'sem_conexao_ml' });
  });
  it('sem conexão, cota e erro qualquer: como antes', async () => {
    expect(await comPedido(async () => { throw new SemConexaoML(); })).toEqual({ estado: 'sem_conexao_ml' });
    expect(await comPedido(async () => { throw new CotaEsgotada('limite_leituras'); })).toEqual({ estado: 'limite_leituras' });
    await expect(comPedido(async () => { throw new Error('x'); })).rejects.toThrow('x');
    expect(await comPedido(async () => ({ estado: 'pendente' }))).toEqual({ estado: 'pendente' });
  });
});

describe('criarDepsPedido', () => {
  it('conexão de outra org: recusa montar', () => {
    expect(() => criarDepsPedido(admin(), ORG, { ...CX, org_id: 'org-B' })).toThrow();
  });

  it('doVendedor: MLB fora do cadastro da org → false sem token nem cota; da conta → true', async () => {
    const cota = { leituras: vi.fn(async () => 'ok' as const), tarifas: vi.fn(async () => 'ok' as const) };
    io.cadastro.mockResolvedValueOnce(new Set());
    expect(await criarDepsPedido(admin(), ORG, CX, cota).doVendedor('MLB1')).toBe(false);
    expect(io.token).not.toHaveBeenCalled();
    expect(cota.leituras).not.toHaveBeenCalled();
    expect(await criarDepsPedido(admin(), ORG, CX, cota).doVendedor('MLB1')).toBe(true);
    io.itens.mockResolvedValueOnce(new Map());
    expect(await criarDepsPedido(admin(), ORG, CX, cota).doVendedor('MLB1')).toBe(false);
  });

  it('elegibilidade: elegível → null; par único e catálogo saem (o Reajustar aceitaria)', async () => {
    expect(await criarDepsPedido(admin(), ORG, CX).elegibilidade('MLB1')).toBeNull();
    io.lerVivo.mockResolvedValueOnce(vivo({ relacoes: [{ id: 'MLB9', variation_id: null }] }));
    expect(await criarDepsPedido(admin(), ORG, CX).elegibilidade('MLB1')).toMatch(/catálogo/);
    io.lerVivo.mockResolvedValueOnce(vivo({ catalog_listing: true }));
    expect(await criarDepsPedido(admin(), ORG, CX).elegibilidade('MLB1')).toMatch(/catálogo/);
  });

  it('elegibilidade: duas cores; atacado configurado; cor com [] explícito passa', async () => {
    io.lerVivo.mockResolvedValueOnce(vivo({ variacoes: [{ id: '1', preco: 100 }, { id: '2', preco: 100 }] }));
    expect(await criarDepsPedido(admin(), ORG, CX).elegibilidade('MLB1')).toMatch(/mais de uma cor/);
    io.config.mockResolvedValueOnce({ faixas: [{ min_unidades: 3, desconto_pct: 5 }], divergente: false });
    expect(await criarDepsPedido(admin(), ORG, CX).elegibilidade('MLB1')).toMatch(/atacado/);
    io.config.mockResolvedValueOnce({ faixas: [], divergente: false, porCor: true });
    expect(await criarDepsPedido(admin(), ORG, CX).elegibilidade('MLB1')).toBeNull();
  });

  it('elegibilidade: atacado criado direto no ML (faixa viva) ou leitura inconclusiva → fora; leitura conta na cota', async () => {
    const cota = { leituras: vi.fn(async () => 'ok' as const), tarifas: vi.fn(async () => 'ok' as const) };
    io.lerFaixas.mockResolvedValueOnce([{ min_unidades: 3, preco: 90 }]);
    expect(await criarDepsPedido(admin(), ORG, CX, cota).elegibilidade('MLB1')).toBe('O anúncio tem preço de atacado no Mercado Livre.');
    expect(cota.leituras).toHaveBeenCalledTimes(2); // vivo + faixas
    io.lerFaixas.mockResolvedValueOnce(null);
    expect(await criarDepsPedido(admin(), ORG, CX).elegibilidade('MLB1')).toBe('Não foi possível conferir o atacado no Mercado Livre.');
    expect(await criarDepsPedido(admin(), ORG, CX).elegibilidade('MLB1')).toBeNull();
    // Só o portão do pedido lê no modo estrito (entrada ilegível = inconclusivo); o Reajustar comum segue no genérico.
    expect(io.lerFaixas).toHaveBeenCalledWith('MLB1', { estrito: true });
  });

  it('elegibilidade: 403 na leitura das faixas → inconclusivo (fecha o pedido), não pede reconexão', async () => {
    io.lerFaixas.mockRejectedValueOnce(new SemAcessoAtacadoML(403));
    expect(await criarDepsPedido(admin(), ORG, CX).elegibilidade('MLB1')).toBe('Não foi possível conferir o atacado no Mercado Livre.');
  });

  it('elegibilidade: 401 na leitura das faixas → sobe (reconectar), o pedido não fecha', async () => {
    io.lerFaixas.mockRejectedValueOnce(new SemAcessoAtacadoML(401));
    await expect(criarDepsPedido(admin(), ORG, CX).elegibilidade('MLB1')).rejects.toBeInstanceOf(SemAcessoStatusML);
  });

  it('precosAgora: preço base do vivo e do comprador, lidos nesta instância; falta um → null', async () => {
    expect(await criarDepsPedido(admin(), ORG, CX).precosAgora('MLB1')).toEqual({ preco_base: 100, preco_comprador: 89.9 });
    io.lerPrecos.mockResolvedValueOnce(new Map());
    expect(await criarDepsPedido(admin(), ORG, CX).precosAgora('MLB1')).toBeNull();
  });

  it('elegibilidade: família publicando dá o motivo dela (ofertas não decidem aqui)', async () => {
    io.flags.mockResolvedValueOnce(new Map([['MLB1', { ehKit: false, familiaPublicando: true, migracaoPxv: false }]]));
    expect(await criarDepsPedido(admin(), ORG, CX).elegibilidade('MLB1')).toBe('Família em publicação/atualização');
  });

  it('margemNoPreco: foto com base do vivo, comprador do sale_price, origem e alíquota do cadastro; lido uma vez', async () => {
    const d = criarDepsPedido(admin(), ORG, CX);
    const r = await d.margemNoPreco('MLB1', 120, { fresca: true });
    expect(r).toEqual({
      margem_pct: 20, roas_minimo: 5,
      foto: {
        preco_comprador: 89.9, preco_base: 100, status: 'active', lido_em: '2026-12-05T12:00:00Z',
        cores: [{ variacao_id: 'v1', custo: 30, origem: 'importado', aliquota_pct: 16, comissao: 12, frete: 10, margem_pct: 20, liquido: 62 }],
      },
    });
    await d.margemNoPreco('MLB1', 89.9, { fresca: false });
    expect(io.lerVivo).toHaveBeenCalledTimes(1);
    expect(io.lerPrecos).toHaveBeenCalledTimes(1);
    expect(io.itens).toHaveBeenCalledTimes(1);
  });

  it('margemNoPreco: sem preço do comprador → motivo (nunca o price do item); sem origem → motivo', async () => {
    io.lerPrecos.mockResolvedValueOnce(new Map());
    expect(await criarDepsPedido(admin(), ORG, CX).margemNoPreco('MLB1', 120, { fresca: true })).toEqual({ motivo: expect.stringMatching(/comprador/) });
    io.carregar.mockResolvedValueOnce({ porId: new Map([['v1', { origem: null }]]) });
    expect(await criarDepsPedido(admin(), ORG, CX).margemNoPreco('MLB1', 120, { fresca: true })).toEqual({ motivo: expect.stringMatching(/Origem/) });
  });

  it('cota: tarifas esgotadas barram o "depois" (fresca) e só tiram o número do "antes"', async () => {
    const cota = { leituras: vi.fn(async () => 'ok' as const), tarifas: vi.fn(async () => 'limite' as const) };
    const d = criarDepsPedido(admin(), ORG, CX, cota);
    await expect(d.margemNoPreco('MLB1', 120, { fresca: true })).rejects.toBeInstanceOf(CotaEsgotada);
    expect(await d.margemNoPreco('MLB1', 89.9, { fresca: false })).toEqual({ motivo: 'Margem não calculada.' });
    expect(cota.tarifas).toHaveBeenCalledWith(2);
  });
});
