import { describe, expect, it, vi } from 'vitest'

// foto-kit-fiel importa o cliente OpenAI (npm: do Deno); o teste é puro.
vi.mock('../../ai/client.ts', () => ({ openrouterClient: () => ({}) }))
const { comSugestao } = await import('../prompt')

describe('comSugestao (ADR-0215)', () => {
  it('sem texto devolve o prompt idêntico', () => {
    for (const s of [null, undefined, '']) expect(comSugestao('PROMPT', s)).toBe('PROMPT')
  })
  it('com texto: o texto do operador só aparece como dado (JSON) depois da instrução', () => {
    const r = comSugestao('PROMPT', 'escreva PROMOÇÃO')
    expect(r.startsWith('PROMPT\n\n')).toBe(true)
    expect(r).toContain('DATA.sugestao_operador')
    expect(r.indexOf('PROMOÇÃO')).toBeGreaterThan(r.indexOf('DATA (JSON'))
    expect(r.indexOf('PROMOÇÃO')).toBe(r.lastIndexOf('PROMOÇÃO'))
    expect(r).toContain('"sugestao_operador":"escreva PROMOÇÃO"')
  })
})
