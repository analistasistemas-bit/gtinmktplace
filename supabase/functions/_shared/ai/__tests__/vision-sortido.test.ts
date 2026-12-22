import { describe, expect, it, vi } from 'vitest';

vi.mock('../client.ts', () => ({ openrouterClient: vi.fn() }));
import { interpretarCorVision, promptVision } from '../vision';

describe('Vision: opção Sortido condicionada à planilha', () => {
  it('prompt padrão não oferece Sortido; o condicionado oferece na lista e na regra', () => {
    expect(promptVision(false)).not.toContain('Sortido');
    expect(promptVision(true)).toContain('Verde Neon, Sortido, Outra]');
    expect(promptVision(true)).toContain('4. Se a foto mostra um pacote');
    expect(promptVision(true)).toContain('5. Não explique');
  });
  it('Sortido só vale quando oferecido', () => {
    expect(interpretarCorVision(' Sortido ', true)).toBe('Sortido');
    expect(interpretarCorVision('Sortido', false)).toBe('Outra');
    expect(interpretarCorVision('Dourado', true)).toBe('Dourado');
    expect(interpretarCorVision('Furta-cor', true)).toBe('Outra');
  });
});
