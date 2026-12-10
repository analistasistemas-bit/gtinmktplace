/** true = o navegador carregou a imagem; false = erro ou tempo esgotado. Arquivo próprio: jsdom não carrega imagem, o teste troca. */
export function carregarImagem(url: string, limiteMs = 15_000): Promise<boolean> {
  return new Promise((resolver) => {
    const img = new Image();
    const timer = setTimeout(() => resolver(false), limiteMs);
    const fim = (ok: boolean) => { clearTimeout(timer); resolver(ok); };
    img.onload = () => fim(true);
    img.onerror = () => fim(false);
    img.src = url;
  });
}
