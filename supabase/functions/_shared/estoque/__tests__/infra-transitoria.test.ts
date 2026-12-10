import { describe, it, expect, vi } from 'vitest';
import { comRetryInfra, erroDeInfra, resumirErro } from '../infra-transitoria.ts';
import { resolverOrigemEstoque } from '../kit.ts';

// Corpo real (encurtado) do incidente de 2026-12-10: Cloudflare no lugar do JSON do PostgREST.
const HTML_CLOUDFLARE = `<!doctype html>
<!--[if lt IE 7]> <html class="no-js ie6 oldie" lang="en-US"> <![endif]-->
<html class="no-js" lang="en-US">
    <head>
        <title>DNS resolution error | txvncrgkoynoxwopfkbp.supabase.co | Cloudflare</title>
        <meta charset="UTF-8" />
    </head>
    <body><h1>Error 1001</h1></body>
</html>`;

const semEspera = { esperar: () => Promise.resolve(), aleatorio: () => 0.5 };

describe('erroDeInfra', () => {
  it('reconhece a página HTML do Cloudflare', () => {
    expect(erroDeInfra({ message: HTML_CLOUDFLARE })).toBe(true);
  });
  it('reconhece falha de rede e status de gateway', () => {
    expect(erroDeInfra({ message: 'TypeError: fetch failed' })).toBe(true);
    expect(erroDeInfra({ message: '' }, 530)).toBe(true);
    expect(erroDeInfra({ message: '' }, 503)).toBe(true);
  });
  it('NÃO trata erro de negócio/SQL como infra', () => {
    expect(erroDeInfra({ message: 'permission denied for table variacoes', code: '42501' })).toBe(false);
    expect(erroDeInfra({ message: 'canonica_trocou' }, 400)).toBe(false);
    expect(erroDeInfra(null)).toBe(false);
  });
});

describe('comRetryInfra', () => {
  it('sucesso na 1ª tentativa não repete nem espera', async () => {
    const f = vi.fn().mockResolvedValue({ data: 1, error: null });
    const esperar = vi.fn();
    expect(await comRetryInfra(f, { ...semEspera, esperar })).toEqual({ data: 1, error: null });
    expect(f).toHaveBeenCalledTimes(1);
    expect(esperar).not.toHaveBeenCalled();
  });

  it('repete após falha de infra e devolve o sucesso', async () => {
    const f = vi.fn()
      .mockResolvedValueOnce({ data: null, error: { message: HTML_CLOUDFLARE } })
      .mockResolvedValueOnce({ data: 'ok', error: null });
    expect((await comRetryInfra(f, semEspera)).data).toBe('ok');
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('desiste após 3 tentativas e devolve o último erro, com backoff exponencial', async () => {
    const f = vi.fn().mockResolvedValue({ data: null, error: { message: HTML_CLOUDFLARE } });
    const esperar = vi.fn().mockResolvedValue(undefined);
    const r = await comRetryInfra(f, { esperar, aleatorio: () => 0.5, baseMs: 300 });
    expect(f).toHaveBeenCalledTimes(3);
    expect(r.error?.message).toBe(HTML_CLOUDFLARE);
    expect(esperar.mock.calls.map((c) => c[0])).toEqual([300, 900]);
  });

  it('erro de negócio volta na hora, sem repetir', async () => {
    const f = vi.fn().mockResolvedValue({ data: null, error: { message: 'permission denied', code: '42501' } });
    await comRetryInfra(f, semEspera);
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe('resumirErro', () => {
  it('transforma a página HTML em uma linha curta com o título', () => {
    const r = resumirErro(HTML_CLOUDFLARE);
    expect(r).toBe('Supabase/Cloudflare indisponível (DNS resolution error | txvncrgkoynoxwopfkbp.supabase.co | Cloudflare)');
    expect(r).not.toContain('<');
    expect(r).not.toContain('\n');
  });
  it('HTML sem <title> ainda vira uma linha', () => {
    expect(resumirErro('<html><body>oops</body></html>')).toBe('Supabase/Cloudflare indisponível (resposta HTML inesperada)');
  });
  it('corta texto longo e preserva texto curto', () => {
    expect(resumirErro('x'.repeat(1000)).length).toBeLessThanOrEqual(301);
    expect(resumirErro('duplicate key value')).toBe('duplicate key value');
    expect(resumirErro(null)).toBe('');
  });
});

describe('resolverOrigemEstoque com falha de infra', () => {
  /** `variacoes` falha com a página do Cloudflare nas primeiras `falhasAntes` chamadas. */
  function adminQueFalhaAntes(falhasAntes: number) {
    let chamadas = 0;
    const q = {
      select: () => q, eq: () => q, order: () => q, limit: () => q,
      maybeSingle: () => {
        chamadas++;
        return Promise.resolve(chamadas <= falhasAntes
          ? { data: null, error: { message: HTML_CLOUDFLARE }, status: 530 }
          : { data: { familias: { codigo_pai: 'P', kit_base_codigo_pai: null, kit_multiplicador: null } }, error: null });
      },
    };
    return { admin: { from: () => q } as never, chamadas: () => chamadas };
  }

  it('recupera quando a 2ª tentativa passa (o caso do incidente)', async () => {
    vi.useFakeTimers();
    try {
      const { admin, chamadas } = adminQueFalhaAntes(1);
      const p = resolverOrigemEstoque(admin, 'org', '03073220');
      await vi.runAllTimersAsync();
      const r = await p;
      expect(r.erro).toBeUndefined();
      expect(r.codigoCanonico).toBe('03073220');
      expect(chamadas()).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('se persistir, devolve erro CURTO (sem HTML) e continua sem baixar', async () => {
    vi.useFakeTimers();
    try {
      const { admin, chamadas } = adminQueFalhaAntes(99);
      const p = resolverOrigemEstoque(admin, 'org', '03073220');
      await vi.runAllTimersAsync();
      const r = await p;
      expect(chamadas()).toBe(3);
      expect(r.erro).toBe(
        'falha ao resolver origem de estoque: Supabase/Cloudflare indisponível '
        + '(DNS resolution error | txvncrgkoynoxwopfkbp.supabase.co | Cloudflare)',
      );
      expect(r.erro).not.toContain('<');
    } finally {
      vi.useRealTimers();
    }
  });
});
