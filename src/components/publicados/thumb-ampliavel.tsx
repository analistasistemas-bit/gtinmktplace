import { useState } from 'react';
import { ThumbProduto } from '@/components/faturamento/pilha-thumbs';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { useImageUrl } from '@/hooks/useImageUrl';
import { formatarNomeProduto } from '@/lib/texto';
import { urlFotoMl } from '@/lib/produtos-saldo';

/** Miniatura 40px da linha do Publicados; com foto, o clique abre a foto grande (mesmo padrão da Revisão).
 *  Foto como no Estoque: storage; sem ela, a do ML pelo picture id (grande = variante original 'O').
 *  Nenhum clique daqui propaga: a linha inteira abre/fecha a análise, e o evento React do Dialog (portal)
 *  sobe pela árvore de componentes até a TableRow — inclusive o clique no fundo que fecha a foto. */
export function ThumbAmpliavel({ path, mlPictureId, titulo }: { path: string | null | undefined; mlPictureId?: string | null; titulo: string | null }) {
  const [aberta, setAberta] = useState(false);
  const { data: urlStorage } = useImageUrl(path ?? null);
  const url = urlStorage ?? urlFotoMl(mlPictureId);
  const urlGrande = urlStorage ?? urlFotoMl(mlPictureId, 'O');
  const nome = formatarNomeProduto(titulo);

  // Sem foto: só o ícone de pacote, sem ação (nada para ampliar).
  if (!url) return <ThumbProduto path={null} titulo={titulo} size={40} />;

  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- só barra a propagação até a TableRow; a interação é o <button>
    <span className="contents" onClick={(e) => e.stopPropagation()}>
      {/* p-0.5 leva a área de toque a 44px sem mudar a foto de 40px. */}
      <button
        type="button"
        onClick={() => setAberta(true)}
        aria-label={`Ampliar foto de ${nome}`}
        className="-m-0.5 shrink-0 cursor-zoom-in rounded-lg p-0.5 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 motion-safe:transition-transform motion-safe:active:scale-95"
      >
        <ThumbProduto path={path ?? null} urlFallback={url} titulo={titulo} size={40} />
      </button>
      <Dialog open={aberta} onOpenChange={setAberta}>
        <DialogContent className="sm:max-w-2xl">
          <DialogTitle className="sr-only">Foto ampliada — {nome}</DialogTitle>
          <DialogDescription className="sr-only">Foto do produto em tamanho grande.</DialogDescription>
          <img src={urlGrande ?? url} alt={nome} className="mx-auto max-h-[80vh] w-auto rounded object-contain" />
        </DialogContent>
      </Dialog>
    </span>
  );
}
