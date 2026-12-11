// Baixar no computador as imagens da Galeria IA (para redes sociais): o arquivo original do gerador, sem o corte
// 1200×1540 do anúncio. Só a tela chama, e só para imagem já exibida (cobrada): baixar não fura a regra da cobrança.
import { zipSync } from 'fflate';

const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

export const slug = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/** "produto_cor_posicao", sem acento nem símbolo (vale em qualquer sistema e no celular). */
export function nomeArquivo(titulo: string | null, cor: string, posicao: string): string {
  return [slug(titulo ?? '') || 'imagem', slug(cor) || 'cor', slug(posicao) || 'imagem'].join('_');
}

/** Zip de uma cor ("produto_cor") ou de todas ("produto_todas-as-cores"). */
export const nomeZip = (titulo: string | null, cor: string | null) =>
  `${slug(titulo ?? '') || 'imagem'}_${cor === null ? 'todas-as-cores' : slug(cor) || 'cor'}`;

async function buscar(url: string): Promise<Blob> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`download ${r.status}`);
  return r.blob();
}

const extensao = (b: Blob) => EXT[b.type.split(';')[0].trim()] ?? 'jpg';

function salvar(blob: Blob, nome: string) {
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = nome;
  // Safari e Firefox só baixam por âncora que está no documento.
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 60_000);
}

export async function baixarImagem(url: string, nome: string): Promise<void> {
  const b = await buscar(url);
  salvar(b, `${nome}.${extensao(b)}`);
}

/** Um .zip com as imagens (`pasta`: subpasta dentro do zip); a que não baixar fica de fora (contada). Nenhuma baixou: lança. */
export async function baixarZip(itens: Array<{ url: string; nome: string; pasta?: string }>, nomeZip: string): Promise<{ salvas: number; falharam: number }> {
  const blobs = await Promise.allSettled(itens.map((i) => buscar(i.url)));
  const arquivos: Record<string, Uint8Array> = {};
  for (const [k, r] of blobs.entries()) {
    if (r.status !== 'fulfilled') continue;
    const base = (itens[k].pasta ? `${itens[k].pasta}/` : '') + itens[k].nome; const ext = extensao(r.value);
    let nome = `${base}.${ext}`;
    for (let n = 2; nome in arquivos; n++) nome = `${base}-${n}.${ext}`;
    arquivos[nome] = new Uint8Array(await r.value.arrayBuffer());
  }
  const salvas = Object.keys(arquivos).length;
  if (salvas === 0) throw new Error('nenhuma imagem baixou');
  // level 0: imagem já é comprimida; recomprimir só gasta tempo.
  salvar(new Blob([zipSync(arquivos, { level: 0 })], { type: 'application/zip' }), `${nomeZip}.zip`);
  return { salvas, falharam: itens.length - salvas };
}
