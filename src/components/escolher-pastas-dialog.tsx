import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { GrupoPasta } from '@/lib/acumular-imagens';

interface EscolherPastasDialogProps {
  grupos: GrupoPasta[];
  onConfirmar: (arquivos: File[]) => void;
  onCancelar: () => void;
}

export function EscolherPastasDialog({ grupos, onConfirmar, onCancelar }: EscolherPastasDialogProps) {
  const [marcadas, setMarcadas] = useState(() => new Set(grupos.map((g) => g.nome)));
  const todas = marcadas.size === grupos.length;
  const arquivos = grupos.filter((g) => marcadas.has(g.nome)).flatMap((g) => g.arquivos);

  function alternar(nome: string) {
    setMarcadas((atuais) => {
      const novas = new Set(atuais);
      if (!novas.delete(nome)) novas.add(nome);
      return novas;
    });
  }

  return (
    <Dialog open onOpenChange={(aberto) => !aberto && onCancelar()}>
      <DialogContent className="sm:max-w-md" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Quais pastas usar?</DialogTitle>
          <DialogDescription>Marque uma ou mais. As subpastas de cada uma entram junto.</DialogDescription>
        </DialogHeader>
        <label htmlFor="todas-as-pastas" className="flex cursor-pointer items-center gap-3 border-b px-2 pb-3 font-medium">
          <Checkbox
            id="todas-as-pastas"
            checked={todas}
            onCheckedChange={() => setMarcadas(new Set(todas ? [] : grupos.map((g) => g.nome)))}
          />
          Todas as pastas
        </label>
        <div className="-mt-2 max-h-[50vh] overflow-y-auto">
          {grupos.map((g) => (
            <label key={g.nome} className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 hover:bg-accent/50">
              <Checkbox checked={marcadas.has(g.nome)} onCheckedChange={() => alternar(g.nome)} />
              <span className="min-w-0 flex-1 break-words">{g.nome || 'Fotos fora de subpastas'}</span>
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                {g.arquivos.length} {g.arquivos.length === 1 ? 'foto' : 'fotos'}
              </span>
            </label>
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onCancelar}>Cancelar</Button>
          <Button disabled={arquivos.length === 0} onClick={() => onConfirmar(arquivos)}>
            Adicionar {arquivos.length} {arquivos.length === 1 ? 'foto' : 'fotos'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
