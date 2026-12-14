// Reenvio de convite (2026-12-14). O Auth (invite.go) reenvia o e-mail a quem existe e ainda não
// confirmou, sem recriar o usuário nem mexer no profile; para quem já confirmou ele recusa.
// "Pendente" = convidado (invited_at), com e-mail e sem email_confirmed_at. Isolado do Deno.serve para teste (molde marca-org.ts).
export interface Resposta { status: number; body: Record<string, unknown> }
export type UsuarioAuth = { email?: string | null; email_confirmed_at?: string | null; invited_at?: string | null } | null;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const pendente = (u: UsuarioAuth) => !!u?.email && !!u.invited_at && !u.email_confirmed_at;

export async function convitesPendentes(d: {
  idsDaOrg: () => Promise<string[]>;
  lerUsuarioAuth: (id: string) => Promise<UsuarioAuth>;
}): Promise<Resposta> {
  // ponytail: 1 getUserById por membro; orgs têm poucos membros. Se crescer, listUsers paginado.
  const ids = await d.idsDaOrg();
  const usuarios = await Promise.all(ids.map((id) => d.lerUsuarioAuth(id)));
  return { status: 200, body: { ids: ids.filter((_, i) => pendente(usuarios[i])) } };
}

/** Cada envio troca o token e invalida o link anterior; o Auth não limita por destinatário. */
export const INTERVALO_MIN_MS = 60_000;

export async function reenviarConvite(d: {
  id: unknown;
  agora?: number;
  /** Perfil do alvo restrito à org do chamador, ou null. */
  perfilDaOrg: (id: string) => Promise<{ is_active: boolean } | null>;
  lerUsuarioAuth: (id: string) => Promise<UsuarioAuth>;
  /** Devolve a mensagem de erro do Auth, ou null. */
  convidar: (email: string) => Promise<string | null>;
}): Promise<Resposta> {
  if (typeof d.id !== 'string' || !UUID.test(d.id)) return { status: 400, body: { error: 'id inválido.' } };
  const perfil = await d.perfilDaOrg(d.id);
  if (!perfil) return { status: 404, body: { error: 'Usuário não encontrado.' } };
  if (!perfil.is_active) return { status: 409, body: { error: 'Usuário inativo: ative antes de reenviar o convite.' } };
  const usuario = await d.lerUsuarioAuth(d.id);
  if (!usuario?.email) return { status: 404, body: { error: 'Usuário não encontrado.' } };
  if (!pendente(usuario)) return { status: 409, body: { error: 'Esse usuário não tem convite pendente.' } };
  if ((d.agora ?? Date.now()) - Date.parse(usuario.invited_at!) < INTERVALO_MIN_MS) {
    return { status: 429, body: { error: 'Convite acabou de ser enviado. Aguarde um minuto para reenviar.' } };
  }
  // E-mail vem do Auth, nunca do corpo: o admin não consegue desviar o link para outro endereço.
  const erro = await d.convidar(usuario.email);
  if (erro) return { status: 400, body: { error: erro } };
  return { status: 200, body: { ok: true } };
}
