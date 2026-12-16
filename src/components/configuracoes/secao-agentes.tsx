import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { StatusPill } from '@/components/ui/status-pill';
import { BotaoCopiar } from '@/components/ui/botao-copiar';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { instrucoesPorCliente } from '@/lib/agentes-clientes';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  MCP_URL, alterarPermissoesAgente, criarConexaoAgente, useAgenteConexoes, useChamadasConexao, useInvalidarConexoes, useRevogarConexao,
  type ConexaoAgente, type ConexaoCriada, type PermissaoAgente, type Validade,
} from '@/hooks/useAgenteConexoes';
import { LinhasCarregando, SettingsGroup, SettingsRow } from './settings-row';

const fmtData = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' }).format(new Date(iso));

function situacao(c: ConexaoAgente): 'ativa' | 'revogada' | 'expirada' {
  if (c.revogada_em) return 'revogada';
  if (c.expira_em === null) return 'ativa';
  return new Date(c.expira_em).getTime() > Date.now() ? 'ativa' : 'expirada';
}
const PILL = {
  ativa: <StatusPill tone="success">Ativa</StatusPill>,
  expirada: <StatusPill tone="warning">Expirada</StatusPill>,
  revogada: <StatusPill tone="neutral">Revogada</StatusPill>,
};

const ROTULO_PERMISSAO: Record<PermissaoAgente, string> = { margens: 'Margens', catalogo: 'Catálogo', vendas: 'Vendas', ads: 'Ads', pedir_preco: 'Pedir preço', estoque_leitura: 'Estoque' };
const TODAS: PermissaoAgente[] = ['margens', 'catalogo', 'vendas', 'ads', 'pedir_preco', 'estoque_leitura'];
// Padrão da criação e do espelho do banco: `vendas`, `ads`, `pedir_preco` e `estoque_leitura` nunca vêm marcadas (Emendas 7 a 9, ADR-0214).
const PADRAO: PermissaoAgente[] = ['margens', 'catalogo'];

/** Os checkboxes de permissão (criação e edição), com o que `catalogo` não protege (Emenda 6). */
function CampoPermissoes({ valor, onChange, desabilitado }: { valor: PermissaoAgente[]; onChange: (v: PermissaoAgente[]) => void; desabilitado?: boolean }) {
  const id = useId();
  const alternar = (p: PermissaoAgente, marcado: boolean) =>
    onChange(TODAS.filter((x) => (x === p ? marcado : valor.includes(x))));
  return (
    <fieldset className="flex flex-col gap-2" disabled={desabilitado}>
      <legend className="mb-1 text-sm font-medium">Permissões</legend>
      <div className="flex items-center gap-2 text-sm">
        <Checkbox id={`${id}-margens`} checked={valor.includes('margens')} onCheckedChange={(v) => alternar('margens', v === true)} />
        <label htmlFor={`${id}-margens`}>Margem de anúncios (consulta, simulação e comparação)</label>
      </div>
      <div className="flex items-center gap-2 text-sm">
        <Checkbox id={`${id}-catalogo`} checked={valor.includes('catalogo')} onCheckedChange={(v) => alternar('catalogo', v === true)} />
        <label htmlFor={`${id}-catalogo`}>Catálogo inteiro (consome a cota diária da loja)</label>
      </div>
      <div className="flex items-center gap-2 text-sm">
        <Checkbox id={`${id}-vendas`} checked={valor.includes('vendas')} onCheckedChange={(v) => alternar('vendas', v === true)} />
        <label htmlFor={`${id}-vendas`}>Vendas e lucro (faturamento, lucro e o resumo do dia)</label>
      </div>
      <p className="text-xs text-muted-foreground">Mostra faturamento e lucro ao agente. Só vale enquanto quem criou a chave for administrador da loja.</p>
      <div className="flex items-center gap-2 text-sm">
        <Checkbox id={`${id}-ads`} checked={valor.includes('ads')} onCheckedChange={(v) => alternar('ads', v === true)} />
        <label htmlFor={`${id}-ads`}>Ads (gasto, retorno e ROAS mínimo)</label>
      </div>
      <p className="text-xs text-muted-foreground">Mostra gasto e receita atribuída do Ads, que são dados financeiros.</p>
      <div className="flex items-center gap-2 text-sm">
        <Checkbox id={`${id}-pedir_preco`} checked={valor.includes('pedir_preco')} onCheckedChange={(v) => alternar('pedir_preco', v === true)} />
        <label htmlFor={`${id}-pedir_preco`}>Pedir mudança de preço (o agente prepara; um administrador aprova no app)</label>
      </div>
      <div className="flex items-center gap-2 text-sm">
        <Checkbox id={`${id}-estoque_leitura`} checked={valor.includes('estoque_leitura')} onCheckedChange={(v) => alternar('estoque_leitura', v === true)} />
        <label htmlFor={`${id}-estoque_leitura`}>Estoque (saldo, o que comprar e valor parado)</label>
      </div>
      <p className="text-xs text-muted-foreground">Sem 'Catálogo inteiro', o agente ainda consulta anúncios um a um e gasta a mesma cota diária.</p>
    </fieldset>
  );
}

