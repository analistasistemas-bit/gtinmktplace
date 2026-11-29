import { describe, expect, it } from 'vitest'
import { COR_PRODUTO_UNICO, coresDoAnuncio, ehProdutoSemCor, skusDaCor, type AnuncioGaleria } from '../anuncio'

const anuncio = (skus: string[], cores: Record<string, string | null>): AnuncioGaleria => ({
  anuncioId: 'an', codigoPai: '100', skus, itemPorSku: {},
  vigente: { id: 'f', publicado_em: '2026-11-01T10:00:00Z', variacoes: [] },
  porSku: Object.fromEntries(Object.entries(cores).map(([s, cor]) => [s, { codigo: s, cor, imagem_path: null, familia_id: 'f', publicado_em: '2026-11-01T10:00:00Z' }])),
})

describe('produto sem cor (sentinela)', () => {
  it('constante exata', () => expect(COR_PRODUTO_UNICO).toBe('(produto único)'))

  it('1 SKU cor null → sentinela e o SKU', () => {
    const a = anuncio(['00132446'], { '00132446': null })
    expect(ehProdutoSemCor(a)).toBe(true)
    expect(coresDoAnuncio(a)).toEqual(['(produto único)'])
    expect(skusDaCor(a, COR_PRODUTO_UNICO)).toEqual(['00132446'])
  })

  it('null e só espaços → sentinela com todos os SKUs', () => {
    const a = anuncio(['B', 'C'], { B: null, C: '  ' })
    expect(coresDoAnuncio(a)).toEqual(['(produto único)'])
    expect(skusDaCor(a, COR_PRODUTO_UNICO)).toEqual(['B', 'C'])
  })

  it('misto: sem sentinela', () => {
    const a = anuncio(['A', 'B'], { A: 'Azul', B: null })
    expect(ehProdutoSemCor(a)).toBe(false)
    expect(coresDoAnuncio(a)).toEqual(['Azul'])
    expect(skusDaCor(a, COR_PRODUTO_UNICO)).toEqual([])
    expect(skusDaCor(a, 'Azul')).toEqual(['A'])
  })

  it('cor real "Único" segue cor normal', () => {
    const a = anuncio(['A'], { A: 'Único' })
    expect(coresDoAnuncio(a)).toEqual(['Único'])
    expect(skusDaCor(a, 'Único')).toEqual(['A'])
    expect(skusDaCor(a, COR_PRODUTO_UNICO)).toEqual([])
  })

  it('SKU sem dados (porSku ausente) → sem sentinela', () => {
    const a = anuncio(['X', 'Y'], { Y: null })
    expect(ehProdutoSemCor(a)).toBe(false)
    expect(coresDoAnuncio(a)).toEqual([])
    expect(coresDoAnuncio(anuncio(['X'], {}))).toEqual([])
  })
})
