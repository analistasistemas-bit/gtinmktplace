import { describe, it, expect } from 'vitest';
import { tratarLogisticaDaBaixa } from '../baixa-logistica.ts';

// ADR-0223: logística desconhecida vira obrigação durável; sem ela gravada, o QStash precisa repetir.
describe('tratarLogisticaDaBaixa', () => {
  it('aguardando logística grava a obrigação', async () => {
    let gravou = 0;
    await tratarLogisticaDaBaixa({ aguardandoLogistica: true }, () => { gravou++; return Promise.resolve(); });
    expect(gravou).toBe(1);
  });

  it('logística conhecida não grava nada', async () => {
    let gravou = 0;
    await tratarLogisticaDaBaixa({ aguardandoLogistica: false }, () => { gravou++; return Promise.resolve(); });
    expect(gravou).toBe(0);
  });

  it('falha ao gravar obrigação propaga (502 no handler)', async () => {
    await expect(tratarLogisticaDaBaixa({ aguardandoLogistica: true }, () => Promise.reject(new Error('banco fora'))))
      .rejects.toThrow('banco fora');
  });
});
