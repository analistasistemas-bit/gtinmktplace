import { describe, expect, it, vi } from 'vitest';
import { lerPrecoBaseVivo, precoBaseDoItem } from '../preco-base-vivo.ts';

describe('precoBaseDoItem', () => {
  it('em promoção (original_price > price) devolve o preço de tabela', () => {
    expect(precoBaseDoItem({ price: 64, original_price: 69.9 })).toBe(69.9);
  });
  it('sem promoção (original_price nulo) devolve o price', () => {
    expect(precoBaseDoItem({ price: 69.9, original_price: null })).toBe(69.9);
  });
  it('sem preço utilizável devolve null', () => {
    expect(precoBaseDoItem({ price: null, original_price: null })).toBeNull();
    expect(precoBaseDoItem({ price: 0 })).toBeNull();
  });
});

const resposta = (linhas: unknown[], ok = true) =>
  vi.fn(async () => ({ ok, status: ok ? 200 : 500, json: async () => linhas }) as unknown as Response);

describe('lerPrecoBaseVivo', () => {
  it('usa o menor preço base entre os itens ativos lidos', async () => {
    const f = resposta([
      { status_code: 200, body: { id: 'MLB1', price: 64, original_price: 69.9, status: 'active' } },
      { status_code: 200, body: { id: 'MLB2', price: 69.9, original_price: null, status: 'active' } },
    ]);
    expect(await lerPrecoBaseVivo('tok', ['MLB1', 'MLB2'], f as unknown as typeof fetch)).toBe(69.9);
  });
  it('ignora item encerrado e item que não respondeu 200', async () => {
    const f = resposta([
      { status_code: 200, body: { id: 'MLB1', price: 10, original_price: null, status: 'closed' } },
      { status_code: 404 },
      { status_code: 200, body: { id: 'MLB3', price: 69.9, original_price: null, status: 'paused' } },
    ]);
    expect(await lerPrecoBaseVivo('tok', ['MLB1', 'MLB2', 'MLB3'], f as unknown as typeof fetch)).toBe(69.9);
  });
  it('fail-closed: HTTP de erro, sem ids ou nada legível → null (nunca um preço inventado)', async () => {
    expect(await lerPrecoBaseVivo('tok', ['MLB1'], resposta([], false) as unknown as typeof fetch)).toBeNull();
    expect(await lerPrecoBaseVivo('tok', [], resposta([]) as unknown as typeof fetch)).toBeNull();
    expect(await lerPrecoBaseVivo('tok', ['MLB1'], resposta([{ status_code: 404 }]) as unknown as typeof fetch)).toBeNull();
  });
  it('rede caindo → null', async () => {
    const f = vi.fn(async () => { throw new Error('rede'); });
    expect(await lerPrecoBaseVivo('tok', ['MLB1'], f as unknown as typeof fetch)).toBeNull();
  });
});

describe('lerPrecoBaseVivo em blocos (ADR-0129 adendo 18/12)', () => {
  const ids = Array.from({ length: 25 }, (_, i) => `MLB${i + 1}`);
  const porUrl = (falharBloco2 = false) => vi.fn(async (url: string) => {
    const pedidos = decodeURIComponent(String(url)).match(/MLB\d+/g) ?? [];
    const segundo = pedidos.includes('MLB25');
    if (falharBloco2 && segundo) return { ok: false, status: 500, json: async () => [] } as unknown as Response;
    // O mais barato (50) está no 2º bloco: ler só 20 ids o perderia.
    const linhas = pedidos.map((id) => ({ status_code: 200, body: { id, price: id === 'MLB25' ? 50 : 60, status: 'active' } }));
    return { ok: true, status: 200, json: async () => linhas } as unknown as Response;
  });
  it('lê todos os ids, 20 por requisição, e devolve o menor', async () => {
    const f = porUrl();
    expect(await lerPrecoBaseVivo('tok', ids, f as unknown as typeof fetch)).toBe(50);
    expect(f).toHaveBeenCalledTimes(2);
  });
  it('fail-closed: qualquer bloco com erro → null', async () => {
    expect(await lerPrecoBaseVivo('tok', ids, porUrl(true) as unknown as typeof fetch)).toBeNull();
  });
});

it('Codex r1 #4: item com erro do ML dentro de um 200 → null (pode ser a irmã mais barata); 404 é ignorado', async () => {
  const f = resposta([
    { status_code: 200, body: { id: 'MLB1', price: 70, status: 'active' } },
    { status_code: 500 },
  ]);
  expect(await lerPrecoBaseVivo('tok', ['MLB1', 'MLB2'], f as unknown as typeof fetch)).toBeNull();
});

it('Codex r2 #4: bloco incompleto (irmã omitida ou 200 sem corpo) → null', async () => {
  const omitida = resposta([{ status_code: 200, body: { id: 'MLB1', price: 70, status: 'active' } }]);
  expect(await lerPrecoBaseVivo('tok', ['MLB1', 'MLB2'], omitida as unknown as typeof fetch)).toBeNull();
  const semCorpo = resposta([{ status_code: 200, body: { id: 'MLB1', price: 70, status: 'active' } }, { status_code: 200 }]);
  expect(await lerPrecoBaseVivo('tok', ['MLB1', 'MLB2'], semCorpo as unknown as typeof fetch)).toBeNull();
});

it('Codex r3 #5: linha de outro id na posição, ou irmã aberta sem preço → null', async () => {
  const trocada = resposta([
    { status_code: 200, body: { id: 'MLB1', price: 89, status: 'active' } },
    { status_code: 200, body: { id: 'MLB1', price: 89, status: 'active' } },
  ]);
  expect(await lerPrecoBaseVivo('tok', ['MLB1', 'MLB2'], trocada as unknown as typeof fetch)).toBeNull();
  const semPreco = resposta([
    { status_code: 200, body: { id: 'MLB1', price: 89, status: 'active' } },
    { status_code: 200, body: { id: 'MLB2', status: 'active' } },
  ]);
  expect(await lerPrecoBaseVivo('tok', ['MLB1', 'MLB2'], semPreco as unknown as typeof fetch)).toBeNull();
});
