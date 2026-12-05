import { useEffect, useRef, useState } from 'react';
import { Check, Plus, RefreshCw } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { StatusInline, type SaveStatus } from '@/components/status-inline';
import { useSalvarModelo, useSugerirModelo } from '@/hooks/useFamiliaMutations';
import { cn } from '@/lib/utils';
import type { Familia } from '@/lib/tipos-dominio';
import {
  MODELO_MAX_CHARS, alternarBusca, errosModelo, estadoBusca, marcasProibidas, type OrigemModelo,
} from '../../supabase/functions/_shared/categoria/modelo-busca';

const FLASH_MS = 2000;

const ORIGEM: Record<OrigemModelo, { texto: string; aviso: boolean }> = {
  buscas_ia: { texto: 'Sugerido pela IA a partir das buscas da categoria.', aviso: false },
  ia: { texto: 'Sem buscas da categoria: sugerido só pela IA. Confira.', aviso: true },
  titulo: { texto: 'IA indisponível: usando o título sem a marca. Edite ou clique em Sugerir de novo.', aviso: true },
  operador: { texto: 'Editado por você.', aviso: false },
};

/** Erros de 422 da edge chegam como JSON {erros} no texto do Error. */
function errosDoServidor(e: unknown): string[] {
  try {
    const j = JSON.parse(e instanceof Error ? e.message : '') as { erros?: unknown };
    return Array.isArray(j.erros) ? j.erros.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    // 409 e outros vêm em texto: mostra a mensagem do servidor (ex.: "Recarregue").
    return e instanceof Error && e.message ? [e.message] : [];
  }
}

/**
 * ADR-0216 — Modelo (MODEL) como termos de busca, entre Título e Descrição na Revisão. Mesmo padrão do
 * título (salva ao sair, StatusInline, contador). `titulo` é o valor vivo do campo Título: a regra
 * "nada do título" acompanha a edição. Publicado é só leitura (decisões 3 e 9).
 */
