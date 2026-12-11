import { afterEach, describe, expect, it, vi } from 'vitest';
import { unzipSync } from 'fflate';
import { baixarImagem, baixarZip, nomeArquivo, nomeZip } from '../baixar';

const png = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
const jpg = new Uint8Array([255, 216, 255, 9]);

function simularRede(respostas: Record<string, { corpo: Uint8Array; tipo: string } | 'falha'>) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const r = respostas[url];
    if (!r || r === 'falha') return new Response(null, { status: 403 });
    return new Response(r.corpo, { headers: { 'content-type': r.tipo } });
  }));
}

/** Captura o arquivo que o navegador salvaria (nome + bytes). */
function capturarDownload() {
  const salvos: Array<{ nome: string; blob: Blob }> = [];
  const blobs = new Map<string, Blob>();
  vi.stubGlobal('URL', Object.assign(URL, {
    createObjectURL: vi.fn((b: Blob) => { const u = `blob:${blobs.size}`; blobs.set(u, b); return u; }),
    revokeObjectURL: vi.fn(),
  }));
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    // Safari/Firefox só baixam por âncora que está no documento.
    expect(document.body.contains(this)).toBe(true);
    salvos.push({ nome: this.download, blob: blobs.get(this.getAttribute('href')!)! });
  });
  return salvos;
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('nomeArquivo', () => {
  it('junta produto, cor e posição sem acento, espaço ou símbolo', () => {
    expect(nomeArquivo('Passamanaria Fita 10m / 4cm', 'Azul Royal', 'Tira-dúvida')).toBe('passamanaria-fita-10m-4cm_azul-royal_tira-duvida');
  });
  it('produto sem cor e título vazio ainda dão nome válido', () => {
    expect(nomeArquivo(null, '(produto único)', 'Capa')).toBe('imagem_produto-unico_capa');
  });
});

describe('nomeZip', () => {
  it('uma cor ou todas', () => {
    expect(nomeZip('Fita Cetim', 'Azul Royal')).toBe('fita-cetim_azul-royal');
    expect(nomeZip('Fita Cetim', null)).toBe('fita-cetim_todas-as-cores');
  });
});

describe('baixarImagem', () => {
  it('salva com a extensão do tipo real do arquivo', async () => {
    simularRede({ u1: { corpo: png, tipo: 'image/png' } });
    const salvos = capturarDownload();
    await baixarImagem('u1', 'fita_prata_capa');
    expect(salvos.map((s) => s.nome)).toEqual(['fita_prata_capa.png']);
    expect(new Uint8Array(await salvos[0].blob.arrayBuffer())).toEqual(png);
  });
  it('falha de rede lança e não salva nada', async () => {
    simularRede({ u1: 'falha' });
    const salvos = capturarDownload();
    await expect(baixarImagem('u1', 'x')).rejects.toThrow();
    expect(salvos).toEqual([]);
  });
});

describe('baixarZip', () => {
  it('um zip com todas as imagens, nomes repetidos ficam distintos', async () => {
    simularRede({ a: { corpo: png, tipo: 'image/png' }, b: { corpo: jpg, tipo: 'image/jpeg' }, c: { corpo: jpg, tipo: 'image/jpeg' } });
    const salvos = capturarDownload();
    const r = await baixarZip([{ url: 'a', nome: 'fita_prata_capa' }, { url: 'b', nome: 'fita_prata_uso' }, { url: 'c', nome: 'fita_prata_uso' }], 'fita_todas-as-cores');
    expect(r).toEqual({ salvas: 3, falharam: 0 });
    expect(salvos.map((s) => s.nome)).toEqual(['fita_todas-as-cores.zip']);
    const dentro = unzipSync(new Uint8Array(await salvos[0].blob.arrayBuffer()));
    expect(Object.keys(dentro).sort()).toEqual(['fita_prata_capa.png', 'fita_prata_uso-2.jpg', 'fita_prata_uso.jpg']);
    expect(dentro['fita_prata_capa.png']).toEqual(png);
  });
  it('com pasta: cada cor na sua pasta dentro do zip', async () => {
    simularRede({ a: { corpo: png, tipo: 'image/png' }, b: { corpo: jpg, tipo: 'image/jpeg' } });
    const salvos = capturarDownload();
    await baixarZip([{ url: 'a', nome: 'kit_coracao_capa', pasta: 'coracao' }, { url: 'b', nome: 'kit_circular_capa', pasta: 'circular' }], 'kit_todas-as-cores');
    expect(Object.keys(unzipSync(new Uint8Array(await salvos[0].blob.arrayBuffer()))).sort())
      .toEqual(['circular/kit_circular_capa.jpg', 'coracao/kit_coracao_capa.png']);
  });

  it('imagem que não baixou fica de fora e é contada', async () => {
    simularRede({ a: { corpo: png, tipo: 'image/png' }, b: 'falha' });
    const salvos = capturarDownload();
    expect(await baixarZip([{ url: 'a', nome: 'x_capa' }, { url: 'b', nome: 'x_uso' }], 'x')).toEqual({ salvas: 1, falharam: 1 });
    expect(Object.keys(unzipSync(new Uint8Array(await salvos[0].blob.arrayBuffer())))).toEqual(['x_capa.png']);
  });
  it('nenhuma baixou: lança, sem zip vazio', async () => {
    simularRede({ a: 'falha' });
    const salvos = capturarDownload();
    await expect(baixarZip([{ url: 'a', nome: 'x' }], 'x')).rejects.toThrow();
    expect(salvos).toEqual([]);
  });
});
