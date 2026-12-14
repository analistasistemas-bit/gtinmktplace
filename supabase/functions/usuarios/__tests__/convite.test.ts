import { describe, it, expect, vi } from 'vitest';
import { convitesPendentes, reenviarConvite } from '../convite.ts';

const ID = '22222222-2222-4222-8222-222222222222';
const pendente = { email: 'erika@x.com', invited_at: '2026-12-14T13:25:19Z', email_confirmed_at: null };
const aceito = { email: 'lucas@x.com', invited_at: '2026-12-01T10:00:00Z', email_confirmed_at: '2026-12-14T13:42:33Z' };
const semConvite = { email: 'diego@x.com', invited_at: null, email_confirmed_at: null };

describe('convitesPendentes', () => {
  it('devolve só convidados com e-mail ainda não confirmado', async () => {
    const usuarios: Record<string, unknown> = { a: pendente, b: aceito, c: null, d: semConvite };
    const r = await convitesPendentes({
      idsDaOrg: vi.fn().mockResolvedValue(['a', 'b', 'c', 'd']),
      lerUsuarioAuth: vi.fn(async (id: string) => usuarios[id] as never),
    });
    expect(r).toEqual({ status: 200, body: { ids: ['a'] } });
  });
});

describe('reenviarConvite', () => {
  const base = (over = {}) => ({
    id: ID as unknown,
    agora: Date.parse('2026-12-14T14:00:00Z'),
    perfilDaOrg: vi.fn().mockResolvedValue({ is_active: true }),
    lerUsuarioAuth: vi.fn().mockResolvedValue(pendente),
    convidar: vi.fn().mockResolvedValue(null),
    ...over,
  });

  it('400 id inválido, sem convidar', async () => {
    const d = base({ id: 'x' });
    expect((await reenviarConvite(d)).status).toBe(400);
    expect(d.convidar).not.toHaveBeenCalled();
  });
  it('404 quando o perfil não é da org do chamador', async () => {
    const d = base({ perfilDaOrg: vi.fn().mockResolvedValue(null) });
    expect((await reenviarConvite(d)).status).toBe(404);
    expect(d.convidar).not.toHaveBeenCalled();
  });
  it('409 para usuário inativo', async () => {
    const d = base({ perfilDaOrg: vi.fn().mockResolvedValue({ is_active: false }) });
    expect((await reenviarConvite(d)).status).toBe(409);
    expect(d.convidar).not.toHaveBeenCalled();
  });
  it('409 quando já aceitou o convite', async () => {
    const d = base({ lerUsuarioAuth: vi.fn().mockResolvedValue(aceito) });
    expect(await reenviarConvite(d)).toEqual({ status: 409, body: { error: 'Esse usuário não tem convite pendente.' } });
    expect(d.convidar).not.toHaveBeenCalled();
  });
  it('409 para conta que nunca foi convidada', async () => {
    const d = base({ lerUsuarioAuth: vi.fn().mockResolvedValue(semConvite) });
    expect((await reenviarConvite(d)).status).toBe(409);
    expect(d.convidar).not.toHaveBeenCalled();
  });
  it('reenvia para o e-mail do usuário auth (não do corpo da requisição)', async () => {
    const d = base();
    expect(await reenviarConvite(d)).toEqual({ status: 200, body: { ok: true } });
    expect(d.convidar).toHaveBeenCalledWith('erika@x.com');
  });
  it('429 se o último envio foi há menos de 1 minuto', async () => {
    const d = base({ agora: Date.parse('2026-12-14T13:25:50Z') });
    expect((await reenviarConvite(d)).status).toBe(429);
    expect(d.convidar).not.toHaveBeenCalled();
  });
  it('erro do Auth vira 400 com a mensagem', async () => {
    const d = base({ convidar: vi.fn().mockResolvedValue('rate limit') });
    expect(await reenviarConvite(d)).toEqual({ status: 400, body: { error: 'rate limit' } });
  });
});
