import { describe, expect, it, vi } from 'vitest'
vi.mock('../../ml/token.ts', () => ({ getValidAccessTokenConexao: async () => 'tok' }))
vi.mock('../../ml/domain-discovery.ts', () => ({ consultarDomainDiscovery: async () => [{ domainId: 'D', domainName: 'D', categoriaId: 'MLB277581', categoriaNome: 'Kits de Costura' }] }))
vi.mock('../../canais/conexao.ts', () => ({ resolverConexaoEstrita: async () => ({}) }))
import { recusasCategoriaDoLote, recusasPorCategoria, type FamiliaCategoria } from '../trava-categoria'

const cand = (categoriaId: string, categoriaNome = categoriaId) => ({ domainId: 'D', domainName: 'D', categoriaId, categoriaNome })
const fam = (extra: Partial<FamiliaCategoria> = {}): FamiliaCategoria => ({
  id: 'f1', categoria_ml_id: 'MLB270273', categoria_nome: 'Fios e Cadarços', tipo_origem: 'regex',
  titulo_ml: 'Kit de Costura Búfalo', nome_pai: 'KIT COSTURA DIVERSOS', ...extra,
})

describe('recusasPorCategoria', () => {
  it('categoria fora das sugestões do título e do nome → recusa com a sugestão do ML e o produto', async () => {
    const r = await recusasPorCategoria([fam()], async () => [cand('MLB277581', 'Kits de Costura')])
    expect(r).toHaveLength(1)
    expect(r[0].familia_id).toBe('f1')
    expect(r[0].motivo).toMatch(/^KIT COSTURA DIVERSOS: o Mercado Livre não sugere a categoria "Fios e Cadarços".*sugere "Kits de Costura"/)
  })
  it('categoria sugerida em qualquer das duas buscas → passa', async () => {
    const r = await recusasPorCategoria([fam()], async (q) => q.startsWith('KIT') ? [cand('MLB270273')] : [cand('MLB277581')])
    expect(r).toEqual([])
  })
  it('escolhida pelo operador (manual) → passa sem consultar', async () => {
    let chamou = false
    const r = await recusasPorCategoria([fam({ tipo_origem: 'manual' })], async () => { chamou = true; return [cand('X')] })
    expect(r).toEqual([])
    expect(chamou).toBe(false)
  })
  it('origem com aval do preditor (preditor/ia/generico) não é conferida; legado (null) é', async () => {
    const fora = async () => [cand('MLB277581')]
    for (const o of ['preditor', 'ia', 'generico']) expect(await recusasPorCategoria([fam({ tipo_origem: o })], fora)).toEqual([])
    expect(await recusasPorCategoria([fam({ tipo_origem: null })], fora)).toHaveLength(1)
  })
  it('sem título ou sem nome → inconclusiva, passa', async () => {
    const fora = async () => [cand('MLB277581')]
    expect(await recusasPorCategoria([fam({ titulo_ml: null })], fora)).toEqual([])
    expect(await recusasPorCategoria([fam({ nome_pai: '  ' })], fora)).toEqual([])
  })
  it('uma consulta vazia torna a família inconclusiva → passa', async () => {
    const r = await recusasPorCategoria([fam()], async (q) => q.startsWith('KIT') ? [] : [cand('MLB277581')])
    expect(r).toEqual([])
  })
  it('preditor mais lento que o prazo → passa e a consulta é cancelada', async () => {
    let cancelada = false
    const lento = (_q: string, signal: AbortSignal) => new Promise<ReturnType<typeof cand>[]>((ok) => {
      signal.addEventListener('abort', () => { cancelada = true })
      setTimeout(() => ok([cand('MLB277581')]), 200)
    })
    expect(await recusasPorCategoria([fam()], lento, 20)).toEqual([])
    expect(cancelada).toBe(true)
  })
  it('orçamento esgotado → passa sem consultar', async () => {
    let chamou = false
    const r = await recusasPorCategoria([fam()], async () => { chamou = true; return [cand('MLB277581')] }, 20, AbortSignal.abort())
    expect(r).toEqual([])
    expect(chamou).toBe(false)
  })
  it('preditor sem resposta ou com erro → não trava', async () => {
    expect(await recusasPorCategoria([fam()], async () => [])).toEqual([])
    expect(await recusasPorCategoria([fam()], async () => { throw new Error('rede') })).toEqual([])
  })
})

// Fake mínimo do PostgREST: cada tabela devolve as linhas fixas; filtros são ignorados exceto o que o teste precisa.
function admin(tabelas: Record<string, unknown[]>) {
  return { from: (t: string) => {
    const q: Record<string, unknown> = {}
    for (const m of ['select', 'in', 'eq', 'not', 'abortSignal']) q[m] = () => q
    q.then = (ok: (v: unknown) => void) => ok({ data: tabelas[t] ?? [], error: null })
    return q
  } } as never
}
const linhaFam = { ...fam(), codigo_pai: 'P1', operacao: 'CREATE', status: 'pronto', ml_item_id: null }

describe('recusasCategoriaDoLote', () => {
  it('CREATE novo com categoria fora → recusa', async () => {
    const r = await recusasCategoriaDoLote(admin({ familias: [linhaFam] }), 'org', ['f1'])
    expect(r.map((x) => x.familia_id)).toEqual(['f1'])
  })
  it('retomada com item filho já no ML → fora da trava', async () => {
    const r = await recusasCategoriaDoLote(admin({
      familias: [linhaFam],
      anuncios_externos: [{ id: 'a1', codigo_pai: 'P1', item_externo_id: null }],
      anuncios_externos_itens: [{ anuncio_externo_id: 'a1', item_externo_id: 'MLB9', status: 'ativo' }],
    }), 'org', ['f1'])
    expect(r).toEqual([])
  })
  it('filho em criacao_incerta sem id → fora da trava; filho pendente/erro → conferido', async () => {
    const com = (status: string) => admin({
      familias: [linhaFam],
      anuncios_externos: [{ id: 'a1', codigo_pai: 'P1', item_externo_id: null }],
      anuncios_externos_itens: [{ anuncio_externo_id: 'a1', item_externo_id: null, status }],
    })
    expect(await recusasCategoriaDoLote(com('criacao_incerta'), 'org', ['f1'])).toEqual([])
    expect(await recusasCategoriaDoLote(com('erro'), 'org', ['f1'])).toHaveLength(1)
  })
  it('UPDATE, CREATE com ml_item_id e origem manual → fora da trava', async () => {
    const r = await recusasCategoriaDoLote(admin({ familias: [
      { ...linhaFam, id: 'u', operacao: 'UPDATE' },
      { ...linhaFam, id: 'c', ml_item_id: 'MLB1' },
      { ...linhaFam, id: 'm', tipo_origem: 'manual' },
    ] }), 'org', ['u', 'c', 'm'])
    expect(r).toEqual([])
  })
})
