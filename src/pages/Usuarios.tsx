import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { History, Send } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import { useEnviarTesteTelegram } from '@/hooks/useConfiguracoes';
import { MENU_KEYS, type MenuKey } from '@/lib/menus';
import { CATEGORIAS_NOTIFICACAO, CATEGORIAS_SO_ADMIN, CATEGORIA_LABEL, CATEGORIA_DESCRICAO, type CategoriaNotificacao } from '@/lib/notificacoes-categorias';
import { PageHeader } from '@/components/ui/page-header';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from '@/components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';

const MENU_LABEL: Record<MenuKey, string> = {
  dashboard: 'Dashboard', lotes: 'Lotes', revisao: 'Revisão', publicados: 'Publicados', promocoes: 'Promoções',
  estoque: 'Estoque', reposicao: 'Reposição', pulse: 'Pulse', vitrine: 'Vitrine', ads: 'Ads',
  faturamento: 'Faturamento', financeiro: 'Financeiro', viabilidade: 'Viabilidade',
  canais: 'Canais', configuracoes: 'Configurações', usuarios: 'Usuários',
};

interface UserRow {
  id: string;
  email: string | null;
  nome: string;
  is_admin: boolean;
  is_active: boolean;
  allowed_menus: string[];
  permissoes?: string[];
  telegram_chat_id: string | null;
  telegram_categorias: string[];
}

