import { describe, it, expect } from 'vitest';
import { gravarMessageIds } from '../gravar-message-ids';

describe('gravarMessageIds', () => {
  it('grava todos, no máximo 10 ao mesmo tempo (171 sequenciais estouravam os 150 s da edge)', async () => {
    let emVoo = 0;
    let pico = 0;
    const gravados = new Map<string, string>();
    const gravar = async (id: string, msg: string) => {
      emVoo++; pico = Math.max(pico, emVoo);
      await new Promise((r) => setTimeout(r, 1));
      gravados.set(id, msg); emVoo--;
    };
    const pares = Array.from({ length: 171 }, (_, i) => ({ id: `f${i}`, messageId: `m${i}` }));
    await gravarMessageIds(pares, gravar);
    expect(gravados.size).toBe(171);
    expect(gravados.get('f170')).toBe('m170');
    expect(pico).toBeLessThanOrEqual(10);
    expect(pico).toBeGreaterThan(1);
  });

  it('falha numa gravação não derruba as outras nem lança (campo só de diagnóstico; a mensagem já está na fila)', async () => {
    const gravados: string[] = [];
    const gravar = async (id: string) => { if (id === 'f1') throw new Error('timeout'); gravados.push(id); };
    await expect(gravarMessageIds([{ id: 'f0', messageId: 'a' }, { id: 'f1', messageId: 'b' }, { id: 'f2', messageId: 'c' }], gravar))
      .resolves.toBeUndefined();
    expect(gravados.sort()).toEqual(['f0', 'f2']);
  });
});
