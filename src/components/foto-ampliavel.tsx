import type { ReactNode } from 'react';
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogTrigger } from '@/components/ui/dialog';

/** Torna ampliável a miniatura que cada tela já desenha (`children`, no tamanho dela): cursor de lupa e,
 *  no clique, a foto grande num Dialog (mesmo padrão da Revisão).
 *  - `temFoto` falso: devolve só a miniatura, sem lupa e sem ação (o clique segue para a linha).
 *  - `temFoto` com `urlGrande` ainda nula (URL assinada carregando): botão desabilitado.
 *  - `urlReserva`: usada se a foto grande falhar (ex.: variante original do ML inexistente).
 *  Nenhum clique daqui propaga: linhas/cards clicáveis abrem ou fecham, e o evento React do Dialog
 *  (portal) sobe pela árvore de componentes até eles — inclusive o clique no fundo que fecha a foto.
 *  DialogTrigger: ao fechar, o Radix devolve o foco à miniatura (navegação por teclado). */
export function FotoAmpliavel({ temFoto, urlGrande, urlReserva, nome, children }: {
  temFoto: boolean;
  urlGrande: string | null | undefined;
  urlReserva?: string | null;
  nome: string;
  children: ReactNode;
}) {
  if (!temFoto) return <>{children}</>;

  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- só barra a propagação até a linha; a interação é o <button>
    <span className="contents" onClick={(e) => e.stopPropagation()}>
      <Dialog>
        {/* p-0.5 aumenta a área de toque sem mudar o tamanho da miniatura. */}
        <DialogTrigger
          disabled={!urlGrande}
          aria-label={`Ampliar foto de ${nome}`}
          className="-m-0.5 shrink-0 cursor-zoom-in rounded-lg p-0.5 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default motion-safe:transition-transform motion-safe:active:scale-95"
        >
          {children}
        </DialogTrigger>
        <DialogContent className="sm:max-w-2xl">
          <DialogTitle className="sr-only">Foto ampliada — {nome}</DialogTitle>
          <DialogDescription className="sr-only">Foto do produto em tamanho grande.</DialogDescription>
          {urlGrande && (
            <img
              src={urlGrande}
              alt={nome}
              onError={(e) => { if (urlReserva && e.currentTarget.getAttribute('src') !== urlReserva) e.currentTarget.src = urlReserva; }}
              className="mx-auto max-h-[80vh] w-auto rounded object-contain"
            />
          )}
        </DialogContent>
      </Dialog>
    </span>
  );
}