export function CampoModelo({ familia, titulo }: { familia: Familia; titulo: string }) {
  const mb = familia.modeloBusca;
  const salvo = familia.atributosMl.find((a) => a.id === 'MODEL')?.value_name ?? '';
  const [valor, setValor] = useState(salvo);
  const [status, setStatus] = useState<SaveStatus>(undefined);
  const [errosServidor, setErrosServidor] = useState<string[]>([]);
  const dirty = useRef(false);
  const salvar = useSalvarModelo(familia.loteId);
  const sugerir = useSugerirModelo(familia.loteId);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  // Serializa salvar e sugerir: o blur que salva o digitado e o clique em Sugerir de novo não correm em paralelo.
  const fila = useRef<Promise<unknown>>(Promise.resolve());
  const aguardando = useRef(false);

  useEffect(() => { if (!dirty.current) setValor(salvo); }, [salvo]);
  useEffect(() => () => clearTimeout(timer.current), []);

  if (!mb) return null;
  const id = `modelo-${familia.id}`;
  // Mesma trava da edge (409): nada muda depois que algum item foi (ou está sendo) enviado ao ML.
  const somenteLeitura = familia.status !== 'pronto' || familia.operacao === 'UPDATE'
    || !!familia.mlItemId || (familia.anuncios?.length ?? 0) > 0;
  const ctx = {
    titulo,
    marcas: marcasProibidas(familia.atributosMl, [familia.marca]),
    max: mb.max ?? MODELO_MAX_CHARS,
  };
  // Degrau 3 (título sem marca) repete o título por definição: só cobra as regras quando o operador mexe.
  const cobrar = !somenteLeitura && (mb.origem !== 'titulo' || valor !== salvo);
  const erros = errosServidor.length ? errosServidor : cobrar ? errosModelo(valor, ctx) : [];
  const gerando = sugerir.isPending;

  function gravar(novo: string) {
    const p = fila.current.then(() => gravarAgora(novo));
    fila.current = p.catch(() => {});
    return p;
  }

  async function gravarAgora(novo: string) {
    if (novo === salvo || errosModelo(novo, ctx).length) return;
    setStatus('salvando');
    try {
      await salvar.mutateAsync({ familiaId: familia.id, valor: novo });
      dirty.current = false;
      setStatus('salvo');
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setStatus(undefined), FLASH_MS);
    } catch (e) {
      setErrosServidor(errosDoServidor(e));
      setStatus('erro');
    }
  }

  function mudar(novo: string) {
    dirty.current = true;
    setErrosServidor([]);
    setValor(novo);
  }

  function clicarBusca(busca: string) {
    const r = alternarBusca(valor, busca, ctx);
    if ('motivo' in r) return;
    mudar(r.valor);
    void gravar(r.valor);
  }

  async function sugerirDeNovo() {
    if (aguardando.current) return; // clique duplo enquanto o salvamento do blur termina
    aguardando.current = true;
    setErrosServidor([]);
    await fila.current;
    try {
      const r = await sugerir.mutateAsync(familia.id);
      dirty.current = false;
      setValor(r.valor);
      setStatus('salvo');
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setStatus(undefined), FLASH_MS);
    } catch (e) {
      setErrosServidor(errosDoServidor(e));
      setStatus('erro');
    } finally {
      aguardando.current = false;
    }
  }

  const origem = ORIGEM[mb.origem] ?? ORIGEM.operador;
  const excedeu = valor.length > ctx.max;

  return (
    <div className="mt-3">
      <div className="mb-1 flex items-center justify-between gap-2">
        <label htmlFor={id} className="block text-xs font-semibold text-muted-foreground">MODELO · TERMOS DE BUSCA</label>
        <div className="flex items-center gap-2">
          {!somenteLeitura && (
            <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={sugerirDeNovo} disabled={gerando}>
              <RefreshCw className={cn('mr-1 h-3 w-3', gerando && 'animate-spin')} />
              Sugerir de novo
            </Button>
          )}
          <span role="status">
            {gerando ? <span className="text-xs text-muted-foreground">Gerando termos…</span> : <StatusInline status={status} />}
          </span>
          <span className={cn('text-xs tabular-nums', excedeu ? 'font-semibold text-danger' : 'text-muted-foreground')}>
            {valor.length}/{ctx.max}
          </span>
        </div>
      </div>
      <Input
        id={id}
        value={valor}
        readOnly={somenteLeitura}
        disabled={gerando}
        onChange={(e) => mudar(e.target.value)}
        onBlur={() => { if (dirty.current) void gravar(valor.trim().replace(/\s+/g, ' ')); }}
        aria-invalid={erros.length > 0 || undefined}
        aria-describedby={erros.length ? `${id}-erros` : `${id}-origem`}
      />
      {erros.length > 0 && (
        <ul id={`${id}-erros`} role="alert" className="mt-1 space-y-0.5 text-xs text-danger">
          {erros.map((e) => <li key={e}>{e}</li>)}
        </ul>
      )}
      {!somenteLeitura && (mb.buscas ?? []).length > 0 && (
        <div className="mt-2">
          <p className="mb-1 text-xs text-muted-foreground">Buscas da categoria:</p>
          <div className="flex flex-wrap gap-1.5">
            {(mb.buscas ?? []).map((b) => {
              const e = estadoBusca(valor, b, ctx);
              const bloqueada = e.estado === 'bloqueada';
              const rotulo = bloqueada ? `${b}: ${e.motivo}` : e.estado === 'no_modelo' ? `${b}: no modelo, clique para tirar` : `${b}: clique para adicionar`;
              return (
                <button
                  key={b}
                  type="button"
                  title={rotulo}
                  aria-label={rotulo}
                  aria-disabled={bloqueada || gerando || undefined}
                  aria-pressed={e.estado === 'no_modelo'}
                  onClick={() => { if (!bloqueada && !gerando) clicarBusca(b); }}
                  className={cn(
                    'inline-flex min-h-11 items-center gap-1 rounded-full border px-3 text-xs transition-colors',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    e.estado === 'no_modelo' && 'border-primary/40 bg-primary/10 text-primary',
                    e.estado === 'disponivel' && 'border-border bg-background hover:bg-muted',
                    bloqueada && 'cursor-not-allowed border-dashed text-muted-foreground opacity-60',
                  )}
                >
                  {e.estado === 'no_modelo' ? <Check className="h-3 w-3" /> : e.estado === 'disponivel' ? <Plus className="h-3 w-3" /> : null}
                  {b}
                </button>
              );
            })}
          </div>
        </div>
      )}
      <p id={`${id}-origem`} className={cn('mt-1 text-xs', !somenteLeitura && origem.aviso ? 'text-warning' : 'text-muted-foreground')}>
        {!somenteLeitura ? origem.texto
          : familia.status === 'erro' && familia.operacao !== 'UPDATE' && !familia.mlItemId && !(familia.anuncios?.length)
            ? 'Família com erro: reprocesse para editar o Modelo.'
            : 'Enviado ao Mercado Livre: o Modelo não muda por aqui.'}
      </p>
    </div>
  );
}
