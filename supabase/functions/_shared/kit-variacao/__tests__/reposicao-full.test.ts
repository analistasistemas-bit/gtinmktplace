// ADR-0223: kit com peça no Mercado Envios Full não abre transferência de reposição (guardar nem repor).
import { describe, it, expect } from 'vitest';
import { executarReposicao, type DepsReposicao, type FotoKit, type KitFoto, type SkuFoto } from '../reposicao.ts';

const sku = (codigo: string, saldo: number, estado: SkuFoto['estado'] = 'guardado'): SkuFoto =>
  ({ codigo, saldo, estado, versao: 1, pendente: false });
const combo = (codigo: string, saldo: number, cores: string[]) =>
  ({ codigo, saldo, publicado: true, pendente: false, componentes: cores.map((c) => ({ codigo: c, quantidade: 1 })) });
const kit = (skus: KitFoto['skus']): KitFoto => ({ id: 'K1', meta: 3, reposicaoAuto: true, soEmKit: true, skus });

function cenario(foto: FotoKit, full: string[]) {
  const chamadas: string[] = [];
  const consultas: string[][] = [];
  const deps: DepsReposicao = {
    foto: async () => structuredClone(foto),
    sobra: async () => ({ ok: true }),
    async guardar(codigos) { chamadas.push(`guardar ${codigos.join(',')}`); return { ok: true, transferenciaId: 'TG' }; },
    async repor(kitId) { chamadas.push(`repor ${kitId}`); return { ok: true, transferenciaId: 'TR' }; },
    async enfileirarSaga(id) { chamadas.push(`saga ${id}`); },
    reativar: async () => 'reativado',
    esquecerPausa: async () => {},
    avisar: async () => {},
    registrarAviso: async () => {},
    concluirAviso: async () => {},
    async comFull(codigos) { consultas.push([...codigos].sort()); return codigos.filter((c) => full.includes(c)); },
  };
  return { deps, chamadas, consultas };
}

describe('executarReposicao com peça Full', () => {
  it('reposição: item Full não guarda nem repõe', async () => {
    // Repor: KPB abaixo da meta, P e B guardados. B no Full → nada de transferência e sem retentativa infinita.
    const repor = cenario({ kits: [kit([combo('KPB', 2, ['P', 'B'])])], skus: [sku('P', 5), sku('B', 5)], pausas: [], avisos: [] }, ['B']);
    expect(await executarReposicao(repor.deps, 'K1')).toEqual({ retentar: false });
    expect(repor.chamadas).toEqual([]);
    expect(repor.consultas).toEqual([['B', 'KPB', 'P']]);

    // Guardar: B em Sobra volta a Guardado com o parceiro P; P no Full → não guarda.
    const guardar = cenario({ kits: [kit([combo('KPB', 0, ['P', 'B'])])], skus: [sku('P', 2), sku('B', 2, 'sobra')], pausas: [], avisos: [] }, ['P']);
    expect(await executarReposicao(guardar.deps, 'K1')).toEqual({ retentar: false });
    expect(guardar.chamadas).toEqual([]);

    // Sem Full: segue como hoje.
    const normal = cenario({ kits: [kit([combo('KPB', 2, ['P', 'B'])])], skus: [sku('P', 5), sku('B', 5)], pausas: [], avisos: [] }, []);
    await executarReposicao(normal.deps, 'K1');
    expect(normal.chamadas).toEqual(['repor K1', 'saga TR']);
  });
});
