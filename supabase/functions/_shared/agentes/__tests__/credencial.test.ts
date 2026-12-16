import { describe, expect, it, vi } from 'vitest';
import {
  extrairChave, gerarChave, hashChave, type LinhaConexao, PERMISSOES, PERMISSOES_PADRAO, permissoesDaLinha, permissoesEfetivas,
  situacaoDaConexao,
} from '../credencial.ts';

const FORMATO = /^pai_[0-9a-f]{8}_[A-Za-z0-9_-]{43}$/;
const req = (auth?: string) => new Request('https://x.test', { headers: auth ? { Authorization: auth } : {} });

describe('gerarChave', () => {
  it('casa o formato; prefixo = 8 hex; hash = sha256 da chave; duas gerações diferem', async () => {
    const a = await gerarChave();
    const b = await gerarChave();
    expect(a.chave).toMatch(FORMATO);
    expect(a.prefixo).toBe(a.chave.slice(4, 12));
    expect(a.hash).toBe(await hashChave(a.chave));
    expect(a.chave).not.toBe(b.chave);
    expect(a.hash).not.toBe(b.hash);
  });
});

describe('hashChave', () => {
  it('SHA-256 em hex', async () => {
    expect(await hashChave('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

describe('extrairChave', () => {
  it('devolve a chave de um Bearer válido', async () => {
    const { chave } = await gerarChave();
    expect(extrairChave(req(`Bearer ${chave}`))).toBe(chave);
  });

  it('aceita o formato de cada cliente: Bearer em qualquer caixa, chave sozinha, espaços nas bordas (Emenda 1)', async () => {
    const { chave } = await gerarChave();
    expect(extrairChave(req(chave))).toBe(chave);
    expect(extrairChave(req(`bearer ${chave}`))).toBe(chave);
    expect(extrairChave(req(`BEARER  ${chave}`))).toBe(chave);
    expect(extrairChave(req(`  Bearer ${chave}  `))).toBe(chave);
  });

  it('null sem header, com JWT, com 1 caractere a menos, Bearer duplicado ou outro esquema', async () => {
    const { chave } = await gerarChave();
    expect(extrairChave(req())).toBeNull();
    expect(extrairChave(req('Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.c2ln'))).toBeNull();
    expect(extrairChave(req('eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.c2ln'))).toBeNull();
    expect(extrairChave(req(`Bearer ${chave.slice(0, -1)}`))).toBeNull();
    expect(extrairChave(req(`Bearer ${chave}x`))).toBeNull();
    expect(extrairChave(req(`Bearer Bearer ${chave}`))).toBeNull();
    expect(extrairChave(req(`Basic ${chave}`))).toBeNull();
    expect(extrairChave(req(`Bearer ${chave} ${chave}`))).toBeNull();
  });
});

describe('situacaoDaConexao', () => {
  const agora = new Date('2026-11-22T12:00:00.000Z');
  const base: LinhaConexao = {
    id: 'c1', org_id: 'o1', expira_em: '2026-12-22T12:00:00.000Z', revogada_em: null, permissoes: ['margens'], criada_por: 'u1',
  };

  it('ok, revogada, expirada (expira exatamente agora = expirada)', () => {
    expect(situacaoDaConexao(base, agora)).toBe('ok');
    expect(situacaoDaConexao({ ...base, revogada_em: '2026-11-21T00:00:00Z' }, agora)).toBe('revogada');
    expect(situacaoDaConexao({ ...base, expira_em: agora.toISOString() }, agora)).toBe('expirada');
    expect(situacaoDaConexao({ ...base, expira_em: '2026-11-22T11:59:59.999Z' }, agora)).toBe('expirada');
  });

  it('sem validade (expira_em nulo) vale até revogar (Emenda 1)', () => {
    expect(situacaoDaConexao({ ...base, expira_em: null }, agora)).toBe('ok');
    expect(situacaoDaConexao({ ...base, expira_em: null }, new Date('2099-01-01T00:00:00Z'))).toBe('ok');
    expect(situacaoDaConexao({ ...base, expira_em: null, revogada_em: '2026-11-21T00:00:00Z' }, agora)).toBe('revogada');
  });

  it('fecha em dado inválido', () => {
    expect(situacaoDaConexao({ ...base, expira_em: 'lixo' }, agora)).toBe('expirada');
    expect(situacaoDaConexao({ ...base, expira_em: '' }, agora)).toBe('expirada');
    expect(situacaoDaConexao({ ...base, expira_em: undefined as unknown as null }, agora)).toBe('expirada');
    expect(situacaoDaConexao(base, new Date('lixo'))).toBe('expirada');
    expect(situacaoDaConexao({ ...base, revogada_em: 'lixo' }, agora)).toBe('revogada');
    expect(situacaoDaConexao({ ...base, revogada_em: '' }, agora)).toBe('revogada');
  });
});

describe('permissoesDaLinha', () => {
  it('não-lista → nenhuma permissão', () => {
    expect(permissoesDaLinha(null)).toEqual([]);
    expect(permissoesDaLinha(undefined)).toEqual([]);
    expect(permissoesDaLinha('margens')).toEqual([]);
    expect(permissoesDaLinha({})).toEqual([]);
  });

  it('valor desconhecido, não-string ou lista vazia → nenhuma (Emenda 6); repetidos válidos deduplicados', () => {
    expect(permissoesDaLinha(['vendas', 'margens', 'margens'])).toEqual(['vendas', 'margens']);
    expect(permissoesDaLinha(['vendas', 'valor_desconhecido'])).toEqual([]);
    expect(permissoesDaLinha(['catalogo', 'valor_desconhecido'])).toEqual([]);
    expect(permissoesDaLinha(['catalogo', 'margens', null, 1])).toEqual([]);
    expect(permissoesDaLinha([])).toEqual([]);
    expect(permissoesDaLinha(['margens', 'margens', 'catalogo'])).toEqual(['margens', 'catalogo']);
  });
});

describe('permissões aceitas × padrão (Emenda 7)', () => {
  it('aceita as seis (Emenda 9); o padrão nunca inclui vendas, ads, pedir_preco nem estoque_leitura', () => {
    expect(PERMISSOES).toEqual(['margens', 'catalogo', 'vendas', 'ads', 'pedir_preco', 'estoque_leitura']);
    expect(PERMISSOES_PADRAO).toEqual(['margens', 'catalogo']);
  });
});

describe('permissão estoque_leitura (Emenda 9)', () => {
  it('permissoesDaLinha aceita estoque_leitura', () => {
    expect(permissoesDaLinha(['estoque_leitura'])).toEqual(['estoque_leitura']);
  });
  it('criador rebaixado tira estoque_leitura; margens segue', async () => {
    expect(await permissoesEfetivas(['estoque_leitura', 'margens'], async () => false)).toEqual(['margens']);
  });
});

describe('permissão ads (Emenda 8)', () => {
  it('permissoesDaLinha aceita ads', () => {
    expect(permissoesDaLinha(['ads'])).toEqual(['ads']);
  });
  it('criador rebaixado tira ads (como vendas); margens segue', async () => {
    expect(await permissoesEfetivas(['margens', 'ads'], async () => false)).toEqual(['margens']);
  });
  it('sem vendas nem ads na lista: não consulta o criador', async () => {
    const spy = vi.fn(async () => true);
    expect(await permissoesEfetivas(['margens', 'catalogo'], spy)).toEqual(['margens', 'catalogo']);
    expect(spy).not.toHaveBeenCalled();
  });
  it('verificação que lança tira ads e vendas', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await permissoesEfetivas(['ads', 'vendas'], async () => { throw 0; })).toEqual([]);
    warn.mockRestore();
  });
});

describe('permissão pedir_preco (ADR-0214)', () => {
  it('permissoesDaLinha aceita pedir_preco', () => {
    expect(permissoesDaLinha(['pedir_preco'])).toEqual(['pedir_preco']);
  });
  it('criador rebaixado tira pedir_preco (como vendas e ads); margens segue', async () => {
    expect(await permissoesEfetivas(['margens', 'pedir_preco'], async () => false)).toEqual(['margens']);
  });
  it('criador admin ativo mantém pedir_preco', async () => {
    expect(await permissoesEfetivas(['margens', 'pedir_preco'], async () => true)).toEqual(['margens', 'pedir_preco']);
  });
});