function DialogPermissoes({ conexao, onFechar }: { conexao: ConexaoAgente | null; onFechar: () => void }) {
  const invalidar = useInvalidarConexoes();
  const [valor, setValor] = useState<PermissaoAgente[]>(PADRAO);
  const [salvando, setSalvando] = useState(false);
  useEffect(() => { if (conexao) setValor(conexao.permissoes); }, [conexao]);

  async function salvar() {
    if (!conexao) return;
    setSalvando(true);
    try {
      await alterarPermissoesAgente(conexao.id, valor);
      void invalidar();
      onFechar();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível alterar as permissões.');
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Dialog open={!!conexao} onOpenChange={(v) => { if (!v && !salvando) onFechar(); }}>
      <DialogContent processando={salvando}>
        <DialogHeader>
          <DialogTitle>Permissões de “{conexao?.nome}”</DialogTitle>
          <DialogDescription>A mudança vale a partir da próxima chamada do agente.</DialogDescription>
        </DialogHeader>
        <CampoPermissoes valor={valor} onChange={setValor} desabilitado={salvando} />
        <DialogFooter>
          <Button type="button" variant="outline" disabled={salvando} onClick={onFechar}>Cancelar</Button>
          <Button type="button" disabled={salvando || valor.length === 0} onClick={() => void salvar()}>Salvar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Seção "Agentes" (ADR-0210, fatia 1): só admin fora de sessão de suporte, com o módulo `agentes`. */
export function SecaoAgentes() {
  const { data, isLoading, isError } = useAgenteConexoes();
  const [novaAberta, setNovaAberta] = useState(false);
  const [revogando, setRevogando] = useState<ConexaoAgente | null>(null);
  const [vendo, setVendo] = useState<ConexaoAgente | null>(null);
  const [editando, setEditando] = useState<ConexaoAgente | null>(null);
  const [verRevogadas, setVerRevogadas] = useState(false);
  const revogar = useRevogarConexao();
  const nRevogadas = data?.filter((c) => c.revogada_em).length ?? 0;
  const visiveis = data?.filter((c) => verRevogadas || !c.revogada_em);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-end">
        <Button size="sm" onClick={() => setNovaAberta(true)}>Nova conexão</Button>
      </div>

      <SettingsGroup
        titulo="Conexões de agentes"
        descricao="Cada conexão dá a um agente de IA (Claude, ChatGPT e afins) acesso de leitura às margens desta loja e, se a chave permitir, a preparar pedidos de preço para um administrador aprovar."
      >
        {isLoading && <LinhasCarregando linhas={2} />}
        {isError && <p className="px-4 py-3.5 text-sm text-destructive">Não foi possível carregar as conexões.</p>}
        {visiveis && visiveis.length === 0 && (
          <p className="px-4 py-3.5 text-sm text-muted-foreground">
            {nRevogadas > 0 ? 'Nenhuma conexão ativa.' : 'Nenhuma conexão criada.'}
          </p>
        )}
        {visiveis?.map((c) => {
          const s = situacao(c);
          return (
            <SettingsRow
              key={c.id}
              titulo={c.nome}
              descricao={`Chave pai_${c.prefixo}_… · ${c.expira_em ? `Validade até ${fmtData(c.expira_em)}` : 'Vale até revogar'} · Último uso: ${c.ultimo_uso_em ? fmtData(c.ultimo_uso_em) : 'nunca'} · Permissões: ${c.permissoes.map((p) => ROTULO_PERMISSAO[p]).join(', ').replace(/, ([^,]*)$/, ' e $1')}`}
              estado={PILL[s]}
            >
              <Button size="sm" variant="ghost" onClick={() => setVendo(c)}>Ver chamadas</Button>
              {s === 'ativa' && (
                <Button size="sm" variant="outline" onClick={() => setEditando(c)}>Permissões</Button>
              )}
              {s === 'ativa' && (
                <Button size="sm" variant="outline" onClick={() => setRevogando(c)}>Revogar</Button>
              )}
            </SettingsRow>
          );
        })}
      </SettingsGroup>

      {nRevogadas > 0 && (
        <div className="flex justify-center">
          <Button size="sm" variant="ghost" onClick={() => setVerRevogadas((v) => !v)}>
            {verRevogadas ? 'Ocultar revogadas' : `Mostrar revogadas (${nRevogadas})`}
          </Button>
        </div>
      )}

      <DialogNovaConexao aberto={novaAberta} onFechar={() => setNovaAberta(false)} />

      <AlertDialog open={!!revogando} onOpenChange={(v) => { if (!v) setRevogando(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revogar “{revogando?.nome}”?</AlertDialogTitle>
            <AlertDialogDescription>
              O agente que usa esta chave perde o acesso na hora. Não dá para desfazer: para voltar, crie uma conexão nova.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                if (!revogando) return;
                revogar.mutate(revogando.id, {
                  onError: (e) => toast.error(e instanceof Error ? e.message : 'Não foi possível revogar a conexão.'),
                });
              }}
            >
              Revogar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <DialogPermissoes conexao={editando} onFechar={() => setEditando(null)} />
      <DialogChamadas conexao={vendo} onFechar={() => setVendo(null)} />
    </div>
  );
}

export function DialogNovaConexao({ aberto, onFechar }: { aberto: boolean; onFechar: () => void }) {
  const invalidar = useInvalidarConexoes();
  const [nome, setNome] = useState('');
  const [dias, setDias] = useState<Validade>(null);
  const [permissoes, setPermissoes] = useState<PermissaoAgente[]>(PADRAO);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  // A chave vive só aqui, em estado local: sai da memória do React ao fechar (nem React Query, nem localStorage).
  const [criada, setCriada] = useState<ConexaoCriada | null>(null);
  const [copiado, setCopiado] = useState(false);
  // Cada fechamento abre uma "sessão" nova: resposta que chega depois de fechar não grava a chave.
  const sessao = useRef(0);
  useEffect(() => { if (!aberto) sessao.current += 1; }, [aberto]);

  function fechar() {
    sessao.current += 1;
    setNome(''); setDias(null); setPermissoes(PADRAO); setErro(null); setCriada(null); setCopiado(false); setEnviando(false);
    onFechar();
  }

  async function enviar(e: FormEvent) {
    e.preventDefault();
    const minha = sessao.current;
    setEnviando(true); setErro(null);
    try {
      const r = await criarConexaoAgente(nome.trim(), dias, permissoes);
      void invalidar();
      if (minha === sessao.current) setCriada(r);
    } catch (err) {
      if (minha === sessao.current) setErro(err instanceof Error ? err.message : 'Não foi possível criar a conexão.');
    } finally {
      if (minha === sessao.current) setEnviando(false);
    }
  }

  async function copiar(texto: string) {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
    } catch {
      toast.error('Não foi possível copiar. Selecione o texto e copie manualmente.');
    }
  }

  // Enviando: nada fecha (a chave ficaria órfã). Com a chave na tela: só "Concluir" fecha.
  const travado = enviando || !!criada;
  return (
    <Dialog open={aberto} onOpenChange={(v) => { if (!v && !travado) fechar(); }}>
      <DialogContent
        className={criada ? 'sm:max-w-2xl' : undefined}
        processando={enviando}
        showCloseButton={!travado}
        onInteractOutside={(e) => { if (travado) e.preventDefault(); }}
        onEscapeKeyDown={(e) => { if (travado) e.preventDefault(); }}
      >
        {criada ? (
          <>
            <DialogHeader>
              <DialogTitle>Conexão criada</DialogTitle>
              <DialogDescription>Escolha o agente e copie cada campo. A chave não será exibida de novo.</DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-3">
              <div>
                <label htmlFor="agente-chave" className="mb-1 block text-xs font-medium text-muted-foreground">Chave</label>
                <div className="flex gap-2">
                  <Input id="agente-chave" readOnly value={criada.chave} className="font-mono text-xs" onFocus={(e) => e.target.select()} />
                  <Button type="button" variant="outline" size="sm" onClick={() => void copiar(criada.chave)}>
                    {copiado ? 'Copiado' : 'Copiar'}
                  </Button>
                </div>
                <p className="mt-1.5 text-xs font-medium text-warning">Esta chave não será exibida de novo.</p>
              </div>
              <InstrucoesClientes chave={criada.chave} />
            </div>
            <DialogFooter>
              <Button type="button" onClick={fechar}>Concluir</Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={(e) => void enviar(e)} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>Nova conexão</DialogTitle>
              <DialogDescription>Dê um nome para reconhecer o agente depois.</DialogDescription>
            </DialogHeader>
            <div>
              <label htmlFor="agente-nome" className="mb-1 block text-sm font-medium">Nome</label>
              <Input id="agente-nome" value={nome} maxLength={60} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Claude do Diego" />
            </div>
            <div>
              <label htmlFor="agente-validade" className="mb-1 block text-sm font-medium">Validade</label>
              <Select value={dias === null ? 'revogar' : String(dias)} onValueChange={(v) => setDias(v === 'revogar' ? null : Number(v) as Validade)}>
                <SelectTrigger id="agente-validade" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="revogar">Até revogar</SelectItem>
                  <SelectItem value="30">30 dias</SelectItem>
                  <SelectItem value="90">90 dias</SelectItem>
                  <SelectItem value="365">365 dias</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <CampoPermissoes valor={permissoes} onChange={setPermissoes} />
            {erro && <p className="text-sm text-destructive">{erro}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={enviando} onClick={fechar}>Cancelar</Button>
              <Button type="submit" disabled={enviando || !nome.trim() || permissoes.length === 0}>Criar</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Uma aba por cliente validado (Emenda 1): cada campo pronto para colar. ChatGPT fica de fora (só OAuth). */
function InstrucoesClientes({ chave }: { chave: string }) {
  const clientes = instrucoesPorCliente(chave, MCP_URL);
  return (
    <Tabs defaultValue={clientes[0].id}>
      <TabsList>
        {clientes.map((c) => <TabsTrigger key={c.id} value={c.id}>{c.nome}</TabsTrigger>)}
      </TabsList>
      {clientes.map((c) => (
        <TabsContent key={c.id} value={c.id} className="flex flex-col gap-2.5 pt-2">
          {c.passos.map((p, i) => (
            <div key={i}>
              <p className="mb-1 text-xs text-muted-foreground">{p.texto}</p>
              {p.valor && (
                <div className="flex items-start gap-2">
                  <code className="min-w-0 flex-1 break-all rounded-md border bg-muted/40 px-2.5 py-1.5 font-mono text-xs">{p.valor}</code>
                  <BotaoCopiar texto={p.valor} rotulo="Copiar campo" />
                </div>
              )}
            </div>
          ))}
        </TabsContent>
      ))}
      <p className="pt-1 text-xs text-muted-foreground">ChatGPT ainda não conecta com chave (exige login OAuth).</p>
    </Tabs>
  );
}

// Nomes gravados pela edge `agentes` (`_shared/agentes/mcp.ts`); fora do mapa aparece como veio.
const FERRAMENTAS: Record<string, string> = {
  publiai_loja: 'Loja',
  publiai_margem_anuncio: 'Margem do anúncio',
  publiai_margens_catalogo: 'Margens do catálogo',
  publiai_simular_margem: 'Simulação de preço',
  publiai_comparar_precos: 'Comparação de preços',
  publiai_meu_dia: 'Meu dia',
  publiai_vendas: 'Vendas',
  publiai_ads_periodo: 'Ads do período',
  publiai_ads_anuncio: 'Ads do anúncio',
  publiai_ads_abaixo_do_minimo: 'Ads abaixo do ROAS mínimo',
  desconhecida: 'Ferramenta desconhecida',
};
const RESULTADOS: Record<string, string> = {
  ok: 'Concluída',
  nao_encontrado: 'Não encontrado',
  candidatos: 'Vários resultados',
  erro: 'Erro',
  limite_tarifas: 'Limite diário atingido',
  limite_vendas: 'Limite diário atingido',
  volume_alto: 'Volume alto demais',
  indisponivel: 'Indisponível',
};

function DialogChamadas({ conexao, onFechar }: { conexao: ConexaoAgente | null; onFechar: () => void }) {
  const { data, isLoading, isError } = useChamadasConexao(conexao?.id ?? null);
  return (
    <Dialog open={!!conexao} onOpenChange={(v) => { if (!v) onFechar(); }}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Chamadas de “{conexao?.nome}”</DialogTitle>
          <DialogDescription>As 50 mais recentes.</DialogDescription>
        </DialogHeader>
        {isLoading && <LinhasCarregando linhas={2} />}
        {isError && <p className="text-sm text-destructive">Não foi possível carregar as chamadas.</p>}
        {data && data.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma chamada registrada.</p>}
        {data && data.length > 0 && (
          <div className="max-h-96 overflow-auto">
            <Table>
              <TableHeader>
                <TableRow><TableHead>Data</TableHead><TableHead>Ferramenta</TableHead><TableHead>Alvo</TableHead><TableHead>Resultado</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {data.map((c, i) => (
                  <TableRow key={i}>
                    <TableCell className="whitespace-nowrap">{fmtData(c.criado_em)}</TableCell>
                    <TableCell>{FERRAMENTAS[c.ferramenta] ?? c.ferramenta}</TableCell>
                    <TableCell>{c.alvo ?? '—'}</TableCell>
                    <TableCell>{RESULTADOS[c.resultado] ?? c.resultado}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
