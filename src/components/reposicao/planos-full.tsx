// ADR-0235: planos de envio ao Full. Lista os abertos e, no painel lateral, leva do rascunho à conferência.
import { useMemo, useState } from 'react';
import { ClipboardCheck, Download } from 'lucide-react';
import { toast } from 'sonner';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { BotaoCopiar } from '@/components/ui/botao-copiar';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { StatusPill } from '@/components/ui/status-pill';
import type { usePlanosFull } from '@/hooks/usePlanosFull';
import type { BuscaMl } from '@/lib/envio-full';
import { fmtInt } from '@/lib/formato';
import { salvarArquivo } from '@/lib/pacote-contador/montar';
import {
  AGORA, ROTULO_ETAPA, etapaDe, itensComNumeroVelho, itensEmFalta, numeroAnuncio, ordenarItens, totalPlano, variacaoDe, type EtapaPlano, type ItemPlano, type PlanoFull,
} from '@/lib/planos-full';
import { cn } from '@/lib/utils';
import type { SituacaoFull } from '../../../supabase/functions/_shared/reposicao/tipos';

const TOM: Record<EtapaPlano, 'neutral' | 'info' | 'success'> = { rascunho: 'neutral', separar: 'info', criar: 'info', conferir: 'info', conferido: 'success', despachado: 'success' };
const TIPO_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const msg = (e: unknown) => (e instanceof Error ? e.message : 'Não foi possível salvar agora.');
type Busca = Readonly<Record<string, BuscaMl>> | undefined;
type Fora = ReadonlyMap<string, ForaDoPlano[]>;
type Adicionar = (codigo: string, quantidade: number) => Promise<{ numero?: number }>;
type Acao = ReturnType<typeof usePlanosFull>['acao'];

/** O que a tela mostrava: o banco recusa se outra pessoa mudou no meio. */
const vistoDe = (p: PlanoFull) => ({ status: p.status, versao: p.versao, remessa: p.remessa_ml });

/** Cor ou tamanho do mesmo produto que não está em plano nenhum. */
export interface ForaDoPlano { codigo: string; cor: string | null; tamanho: string | null; casa: number }

function CampoQtd({ quantidade, plano, rotulo, bloqueado, onMudar }: {
  quantidade: number; plano: PlanoFull; rotulo: string; bloqueado: boolean; onMudar: (para: number, visto: PlanoFull) => void;
}) {
  // Guarda o plano de quando a edição começou: a tela atualiza sozinha enquanto a pessoa digita.
  const [ed, setEd] = useState<{ texto: string; de: number; visto: PlanoFull } | null>(null);
  const gravar = () => {
    setEd(null);
    if (ed && /^\d{1,6}$/.test(ed.texto) && Number(ed.texto) !== ed.de) onMudar(Number(ed.texto), ed.visto);
  };
  return (
    <Input inputMode="numeric" value={ed?.texto ?? String(quantidade)} disabled={bloqueado} aria-label={`Quantidade de ${rotulo}`}
      className="h-11 w-16 text-center tabular-nums md:h-8" onChange={(e) => setEd({ texto: e.target.value.trim(), de: ed?.de ?? quantidade, visto: ed?.visto ?? plano })} onBlur={gravar}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setEd(null); }} />
  );
}

