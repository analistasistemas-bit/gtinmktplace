import { describe, it, expect } from 'vitest';
import { parseTrends } from '../trends';

describe('parseTrends', () => {
  it('extrai keyword e ignora lixo', () => {
    expect(parseTrends([{ keyword: ' fita cetim ', url: 'x' }, { url: 'y' }, null, { keyword: 3 }])).toEqual(['fita cetim']);
    expect(parseTrends({ error: 'x' })).toEqual([]);
  });
});
