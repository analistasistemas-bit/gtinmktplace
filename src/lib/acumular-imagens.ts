const EXTENSOES_IMAGEM = ['.jpg', '.jpeg', '.png'];

// Mantém só arquivos de imagem aceitos pelo lote — a seleção de pasta inteira
// (webkitdirectory) traz lixo como .DS_Store/Thumbs.db sem filtro de accept.
export function filtrarImagens(files: File[]): File[] {
  return files.filter((f) => EXTENSOES_IMAGEM.some((ext) => f.name.toLowerCase().endsWith(ext)));
}

// Acumula imagens de múltiplos drops (uma pasta por vez) num único conjunto,
// deduplicando por nome de arquivo: o último drop do mesmo nome substitui o anterior.
// As fotos do lote são nomeadas por código (00CODIGO.jpeg), então o nome é a chave natural.
export function acumularImagens(atuais: File[], novas: File[]): File[] {
  const mapa = new Map<string, File>();
  for (const f of atuais) mapa.set(f.name, f);
  for (const f of novas) mapa.set(f.name, f);
  return Array.from(mapa.values());
}

export interface GrupoPasta {
  /** Nome da subpasta; vazio = fotos soltas na própria pasta escolhida. */
  nome: string;
  arquivos: File[];
}

// O seletor nativo do Chrome só aceita UMA pasta, mesmo com `multiple`. Para usar várias, o
// operador escolhe a pasta-mãe e marca as subpastas: aqui elas são separadas no primeiro nível
// em que os caminhos divergem (Fotos/2026/A e Fotos/2026/B → A e B).
export function agruparPorSubpasta(files: File[]): GrupoPasta[] {
  const pastas = files.map((f) => f.webkitRelativePath.split('/').slice(0, -1));
  let nivel = 0;
  while (pastas[0]?.[nivel] !== undefined && pastas.every((p) => p[nivel] === pastas[0][nivel])) nivel++;

  const grupos = new Map<string, File[]>();
  files.forEach((f, i) => {
    const nome = pastas[i][nivel] ?? '';
    const grupo = grupos.get(nome);
    if (grupo) grupo.push(f);
    else grupos.set(nome, [f]);
  });
  return Array.from(grupos, ([nome, arquivos]) => ({ nome, arquivos })).sort((a, b) =>
    a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }),
  );
}
