import { Package } from 'lucide-react';
import { FotoAmpliavel } from '@/components/foto-ampliavel';
import { useImageUrl } from '@/hooks/useImageUrl';
import { formatarNomeProduto } from '@/lib/texto';
import { urlFotoMl } from '@/lib/produtos-saldo';

/** Item mínimo p/ a miniatura: foto (storage path) + título (alt/hover). */
export interface ItemThumb {
  id: string;
  titulo: string | null;
  imagem_path: string | null;
}

/** Miniatura quadrada da foto do produto (signed URL; `urlFallback` se não houver). Sem nenhuma: ícone de pacote. */
export function ThumbProduto({ path, titulo, size = 36, urlFallback }: { path: string | null; titulo: string | null; size?: number; urlFallback?: string | null }) {
  const { data: urlStorage } = useImageUrl(path);
  const url = urlStorage ?? urlFallback;
  const nome = formatarNomeProduto(titulo);
  return (
    <div
      className="relative shrink-0 overflow-hidden rounded-md border bg-muted"
      style={{ width: size, height: size }}
      title={nome || undefined}
    >
      {url
        ? <img src={url} alt={nome} loading="lazy" className="h-full w-full object-cover" />
        : <Package className="absolute inset-0 m-auto h-4 w-4 text-muted-foreground" />}
    </div>
  );
}

/** ThumbProduto ampliável (lupa + foto grande; ver FotoAmpliavel). Foto: storage; sem ela, a do ML pelo
 *  picture id (grande = variante original 'O'). Sem nenhuma: o ícone, sem ação. */
export function ThumbAmpliavel({ path, mlPictureId, titulo, size = 40 }: { path: string | null | undefined; mlPictureId?: string | null; titulo: string | null; size?: number }) {
  const { data: urlStorage } = useImageUrl(path ?? null);
  return (
    <FotoAmpliavel
      temFoto={!!path || !!mlPictureId}
      urlGrande={urlStorage ?? urlFotoMl(mlPictureId, 'O')}
      urlReserva={urlFotoMl(mlPictureId)}
      nome={formatarNomeProduto(titulo)}
    >
      <ThumbProduto path={path ?? null} urlFallback={urlFotoMl(mlPictureId)} titulo={titulo} size={size} />
    </FotoAmpliavel>
  );
}

/** Pilha de até 3 miniaturas dos produtos do pedido/venda + contador "+N"; cada uma amplia a própria foto. */
export function PilhaThumbs({ itens }: { itens: ItemThumb[] }) {
  const MAX = 3;
  const visiveis = itens.slice(0, MAX);
  const resto = itens.length - visiveis.length;
  return (
    <div className="flex items-center gap-1">
      {visiveis.map((it) => <ThumbAmpliavel key={it.id} path={it.imagem_path} titulo={it.titulo} size={36} />)}
      {resto > 0 && <span className="text-xs font-medium tabular-nums text-muted-foreground">+{resto}</span>}
    </div>
  );
}
