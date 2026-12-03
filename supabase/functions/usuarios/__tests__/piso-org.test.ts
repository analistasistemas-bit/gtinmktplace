import { describe, it, expect, vi } from 'vitest';
import { executarPisoOrg } from '../piso-org.ts';

const ORG = '11111111-1111-4111-8111-111111111111';
const base = (over = {}) => ({
  ehSuperAdmin: true, orgAlvo: ORG, modo: 'preco_venda' as unknown,
  gravar: vi.fn().mockResolvedValue(null),
  auditar: vi.fn().mockResolvedValue(null),
  ressincronizar: vi.fn().mockResolvedValue(undefined),
  ...over,
});

describe('executarPisoOrg (ADR-0212)', () => {
  it('403 para quem não é super-admin, sem gravar', async () => {
    const d = base({ ehSuperAdmin: false });
    expect((await executarPisoOrg(d)).status).toBe(403);
    expect(d.gravar).not.toHaveBeenCalled();
  });
  it('400 org_id inválido ou modo fora da lista, sem gravar', async () => {
    const d = base({ modo: 'qualquer' });
    expect((await executarPisoOrg(base({ orgAlvo: 'x' }))).status).toBe(400);
    expect((await executarPisoOrg(d)).status).toBe(400);
    expect(d.gravar).not.toHaveBeenCalled();
  });
  it('grava, audita intent/success e ressincroniza as promoções da org', async () => {
    const d = base();
    expect(await executarPisoOrg(d)).toEqual({ status: 200, body: { ok: true, ressincronizacao: true } });
    expect(d.gravar).toHaveBeenCalledWith(ORG, 'preco_venda');
    expect(d.auditar.mock.calls.map((c) => c[1])).toEqual(['intent', 'success']);
    expect(d.ressincronizar).toHaveBeenCalledWith(ORG);
  });
  it('erro do banco → 400, audita failure e não ressincroniza', async () => {
    const d = base({ gravar: vi.fn().mockResolvedValue('boom') });
    expect(await executarPisoOrg(d)).toEqual({ status: 400, body: { error: 'boom' } });
    expect(d.auditar.mock.calls.map((c) => c[1])).toEqual(['intent', 'failure']);
    expect(d.ressincronizar).not.toHaveBeenCalled();
  });
  it('falha da auditoria de intent → 500 sem gravar', async () => {
    const d = base({ auditar: vi.fn().mockResolvedValue('x') });
    expect((await executarPisoOrg(d)).status).toBe(500);
    expect(d.gravar).not.toHaveBeenCalled();
  });
  it('falha da auditoria final depois de gravar ainda ressincroniza (projeções nunca ficam na régua antiga)', async () => {
    const auditar = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce('x');
    const d = base({ auditar });
    expect((await executarPisoOrg(d)).status).toBe(500);
    expect(d.ressincronizar).toHaveBeenCalledWith(ORG);
  });
  it('falha ao enfileirar a ressincronização não desfaz a gravação: 200 com ressincronizacao false', async () => {
    const d = base({ ressincronizar: vi.fn().mockRejectedValue(new Error('qstash')) });
    expect(await executarPisoOrg(d)).toEqual({ status: 200, body: { ok: true, ressincronizacao: false } });
  });
});