function Corpo({ plano, busca, fora, onAdicionar, estoque, anuncio, situacoes, acao, pendente, falhou, onFechar }: {
  plano: PlanoFull; busca: Busca; fora: Fora; onAdicionar: Adicionar; estoque: ReadonlyMap<string, number>; anuncio: ReadonlyMap<string, string | null>; situacoes: Record<string, SituacaoFull>;
  acao: Acao; pendente: boolean; falhou: boolean; onFechar: () => void;
}) {
  const [erro, setErro] = useState<string | null>(null);
  // `visto`: o plano como estava ao abrir a confirmação. A tela atualiza sozinha; a confirmação não pode mudar junto.
  const [confirmar, setConfirmar] = useState<{ tipo: 'reservar' | 'cancelar' | 'despachar' | 'desfazer_despacho'; visto: PlanoFull } | { tipo: 'tirar'; visto: PlanoFull; item: ItemPlano } | null>(null);
  const [remessa, setRemessa] = useState(plano.remessa_ml ?? '');
  const etapa = etapaDe(plano);
  const reservado = plano.status === 'reservado';
  const despachado = plano.status === 'despachado';
  const comMarcas = reservado || despachado;
  const falta = new Set(itensEmFalta(plano, estoque).map((i) => i.codigo));
  const numeroVelho = new Set(itensComNumeroVelho(plano, anuncio).map((i) => i.codigo));
  const semAnuncio = plano.itens.filter((i) => !anuncio.get(i.codigo));
  // Número digitado e não salvo: "Confere" valeria para o envio antigo.
  const remessaPorSalvar = remessa.trim() !== (plano.remessa_ml ?? '');
  const bloqueado = pendente || falhou;
  const produtos = useMemo(() => {
    const m = new Map<string, ItemPlano[]>();
    for (const i of ordenarItens(plano.itens)) m.set(i.codigo_pai, [...(m.get(i.codigo_pai) ?? []), i]);
    return [...m];
  }, [plano.itens]);
  const mudaram = produtos.filter(([pai]) => situacoes[pai] !== 'fora').map(([, itens]) => itens[0].produto);
  const zeraVenda = produtos.filter(([, itens]) => itens.some((i) => i.quantidade >= (estoque.get(i.codigo) ?? 0))).length;

  const rodar = async (f: () => Promise<unknown>, ok?: string) => {
    setErro(null);
    try { await f(); if (ok) toast.success(ok); return true; } catch (e) { setErro(msg(e)); return false; }
  };
  const mudar = (i: ItemPlano, para: number, visto: PlanoFull) =>
    rodar(() => acao(plano.id, 'quantidade', { codigo: i.codigo, para, ...vistoDe(visto) }), para === 0 ? 'Item tirado do plano.' : undefined);
  const marcar = (qual: 'separar' | 'conferir', itens: ItemPlano[], valor: boolean) =>
    rodar(() => acao(plano.id, qual, { itens: itens.map((i) => ({ codigo: i.codigo, quantidade: i.quantidade, anuncio: i.item_externo_id })), valor, ...(qual === 'conferir' && { remessa: plano.remessa_ml }) }));
  const exportar = () => rodar(async () => {
    const { gerarPlanoXlsx } = await import('@/lib/planos-full-xlsx');
    salvarArquivo(`plano-full-${plano.numero}.xlsx`, gerarPlanoXlsx(plano), TIPO_XLSX);
  });
  const caixa = (qual: 'separar' | 'conferir', itens: ItemPlano[], nome: string) => {
    const feito = (i: ItemPlano) => !!(qual === 'separar' ? i.separado_em : i.conferido_em);
    const todos = itens.every(feito);
    const pode = reservado && (todos || (qual === 'separar' ? itens.every((i) => !falta.has(i.codigo))
      : itens.every((i) => i.separado_em && !falta.has(i.codigo) && !numeroVelho.has(i.codigo))))
      && (qual === 'separar' || (!!plano.remessa_ml && !remessaPorSalvar));
    return <Checkbox className="mx-auto after:-inset-3.5" aria-label={`${qual === 'separar' ? 'Separei' : 'Confere'} ${nome}`} checked={todos} disabled={!pode || bloqueado}
      onCheckedChange={(v) => void marcar(qual, itens, v === true)} />;
  };

  return (
    <>
      <SheetHeader className="gap-1.5 border-b border-border pr-12">
        <SheetTitle className="text-lg">Plano nº {plano.numero}</SheetTitle>
        <SheetDescription asChild>
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill tone={TOM[etapa]}>{ROTULO_ETAPA[etapa]}</StatusPill>
            <span className="tabular-nums">{fmtInt(produtos.length)} {produtos.length === 1 ? 'produto' : 'produtos'} · {fmtInt(totalPlano(plano))} un.</span>
          </div>
        </SheetDescription>
      </SheetHeader>

      <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 py-4">
        <p className="rounded-md bg-info/10 px-3 py-2 text-sm"><span className="font-medium">Agora:</span> {AGORA[etapa]}</p>
        {comMarcas && <p className="text-caption">{despachado ? 'Estas peças estão fora da venda.' : 'O PubliAI está tirando estas peças da venda e confere no Mercado Livre quando você clicar em Despachar.'} O estoque da casa só baixa na chegada ao Full.</p>}
        {falta.size > 0 && (
          <p role="alert" className="rounded-md bg-danger/10 px-3 py-2 text-sm text-danger">
            {falta.size === 1 ? '1 item pede' : `${falta.size} itens pedem`} mais do que há em casa. {despachado ? 'Confira o saldo em Estoque.' : `Pode ter vendido. Diminua a quantidade aqui${plano.remessa_ml ? ' e no painel do Mercado Livre' : ''}.`}
          </p>
        )}
        {falhou && <p role="alert" className="rounded-md bg-danger/10 px-3 py-2 text-sm text-danger">Não foi possível atualizar este plano. Ele fica travado até a leitura voltar.</p>}
        {!despachado && numeroVelho.size > 0 && (
          <div role="alert" className="flex flex-col items-start gap-2 rounded-md bg-danger/10 px-3 py-2 text-sm text-danger">
            {numeroVelho.size > semAnuncio.length && (
              <>
                <span>O número do anúncio mudou em {fmtInt(numeroVelho.size - semAnuncio.length)} {numeroVelho.size - semAnuncio.length === 1 ? 'item' : 'itens'} depois do plano.</span>
                <Button variant="outline" size="sm" className="h-11 md:h-7" disabled={bloqueado}
                  onClick={() => void rodar(() => acao(plano.id, 'anuncios', { versao: plano.versao }), 'Números atualizados.')}>Atualizar números</Button>
              </>
            )}
            {semAnuncio.length > 0 && <span>Sem anúncio único no Mercado Livre: {semAnuncio.map((i) => `${i.produto} ${variacaoDe(i)}`).join(', ')}. Coloque 0 para tirar do plano.</span>}
          </div>
        )}
        {!despachado && mudaram.length > 0 && (
          <p role="alert" className="rounded-md bg-danger/10 px-3 py-2 text-sm text-danger">
            Mudou no Mercado Livre depois do plano, ou não pôde ser lido: {mudaram.join(', ')}. Confira se já está no Full ou em um kit.
          </p>
        )}
        {reservado && (
          <form className="flex flex-col gap-1.5" onSubmit={(e) => { e.preventDefault(); void rodar(() => acao(plano.id, 'remessa', { numero: remessa.trim(), remessa: plano.remessa_ml }), 'Número do envio salvo.'); }}>
            <label htmlFor="remessa-ml" className="text-sm font-medium">Número do envio no Mercado Livre</label>
            <div className="flex gap-2">
              <Input id="remessa-ml" inputMode="numeric" value={remessa} onChange={(e) => setRemessa(e.target.value)} className="h-11 w-48 tabular-nums md:h-9" />
              <Button type="submit" variant="outline" className="h-11 md:h-9" disabled={bloqueado || !/^\d{1,20}$/.test(remessa.trim()) || remessa.trim() === plano.remessa_ml}>Salvar</Button>
            </div>
            {plano.remessa_ml && <p className="text-caption">{remessaPorSalvar ? `Salve o número novo para conferir, ou volte para ${plano.remessa_ml}.` : 'Trocar o número desfaz a conferência.'}</p>}
          </form>
        )}
        <table className="w-full text-sm">
          <thead><tr className="border-b border-border text-xs text-muted-foreground">
            <th scope="col" className="py-2 text-left font-medium">Cor · Tamanho</th>
            <th scope="col" className="py-2 text-center font-medium">Quantidade</th>
            {comMarcas && <><th scope="col" className="w-16 py-2 text-center font-medium">Separei</th><th scope="col" className="w-16 py-2 text-center font-medium">Confere</th></>}
          </tr></thead>
          {produtos.map(([pai, itens]) => (
            <tbody key={pai} className="divide-y divide-border">
              <tr>
                <th scope="rowgroup" className="pt-4 pb-2 text-left font-semibold">
                  {itens[0].produto}
                  {busca?.[pai]?.titulo && <BotaoCopiar texto={busca[pai].titulo} rotulo={`Copiar busca de ${itens[0].produto}`} className="ml-1 size-11 align-middle md:size-5" />}
                </th>
                <td className="pt-4 pb-2 text-center text-caption tabular-nums">{fmtInt(itens.reduce((a, i) => a + i.quantidade, 0))} un.</td>
                {comMarcas && (['separar', 'conferir'] as const).map((q) => <td key={q} className="pt-4 pb-2 text-center">{caixa(q, itens, `tudo de ${itens[0].produto}`)}</td>)}
              </tr>
              {itens.map((i) => {
                const rotulo = `${i.produto} ${variacaoDe(i)}`;
                return (
                  <tr key={i.codigo}>
                    <td className="py-2 pr-2">
                      <span className="block">{variacaoDe(i)}</span>
                      <span className="flex items-center gap-1 text-caption tabular-nums">#{numeroAnuncio(i)}<BotaoCopiar texto={numeroAnuncio(i)} rotulo={`Copiar o número do anúncio de ${rotulo}`} className="size-11 md:size-5" /></span>
                      {falta.has(i.codigo) && <span className="block text-xs text-danger">Só {fmtInt(estoque.get(i.codigo) ?? 0)} em casa</span>}
                    </td>
                    <td className="py-2"><span className="flex justify-center"><CampoQtd quantidade={i.quantidade} plano={plano} rotulo={rotulo} bloqueado={bloqueado || despachado}
                      onMudar={(n, visto) => (n === 0 && visto.status === 'reservado' ? setConfirmar({ tipo: 'tirar', visto, item: i }) : void mudar(i, n, visto))} /></span></td>
                    {comMarcas && (['separar', 'conferir'] as const).map((q) => <td key={q} className="py-2 text-center">{caixa(q, [i], rotulo)}</td>)}
                  </tr>
                );
              })}
              {!despachado && !!fora.get(pai)?.length && (
                <tr><td colSpan={reservado ? 4 : 2} className="py-1">
                  <details>
                    <summary className="flex min-h-11 cursor-pointer items-center text-caption md:min-h-8">Pôr outra cor ou tamanho ({fmtInt(fora.get(pai)!.length)})</summary>
                    <ul className="flex flex-col gap-2 pb-2">
                      {fora.get(pai)!.map((f) => (
                        <li key={f.codigo} className="flex items-center justify-between gap-2">
                          <span>{variacaoDe(f)} <span className="text-caption">{fmtInt(f.casa)} em casa</span></span>
                          <CampoQtd quantidade={0} plano={plano} rotulo={`${itens[0].produto} ${variacaoDe(f)}`} bloqueado={bloqueado}
                            onMudar={(n) => void rodar(async () => { const r = await onAdicionar(f.codigo, n); toast.success(`Salvo no plano nº ${r.numero}.`); })} />
                        </li>
                      ))}
                    </ul>
                    {reservado && <p className="text-caption">Este plano já está reservado: o que você puser aqui vai para um plano em rascunho.</p>}
                  </details>
                </td></tr>
              )}
            </tbody>
          ))}
        </table>
        {!despachado && <p className="text-caption">{reservado ? 'Contou menos? Diminua a quantidade: a linha volta para separar e conferir.' : 'Coloque 0 para tirar um item do plano.'}</p>}
      </div>

      <SheetFooter className="gap-3 border-t border-border">
        {erro && <p role="alert" className="rounded-md bg-danger/10 px-3 py-2 text-sm text-danger">{erro}</p>}
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
          {despachado
            ? <Button variant="ghost" className="h-11 md:h-9 sm:mr-auto" disabled={bloqueado} onClick={() => setConfirmar({ tipo: 'desfazer_despacho', visto: plano })}>Desfazer despacho</Button>
            : <Button variant="ghost" className="h-11 text-danger md:h-9 sm:mr-auto" disabled={bloqueado} onClick={() => setConfirmar({ tipo: 'cancelar', visto: plano })}>Cancelar plano</Button>}
          <Button variant="outline" className="h-11 md:h-9" disabled={falhou} onClick={() => void exportar()}><Download className="h-4 w-4" aria-hidden />Baixar relatório</Button>
          {etapa === 'conferido' && <Button className="h-11 md:h-9" disabled={bloqueado || falta.size > 0 || numeroVelho.size > 0 || remessaPorSalvar} onClick={() => setConfirmar({ tipo: 'despachar', visto: plano })}>Despachar</Button>}
          {plano.status === 'rascunho' && <Button className="h-11 md:h-9" disabled={bloqueado || falta.size > 0 || numeroVelho.size > 0} onClick={() => setConfirmar({ tipo: 'reservar', visto: plano })}>Reservar</Button>}
        </div>
      </SheetFooter>

      <AlertDialog open={confirmar !== null} onOpenChange={(o) => { if (!o) setConfirmar(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmar?.tipo === 'reservar' ? `Reservar ${fmtInt(totalPlano(confirmar.visto))} un.?`
              : confirmar?.tipo === 'despachar' ? `Despachar ${fmtInt(totalPlano(confirmar.visto))} un.?`
              : confirmar?.tipo === 'desfazer_despacho' ? 'O caminhão não levou?'
              : confirmar?.tipo === 'tirar' ? `Tirar ${confirmar.item.produto} ${variacaoDe(confirmar.item)}?` : `Cancelar o plano nº ${plano.numero}?`}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmar?.tipo === 'reservar'
                ? `O PubliAI tira estas peças da venda no Mercado Livre e as quantidades só diminuem.${zeraVenda ? ` Em ${zeraVenda} ${zeraVenda === 1 ? 'produto' : 'produtos'}, alguma cor ou tamanho fica sem venda até o Full receber.` : ''}`
                : confirmar?.tipo === 'despachar'
                  ? `O PubliAI confere no Mercado Livre se as peças do envio ${confirmar.visto.remessa_ml} estão fora da venda. Só entregue ao caminhão depois que o plano mostrar "A caminho do Full".`
                : confirmar?.tipo === 'desfazer_despacho'
                  ? 'O plano volta para conferido. As peças continuam reservadas e fora da venda.'
                : confirmar?.tipo === 'tirar'
                  ? `Confirme que ${confirmar.item.quantidade === 1 ? 'a peça voltou' : `as ${fmtInt(confirmar.item.quantidade)} peças voltaram`} para o lugar.${confirmar.visto.remessa_ml ? ' Tire também do envio no painel do Mercado Livre. O plano volta para conferir.' : ''}`
                : `${confirmar?.visto.status === 'reservado' ? 'Confirme que as peças voltaram para o lugar. ' : ''}${confirmar?.visto.remessa_ml ? 'Cancele também o envio no painel do Mercado Livre. ' : ''}${confirmar?.visto.status === 'reservado' ? 'As peças voltam para a venda.' : 'Os produtos ficam livres para outro plano.'}`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-11 md:h-9">Voltar</AlertDialogCancel>
            <AlertDialogAction className="h-11 md:h-9" disabled={bloqueado} onClick={() => {
              if (!confirmar || bloqueado) return;
              if (confirmar.tipo === 'reservar') void rodar(() => acao(plano.id, 'reservar', { versao: confirmar.visto.versao }), 'Plano reservado. Pode separar as peças.');
              else if (confirmar.tipo === 'despachar') void rodar(() => acao(plano.id, 'despachar', vistoDe(confirmar.visto)), 'Envio despachado. Pode entregar ao caminhão.');
              else if (confirmar.tipo === 'desfazer_despacho') void rodar(() => acao(plano.id, 'desfazer_despacho', vistoDe(confirmar.visto)), 'Despacho desfeito.');
              else if (confirmar.tipo === 'tirar') void mudar(confirmar.item, 0, confirmar.visto);
              else void rodar(() => acao(plano.id, 'cancelar', vistoDe(confirmar.visto)), 'Plano cancelado.').then((ok) => { if (ok) onFechar(); });
            }}>{confirmar?.tipo === 'reservar' ? 'Reservar' : confirmar?.tipo === 'despachar' ? 'Despachar' : confirmar?.tipo === 'desfazer_despacho' ? 'Desfazer despacho' : confirmar?.tipo === 'tirar' ? 'Tirar do plano' : 'Cancelar plano'}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export function PlanosFull({ planos, busca, fora, onAdicionar, aberto, onAbrir, estoque, anuncio, situacoes, acao, pendente, falhou }: {
  planos: PlanoFull[]; busca: Busca; fora: Fora; onAdicionar: Adicionar; aberto: string | null; onAbrir: (id: string | null) => void; estoque: ReadonlyMap<string, number>;
  anuncio: ReadonlyMap<string, string | null>; situacoes: Record<string, SituacaoFull>; acao: Acao; pendente: boolean; falhou: boolean;
}) {
  const plano = planos.find((p) => p.id === aberto);
  return (
    <>
      {planos.length > 0 && (
        <section aria-label="Planos de envio abertos" className="flex flex-wrap gap-2">
          {planos.map((p) => {
            const etapa = etapaDe(p);
            const falta = itensEmFalta(p, estoque).length;
            return (
              <button key={p.id} type="button" onClick={() => onAbrir(p.id)}
                className={cn('flex min-h-11 items-center gap-3 rounded-xl bg-card px-4 py-2 text-left text-sm shadow-sm ring-1 ring-foreground/5 outline-none transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring', falta > 0 && 'ring-danger')}>
                <ClipboardCheck className="h-4 w-4 text-muted-foreground" aria-hidden />
                <span className="font-medium">Plano nº {p.numero}</span>
                <StatusPill tone={TOM[etapa]}>{ROTULO_ETAPA[etapa]}</StatusPill>
                <span className="tabular-nums text-muted-foreground">{fmtInt(totalPlano(p))} un.</span>
                {falta > 0 && <span className="text-danger">falta em {fmtInt(falta)} {falta === 1 ? 'item' : 'itens'}</span>}
              </button>
            );
          })}
        </section>
      )}
      <Sheet open={!!plano} onOpenChange={(o) => { if (!o) onAbrir(null); }}>
        <SheetContent onOpenAutoFocus={(e) => e.preventDefault()} className="w-full gap-0 sm:max-w-xl">
          {plano && <Corpo key={`${plano.id}|${plano.remessa_ml}`} plano={plano} busca={busca} fora={fora} onAdicionar={onAdicionar} estoque={estoque} anuncio={anuncio} situacoes={situacoes} acao={acao} pendente={pendente} falhou={falhou} onFechar={() => onAbrir(null)} />}
        </SheetContent>
      </Sheet>
    </>
  );
}
