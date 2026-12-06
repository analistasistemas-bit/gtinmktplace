import {
  DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { restrictToVerticalAxis } from '@dnd-kit/modifiers';
import { CSS } from '@dnd-kit/utilities';
import { useState } from 'react';
import { Columns3, GripVertical, Lock, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import type { Exibicao, RegistroColunas } from '@/lib/colunas';

interface Props<Id extends string> {
  /** Colunas configuráveis da tela (ADR-0219). */
  registro: RegistroColunas<Id>;
  /** Rótulos das colunas estruturais, sempre visíveis, antes e depois das configuráveis. */
  fixasInicio: readonly string[];
  fixasFim: readonly string[];
  exibicao: Exibicao<Id>;
  /** Coluna indisponível nesta org (ex.: Fiscal sem o módulo) não aparece na lista. */
  disponivel: (id: Id) => boolean;
  onChange: (e: Exibicao<Id>) => void;
}

/** Botão "Exibição" (ADR-0218 F2): mostrar/ocultar e arrastar colunas; as estruturais ficam fixas. */
export function ExibicaoColunas<Id extends string>({ registro, fixasInicio, fixasFim, exibicao, disponivel, onChange }: Props<Id>) {
  const ids = exibicao.ordem.filter(disponivel);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const ocultas = exibicao.ocultas.filter(disponivel).length;
  // Esc durante arrasto por teclado cancela o arrasto (dnd-kit), não fecha o popover.
  const [arrastando, setArrastando] = useState(false);

  const aoSoltar = ({ active, over }: DragEndEvent) => {
    setArrastando(false);
    if (!over || active.id === over.id) return;
    // Move na ordem completa (inclui colunas indisponíveis, que ficam onde estavam).
    const de = exibicao.ordem.indexOf(active.id as Id);
    const para = exibicao.ordem.indexOf(over.id as Id);
    onChange({ ...exibicao, ordem: arrayMove(exibicao.ordem, de, para) });
  };
  const alternar = (id: Id, visivel: boolean) =>
    onChange({ ...exibicao, ocultas: visivel ? exibicao.ocultas.filter((c) => c !== id) : [...exibicao.ocultas, id] });

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="h-8 text-sm font-normal">
          <Columns3 className="size-3.5" />
          Exibição
          {ocultas > 0 && (
            <span className="rounded-full bg-muted px-1.5 text-[11px] tabular-nums text-muted-foreground" aria-label={`${ocultas} ocultas`}>
              {ocultas} oculta{ocultas > 1 ? 's' : ''}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(17rem,calc(100vw-2rem))] p-0"
        onEscapeKeyDown={(e) => { if (arrastando) e.preventDefault(); }}>
        <div className="flex items-center justify-between border-b px-3 py-2">
          <span className="text-xs font-medium text-muted-foreground">Colunas</span>
          <Button
            variant="ghost" size="xs" className="text-xs text-muted-foreground"
            disabled={registro.ehPadrao(exibicao)}
            onClick={() => onChange({ ordem: [...registro.padrao.ordem], ocultas: [...registro.padrao.ocultas] })}
          >
            <RotateCcw className="size-3" /> Restaurar padrão
          </Button>
        </div>
        <ul className="max-h-[min(24rem,60vh)] overflow-y-auto p-1" aria-label="Colunas da tabela">
          {fixasInicio.map((r) => <Fixa key={r} rotulo={r} />)}
          <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[restrictToVerticalAxis]}
            onDragStart={() => setArrastando(true)} onDragCancel={() => setArrastando(false)} onDragEnd={aoSoltar}>
            <SortableContext items={ids} strategy={verticalListSortingStrategy}>
              {ids.map((id) => (
                <ItemColuna key={id} id={id} rotulo={registro.def(id).rotulo} visivel={!exibicao.ocultas.includes(id)}
                  onVisivel={(v) => alternar(id, v)} />
              ))}
            </SortableContext>
          </DndContext>
          {fixasFim.map((r) => <Fixa key={r} rotulo={r} />)}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

function Fixa({ rotulo }: { rotulo: string }) {
  return (
    <li className="flex items-center gap-2 rounded-sm px-2 py-1.5 text-sm text-muted-foreground">
      <Lock className="size-3.5 opacity-60" aria-hidden />
      <span className="flex-1">{rotulo}</span>
      <span className="text-[11px]">fixa</span>
    </li>
  );
}

function ItemColuna({ id, rotulo, visivel, onVisivel }: { id: string; rotulo: string; visivel: boolean; onVisivel: (v: boolean) => void }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        'flex items-center gap-2 rounded-sm px-2 py-1.5 text-sm hover:bg-muted/60',
        isDragging && 'relative z-10 bg-popover shadow-md ring-1 ring-primary/30',
      )}
    >
      <button
        ref={setActivatorNodeRef}
        type="button"
        aria-label={`Mover coluna ${rotulo}`}
        className="cursor-grab touch-none rounded p-0.5 text-muted-foreground hover:text-foreground active:cursor-grabbing"
        {...attributes}
        {...listeners}
      >
        <GripVertical className="size-3.5" />
      </button>
      <span className={cn('flex-1', !visivel && 'text-muted-foreground')}>{rotulo}</span>
      <Switch size="sm" checked={visivel} onCheckedChange={onVisivel} aria-label={`Mostrar coluna ${rotulo}`} />
    </li>
  );
}