async function callUsuarios(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke('usuarios', { body });
  if (error) {
    // Em respostas não-2xx o invoke não popula `data`; a mensagem real está no corpo (error.context).
    let msg = error.message;
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === 'function') {
      try {
        const j = await ctx.json();
        if (j?.error) msg = j.error;
      } catch {
        /* mantém error.message */
      }
    }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

function MenuChecklist({ value, onChange, disabled }: { value: string[]; onChange: (v: string[]) => void; disabled?: boolean }) {
  function toggle(key: string, on: boolean) {
    onChange(on ? [...value, key] : value.filter((k) => k !== key));
  }
  return (
    <div className="grid grid-cols-2 gap-2">
      {MENU_KEYS.map((key) => (
        <label key={key} className={`flex items-center gap-2 text-sm ${disabled ? 'opacity-60' : ''}`}>
          <Checkbox checked={value.includes(key)} disabled={disabled} onCheckedChange={(c) => toggle(key, c === true)} />
          {MENU_LABEL[key]}
        </label>
      ))}
    </div>
  );
}

/**
 * `semCabecalho`: montada como a seção "Membros e acessos" de /configuracoes, que já traz o
 * próprio título e o próprio padding. Opcional e com default seguro — a página continua
 * idêntica quando renderizada sozinha.
 */
export default function Usuarios({ semCabecalho = false }: { semCabecalho?: boolean } = {}) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [editUser, setEditUser] = useState<UserRow | null>(null);
  const [editNotif, setEditNotif] = useState<UserRow | null>(null);
  const [reenviando, setReenviando] = useState<Set<string>>(new Set());

  const { data: usuarios = [], isLoading } = useQuery({
    queryKey: ['profiles'],
    queryFn: async (): Promise<UserRow[]> => {
      const { data, error } = await supabase
        .from('profiles')
        .select('id,email,nome,is_admin,is_active,allowed_menus,permissoes,telegram_chat_id,telegram_categorias')
        .order('created_at');
      if (error) throw error;
      return data as UserRow[];
    },
  });

  // Quem ainda não aceitou o convite (e-mail não confirmado no Auth) — só a edge enxerga auth.users.
  const { data: pendentes = [] } = useQuery({
    queryKey: ['convites-pendentes'],
    queryFn: async (): Promise<string[]> => (await callUsuarios({ action: 'convites_pendentes' })).ids ?? [],
  });

  async function run(body: Record<string, unknown>, sucesso: string): Promise<boolean> {
    try {
      await callUsuarios(body);
      toast.success(sucesso);
      await qc.invalidateQueries({ queryKey: ['profiles'] });
      await qc.invalidateQueries({ queryKey: ['convites-pendentes'] });
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Falha na operação');
      return false;
    }
  }

  return (
    <div className={semCabecalho ? '' : 'mx-auto max-w-4xl p-4 lg:p-6'}>
      {semCabecalho ? (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Button asChild variant="outline">
            <Link to="/suporte"><History aria-hidden="true" />Histórico de suporte</Link>
          </Button>
          <Button onClick={() => setInviteOpen(true)}>Convidar usuário</Button>
        </div>
      ) : (
        <PageHeader
          title="Usuários"
          subtitle="Convide membros e defina quais menus cada um acessa."
          actions={
            <>
              <Button asChild variant="outline">
                <Link to="/suporte"><History aria-hidden="true" />Histórico de suporte</Link>
              </Button>
              <Button onClick={() => setInviteOpen(true)}>Convidar usuário</Button>
            </>
          }
        />
      )}

      <Card className="mt-4 overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Usuário</TableHead>
              <TableHead>Menus</TableHead>
              <TableHead>Notificações</TableHead>
              <TableHead>Admin</TableHead>
              <TableHead title="ADR-0222: cria kits sem ser admin. Gerenciar, encerrar e refazer kit seguem só admin.">Criar kits</TableHead>
              <TableHead>Ativo</TableHead>
              <TableHead className="text-right">Ações</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow><TableCell colSpan={7} className="text-sm text-muted-foreground">Carregando…</TableCell></TableRow>
            ) : usuarios.map((u) => {
              const isSelf = u.id === user?.id;
              return (
                <TableRow key={u.id}>
                  <TableCell>
                    <div className="font-medium">{u.nome || '—'}</div>
                    <div className="text-xs text-muted-foreground">{u.email}</div>
                    {pendentes.includes(u.id) && <Badge variant="outline" className="mt-1">Convite pendente</Badge>}
                  </TableCell>
                  <TableCell>
                    {u.is_admin ? (
                      <span className="text-xs text-muted-foreground">todos</span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {u.allowed_menus.length === 0
                          ? <span className="text-xs text-muted-foreground">nenhum</span>
                          : u.allowed_menus.map((m) => <Badge key={m} variant="secondary">{MENU_LABEL[m as MenuKey] ?? m}</Badge>)}
                      </div>
                    )}
                  </TableCell>
                  <TableCell>
                    {!u.telegram_chat_id
                      ? <span className="text-xs text-muted-foreground">sem chat</span>
                      : u.telegram_categorias.length === 0
                        ? <span className="text-xs text-muted-foreground">nenhuma</span>
                        : (
                          <div className="flex flex-wrap gap-1">
                            {u.telegram_categorias.map((c) => (
                              <Badge key={c} variant="secondary">{CATEGORIA_LABEL[c as CategoriaNotificacao] ?? c}</Badge>
                            ))}
                          </div>
                        )}
                  </TableCell>
                  <TableCell>
                    <Switch
                      checked={u.is_admin}
                      disabled={isSelf}
                      onCheckedChange={(c) => run({ action: 'set_admin', id: u.id, is_admin: c }, 'Permissão de admin atualizada')}
                    />
                  </TableCell>
                  <TableCell>
                    {/* ADR-0222: admin já cria kits; o interruptor só vale para quem não é admin. */}
                    <Switch
                      aria-label="Pode criar kits"
                      checked={u.is_admin || (u.permissoes ?? []).includes('criar_kits')}
                      disabled={u.is_admin}
                      onCheckedChange={(c) => run(
                        { action: 'set_permissoes', id: u.id, permissoes: c ? [...(u.permissoes ?? []), 'criar_kits'] : (u.permissoes ?? []).filter((p) => p !== 'criar_kits') },
                        c ? 'Pode criar kits' : 'Não pode mais criar kits',
                      )}
                    />
                  </TableCell>
                  <TableCell>
                    <Switch
                      checked={u.is_active}
                      disabled={isSelf}
                      onCheckedChange={(c) => run({ action: 'set_active', id: u.id, is_active: c }, 'Status atualizado')}
                    />
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-2">
                      {pendentes.includes(u.id) && (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={reenviando.has(u.id)}
                          onClick={async () => {
                            setReenviando((s) => new Set(s).add(u.id));
                            await run({ action: 'resend_invite', id: u.id }, `Convite reenviado para ${u.email}`);
                            setReenviando((s) => { const n = new Set(s); n.delete(u.id); return n; });
                          }}
                        >
                          {reenviando.has(u.id) ? 'Reenviando…' : 'Reenviar convite'}
                        </Button>
                      )}
                      <Button variant="outline" size="sm" onClick={() => setEditNotif(u)}>
                        Notificações
                      </Button>
                      <Button variant="outline" size="sm" disabled={u.is_admin} onClick={() => setEditUser(u)}>
                        Editar menus
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>

      <InviteDialog open={inviteOpen} onOpenChange={setInviteOpen} onSubmit={run} />
      <EditMenusDialog user={editUser} onClose={() => setEditUser(null)} onSubmit={run} />
      <NotificacoesDialog user={editNotif} onClose={() => setEditNotif(null)} onSubmit={run} />
    </div>
  );
}

function InviteDialog({ open, onOpenChange, onSubmit }: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onSubmit: (body: Record<string, unknown>, sucesso: string) => Promise<boolean>;
}) {
  const [email, setEmail] = useState('');
  const [nome, setNome] = useState('');
  const [menus, setMenus] = useState<string[]>([]);
  const [admin, setAdmin] = useState(false);
  const [enviando, setEnviando] = useState(false);

  // Admin vê tudo: ao ligar, marca (e trava) todos os menus.
  function toggleAdmin(on: boolean) {
    setAdmin(on);
    if (on) setMenus([...MENU_KEYS]);
  }

  async function enviar() {
    setEnviando(true);
    const ok = await onSubmit({ action: 'invite', email, nome, allowed_menus: menus, is_admin: admin }, 'Convite enviado');
    setEnviando(false);
    if (ok) {
      setEmail(''); setNome(''); setMenus([]); setAdmin(false);
      onOpenChange(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>Convidar usuário</DialogTitle></DialogHeader>
        <div className="flex flex-col gap-3">
          <Input type="email" placeholder="email@empresa.com" value={email} onChange={(e) => setEmail(e.target.value)} />
          <Input placeholder="Nome" value={nome} onChange={(e) => setNome(e.target.value)} />
          <label htmlFor="convite-admin" className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-sm">
            <span className="font-medium">Administrador <span className="font-normal text-muted-foreground">(acesso total a todos os menus)</span></span>
            <Switch id="convite-admin" checked={admin} onCheckedChange={toggleAdmin} />
          </label>
          <div>
            <div className="mb-2 text-sm font-medium">Menus</div>
            <MenuChecklist value={menus} onChange={setMenus} disabled={admin} />
          </div>
        </div>
        <DialogFooter>
          <Button onClick={enviar} disabled={!email || enviando}>{enviando ? 'Enviando…' : 'Enviar convite'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function NotificacoesDialog({ user, onClose, onSubmit }: {
  user: UserRow | null;
  onClose: () => void;
  onSubmit: (body: Record<string, unknown>, sucesso: string) => Promise<boolean>;
}) {
  const [chatId, setChatId] = useState('');
  const [cats, setCats] = useState<string[]>([]);
  const [carregado, setCarregado] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const teste = useEnviarTesteTelegram();

  // Sincroniza o estado local quando abre p/ outro usuário.
  if (user && carregado !== user.id) {
    setChatId(user.telegram_chat_id ?? '');
    setCats(user.telegram_categorias);
    setCarregado(user.id);
  }

  function toggle(key: string, on: boolean) {
    setCats((prev) => (on ? [...prev, key] : prev.filter((k) => k !== key)));
  }

  // Gerenciais: só admin e só chat privado (positivo) — o backend também recusa (ADR-0190).
  function motivoBloqueio(key: string): string | null {
    if (!(CATEGORIAS_SO_ADMIN as readonly string[]).includes(key)) return null;
    if (!user?.is_admin) return 'Só para admin.';
    if (chatId.trim().startsWith('-')) return 'Exige conversa privada com o bot.';
    return null;
  }
  const liberadas = CATEGORIAS_NOTIFICACAO.filter((k) => !motivoBloqueio(k));
  const marcadas = cats.filter((k) => !motivoBloqueio(k));
  const todasMarcadas = marcadas.length === liberadas.length;
  function toggleTodas(on: boolean) {
    setCats(on ? [...liberadas] : []);
  }

  function handleTeste() {
    teste.mutate(chatId.trim(), {
      onSuccess: (r) => r.ok
        ? toast.success('Mensagem de teste enviada — confira o Telegram da pessoa.')
        : toast.error('Não enviou', { description: r.erro }),
      onError: (e) => toast.error('Não enviou', { description: e instanceof Error ? e.message : String(e) }),
    });
  }

  async function salvar() {
    if (!user) return;
    setSalvando(true);
    const ok = await onSubmit(
      { action: 'update_notificacoes', id: user.id, telegram_chat_id: chatId.trim(), telegram_categorias: marcadas },
      'Notificações atualizadas',
    );
    setSalvando(false);
    if (ok) onClose();
  }

  // In-app vale sem chat para as gerenciais (D-7): só avisa se houver categoria que depende do Telegram.
  const semChat = !chatId.trim() && marcadas.some((k) => !(CATEGORIAS_SO_ADMIN as readonly string[]).includes(k));

  return (
    <Dialog open={!!user} onOpenChange={(o) => { if (!o) onClose(); }}>
      {/* Altura limitada e só o miolo rola: o Salvar fica sempre à vista (mesmo padrão do dialog-gerenciar-kit). */}
      <DialogContent className="flex max-h-[85dvh] flex-col sm:max-w-2xl">
        <DialogHeader><DialogTitle className="pr-8">Notificações Telegram — {user?.nome || user?.email}</DialogTitle></DialogHeader>
        <div className="-mx-4 flex min-h-0 flex-col gap-4 overflow-y-auto px-4">
          <div>
            <label htmlFor="notif-chat-id" className="mb-1 block text-sm font-medium">Chat ID do Telegram</label>
            <div className="flex gap-2">
              <Input
                id="notif-chat-id"
                placeholder="ex.: 123456789"
                value={chatId}
                onChange={(e) => setChatId(e.target.value)}
              />
              <Button variant="outline" onClick={handleTeste} disabled={!chatId.trim() || teste.isPending} className="shrink-0">
                <Send className="mr-1.5 h-3.5 w-3.5" />
                {teste.isPending ? 'Enviando…' : 'Enviar teste'}
              </Button>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              A pessoa fala com <code>@userinfobot</code> para saber o Chat ID e manda uma mensagem ao bot da empresa
              (sem isso o Telegram bloqueia o envio). Vazio = não recebe.
            </p>
          </div>
          <div>
            <div className="mb-2 flex items-center justify-between gap-2 border-b pb-2">
              <span className="text-sm font-medium">
                Categorias <span className="font-normal text-muted-foreground tabular-nums">· {marcadas.length} de {liberadas.length}</span>
              </span>
              <label htmlFor="notif-cat-todas" className="flex items-center gap-2 py-1.5 text-sm">
                <Checkbox id="notif-cat-todas" checked={todasMarcadas} onCheckedChange={(c) => toggleTodas(c === true)} />
                Marcar todas
              </label>
            </div>
            <div className="grid gap-1 sm:grid-cols-2">
              {CATEGORIAS_NOTIFICACAO.map((key) => {
                const bloqueio = motivoBloqueio(key);
                return (
                  <label
                    key={key}
                    htmlFor={`notif-cat-${key}`}
                    className={`flex items-start gap-2 rounded-md p-2 text-sm transition-colors ${bloqueio ? 'cursor-not-allowed' : 'cursor-pointer hover:bg-muted/50'}`}
                  >
                    <Checkbox
                      id={`notif-cat-${key}`}
                      className="mt-0.5"
                      checked={!bloqueio && cats.includes(key)}
                      disabled={!!bloqueio}
                      onCheckedChange={(c) => toggle(key, c === true)}
                    />
                    <span className="min-w-0">
                      {/* Bloqueada: só o texto esmaece; o motivo em âmbar mantém o contraste. */}
                      <span className={bloqueio ? 'opacity-60' : undefined}>
                        <span className="font-medium">{CATEGORIA_LABEL[key]}</span>
                        <span className="block text-xs leading-snug text-muted-foreground">{CATEGORIA_DESCRICAO[key]}</span>
                      </span>
                      {bloqueio && <span className="block text-xs text-amber-600 dark:text-amber-500">{bloqueio}</span>}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        </div>
        {semChat && (
          <p className="text-xs text-amber-600 dark:text-amber-500">
            Sem Chat ID este usuário não vai receber. Preencha o campo acima.
          </p>
        )}
        <DialogFooter>
          <Button onClick={salvar} disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditMenusDialog({ user, onClose, onSubmit }: {
  user: UserRow | null;
  onClose: () => void;
  onSubmit: (body: Record<string, unknown>, sucesso: string) => Promise<boolean>;
}) {
  const [menus, setMenus] = useState<string[]>([]);
  const [nome, setNome] = useState('');
  const [carregado, setCarregado] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  // Sincroniza o estado local quando abre p/ outro usuário.
  if (user && carregado !== user.id) {
    setMenus(user.allowed_menus);
    setNome(user.nome);
    setCarregado(user.id);
  }

  async function salvar() {
    if (!user) return;
    setSalvando(true);
    const ok = await onSubmit({ action: 'update_menus', id: user.id, nome, allowed_menus: menus }, 'Menus atualizados');
    setSalvando(false);
    if (ok) onClose();
  }

  return (
    <Dialog open={!!user} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Editar menus — {user?.nome || user?.email}</DialogTitle></DialogHeader>
        <div className="flex flex-col gap-3">
          <Input placeholder="Nome" value={nome} onChange={(e) => setNome(e.target.value)} />
          <MenuChecklist value={menus} onChange={setMenus} />
        </div>
        <DialogFooter>
          <Button onClick={salvar} disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
