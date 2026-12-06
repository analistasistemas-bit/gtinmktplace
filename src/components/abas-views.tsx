import { useState, type FormEvent } from 'react';
import { Copy, LayoutList, MoreHorizontal, Pencil, Plus, Star, Trash2, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import type { ViewSalva } from '@/lib/publicados-views';

interface Props {
  views: ViewSalva[];
  /** null = View padrão. */
  ativaId: string | null;
  modificada: boolean;
  /** Sessão de suporte somente-leitura: abre views, mas não grava. */
  somenteLeitura: boolean;
  salvando: boolean;
  onAbrir: (id: string | null) => void;
  onSalvar: () => void;
  onDescartar: () => void;
  onSalvarComo: (nome: string) => Promise<void>;
  onRenomear: (id: string, nome: string) => Promise<void>;
  onDuplicar: (id: string) => void;
  onApagar: (id: string) => void;
  onFavoritar: (id: string | null) => void;
}

type Dialogo = { tipo: 'nova' } | { tipo: 'renomear'; view: ViewSalva } | { tipo: 'apagar'; view: ViewSalva } | null;

/** Abas de views salvas (ADR-0218 F3): Padrão + views do usuário nesta org, com estado "modificada". */
export function AbasViews(p: Props) {
  const [dialogo, setDialogo] = useState<Dialogo>(null);
  const ativa = p.views.find((v) => v.id === p.ativaId) ?? null;

  return (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <div role="tablist" aria-label="Views salvas" className="flex max-w-full items-center gap-1 overflow-x-auto rounded-lg border bg-muted/40 p-1">
        <Aba ativa={!p.ativaId} onClick={() => p.onAbrir(null)} favorita={!p.views.some((v) => v.favorita)}>
          <LayoutList className="size-3.5" /> Padrão
        </Aba>
        {p.views.map((v) => (
          <Aba key={v.id} ativa={v.id === p.ativaId} onClick={() => p.onAbrir(v.id)} favorita={v.favorita}>
            {v.nome}
          </Aba>
        ))}
        {!p.somenteLeitura && (
          <button
            type="button"
            onClick={() => setDialogo({ tipo: 'nova' })}
            aria-label="Nova view com o estado atual"
            title="Salvar o estado atual como nova view"
            className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
          >
            <Plus className="size-4" />
          </button>
        )}
      </div>

      {ativa && !p.somenteLeitura && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={`Opções da view ${ativa.nome}`}>
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-60">
            <DropdownMenuItem onSelect={() => p.onFavoritar(ativa.favorita ? null : ativa.id)}>
              <Star className={cn('size-4', ativa.favorita && 'fill-current text-warning')} />
              {ativa.favorita ? 'Deixar de abrir ao entrar' : 'Abrir esta view ao entrar'}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setDialogo({ tipo: 'renomear', view: ativa })}>
              <Pencil className="size-4" /> Renomear
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => p.onDuplicar(ativa.id)}>
              <Copy className="size-4" /> Duplicar
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => setDialogo({ tipo: 'apagar', view: ativa })}>
              <Trash2 className="size-4" /> Apagar
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {p.modificada && (
        <div className="flex items-center gap-1.5 motion-safe:animate-in fade-in-0" aria-live="polite">
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="size-1.5 rounded-full bg-primary" aria-hidden /> modificada
          </span>
          <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={p.onDescartar}>
            <Undo2 className="size-3.5" /> Descartar
          </Button>
          {!p.somenteLeitura && (
            <>
              {ativa && (
                <Button size="sm" className="h-7 text-xs" onClick={p.onSalvar} disabled={p.salvando}>Salvar</Button>
              )}
              <Button variant={ativa ? 'outline' : 'default'} size="sm" className="h-7 text-xs"
                onClick={() => setDialogo({ tipo: 'nova' })}>
                Salvar como nova
              </Button>
            </>
          )}
        </div>
      )}

      <DialogoNome
        aberto={dialogo?.tipo === 'nova' || dialogo?.tipo === 'renomear'}
        titulo={dialogo?.tipo === 'renomear' ? 'Renomear view' : 'Nova view'}
        descricao={dialogo?.tipo === 'renomear' ? undefined : 'Guarda filtros, atalhos, colunas, ordenação e itens por página. A busca não entra.'}
        inicial={dialogo?.tipo === 'renomear' ? dialogo.view.nome : ''}
        salvando={p.salvando}
        onFechar={() => setDialogo(null)}
        onConfirmar={async (nome) => {
          if (dialogo?.tipo === 'renomear') await p.onRenomear(dialogo.view.id, nome);
          else await p.onSalvarComo(nome);
          setDialogo(null);
        }}
      />

      <AlertDialog open={dialogo?.tipo === 'apagar'} onOpenChange={(o) => !o && setDialogo(null)}>
        <AlertDialogContent destrutivo>
          <AlertDialogHeader>
            <AlertDialogTitle>Apagar a view “{dialogo?.tipo === 'apagar' ? dialogo.view.nome : ''}”?</AlertDialogTitle>
            <AlertDialogDescription>Os anúncios não mudam; só esta configuração salva some. A tela volta para a View padrão.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => { if (dialogo?.tipo === 'apagar') p.onApagar(dialogo.view.id); setDialogo(null); }}>
              Apagar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Aba({ ativa, favorita, onClick, children }: { ativa: boolean; favorita: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={ativa}
      onClick={onClick}
      className={cn(
        'flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-sm transition-colors',
        ativa ? 'bg-background font-medium text-foreground shadow-sm ring-1 ring-border' : 'text-muted-foreground hover:text-foreground',
      )}
    >
      {children}
      {favorita && <Star className="size-3 fill-current text-warning" aria-label="abre ao entrar" />}
    </button>
  );
}

function DialogoNome({ aberto, titulo, descricao, inicial, salvando, onFechar, onConfirmar }: {
  aberto: boolean; titulo: string; descricao?: string; inicial: string; salvando: boolean;
  onFechar: () => void; onConfirmar: (nome: string) => Promise<void>;
}) {
  const [nome, setNome] = useState(inicial);
  const [erro, setErro] = useState<string | null>(null);
  const [abertoAntes, setAbertoAntes] = useState(aberto);
  // Reabre limpo (ou com o nome atual, ao renomear).
  if (aberto !== abertoAntes) { setAbertoAntes(aberto); if (aberto) { setNome(inicial); setErro(null); } }

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    const n = nome.trim();
    if (!n) { setErro('Dê um nome à view.'); return; }
    try { await onConfirmar(n); } catch (err) { setErro((err as Error).message); }
  };

  return (
    <Dialog open={aberto} onOpenChange={(o) => !o && onFechar()}>
      <DialogContent className="sm:max-w-sm">
        <form onSubmit={enviar} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{titulo}</DialogTitle>
            {descricao && <DialogDescription>{descricao}</DialogDescription>}
          </DialogHeader>
          <div className="space-y-1.5">
            <Input
              value={nome} maxLength={60} placeholder="Ex.: Encalhados da Hairfly"
              aria-label="Nome da view" aria-invalid={!!erro}
              onChange={(e) => { setNome(e.target.value); setErro(null); }}
            />
            {erro && <p className="text-xs text-destructive" role="alert">{erro}</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onFechar}>Cancelar</Button>
            <Button type="submit" disabled={salvando}>Salvar</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
