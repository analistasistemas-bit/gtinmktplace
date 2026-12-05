import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  adicionarAConfirmar, apagarPedidoIncerto, apagarPedidosListados, guardarPedidoIncerto, lerAConfirmar, lerPedidosIncertos, removerAConfirmar,
  type PedidoIncerto,
} from '../pendencias';

const reg = (extra: Partial<PedidoIncerto> = {}): PedidoIncerto =>
  ({ pedido_id: 'p1', cores: ['Preto'], missoes: [1], correcao: null, correcao_de: null, em: Date.now(), ...extra });

beforeEach(() => { sessionStorage.clear(); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('confirmações pendentes', () => {
  it('adiciona sem repetir, lê e remove; por anúncio', () => {
    adicionarAConfirmar('MLB1', 'a'); adicionarAConfirmar('MLB1', 'a'); adicionarAConfirmar('MLB1', 'b');
    adicionarAConfirmar('MLB2', 'c');
    expect(lerAConfirmar('MLB1')).toEqual(['a', 'b']);
    removerAConfirmar('MLB1', 'a');
    expect(lerAConfirmar('MLB1')).toEqual(['b']);
    expect(lerAConfirmar('MLB2')).toEqual(['c']);
    removerAConfirmar('MLB1', 'b');
    expect(sessionStorage.getItem('galeria:exibir:MLB1')).toBeNull();
  });

  it('JSON corrompido ou storage indisponível → vazio, sem lançar', () => {
    sessionStorage.setItem('galeria:exibir:MLB1', '{x');
    expect(lerAConfirmar('MLB1')).toEqual([]);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('bloqueado'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('bloqueado'); });
    expect(() => adicionarAConfirmar('MLB1', 'a')).not.toThrow();
    expect(lerAConfirmar('MLB1')).toEqual([]);
  });
});

describe('pedidos incertos', () => {
  it('guardar substitui o mesmo pedido_id; apagar tira só ele', () => {
    guardarPedidoIncerto('MLB1', reg());
    guardarPedidoIncerto('MLB1', reg({ correcao: 'tampa' }));
    guardarPedidoIncerto('MLB1', reg({ pedido_id: 'p2', missoes: [2] }));
    expect(lerPedidosIncertos('MLB1').map((r) => [r.pedido_id, r.correcao])).toEqual([['p1', 'tampa'], ['p2', null]]);
    apagarPedidoIncerto('MLB1', 'p1');
    expect(lerPedidosIncertos('MLB1').map((r) => r.pedido_id)).toEqual(['p2']);
    expect(lerPedidosIncertos('MLB2')).toEqual([]);
  });

  it('expira em 15 min e regrava sem o expirado', () => {
    const agora = Date.now();
    guardarPedidoIncerto('MLB1', reg({ em: agora - 15 * 60_000 - 1 }));
    guardarPedidoIncerto('MLB1', reg({ pedido_id: 'p2', em: agora - 14 * 60_000 }));
    expect(lerPedidosIncertos('MLB1').map((r) => r.pedido_id)).toEqual(['p2']);
    expect(JSON.parse(sessionStorage.getItem('galeria:pedido-incerto:MLB1')!)).toHaveLength(1);
  });

  it('apagarPedidosListados tira os que o listar trouxe', () => {
    guardarPedidoIncerto('MLB1', reg());
    guardarPedidoIncerto('MLB1', reg({ pedido_id: 'p2' }));
    apagarPedidosListados('MLB1', ['p2', 'outro']);
    expect(lerPedidosIncertos('MLB1').map((r) => r.pedido_id)).toEqual(['p1']);
  });

  it('registro malformado é descartado; JSON corrompido → vazio', () => {
    sessionStorage.setItem('galeria:pedido-incerto:MLB1', JSON.stringify([{ pedido_id: 1 }, reg()]));
    expect(lerPedidosIncertos('MLB1').map((r) => r.pedido_id)).toEqual(['p1']);
    sessionStorage.setItem('galeria:pedido-incerto:MLB1', 'nao json');
    expect(lerPedidosIncertos('MLB1')).toEqual([]);
  });
});
