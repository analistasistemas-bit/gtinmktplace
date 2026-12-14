// E7 (ADR-0027): lógica pura da identidade org do chamador. Sem imports Deno/rede
// (fica fora de auth.ts para ser testável por vitest, que não resolve `jsr:`).

export interface PerfilOrgRow {
  org_id: string | null;
  is_active: boolean;
  is_admin: boolean;
  is_super_admin?: boolean;
}

export interface SupportSessionRow {
  id: string;
  org_id: string;
  scope: 'read' | 'full';
  status: string;
  expires_at: string | null;
}

export type SupportAccess = 'read' | 'write';

/** Mensagem de `resolverAcessoOrg` quando falta sessão de suporte válida (ADR-0189 D-18). */
export const ERRO_SESSAO_SUPORTE = 'sessão de suporte ausente ou expirada';

export function resolverOrgDoPerfil(p: PerfilOrgRow): { orgId: string; isAdmin: boolean } {
  if (!p.is_active || !p.org_id) throw new Error('perfil inativo ou sem organização');
  return { orgId: p.org_id, isAdmin: p.is_admin };
}

export function resolverAcessoOrg(
  perfil: PerfilOrgRow,
  sessao: SupportSessionRow | null,
  access: SupportAccess = 'read',
  now = new Date(),
): { orgId: string; isAdmin: boolean; support: null | { requestId: string; scope: 'read' | 'full' } } {
  if (!perfil.is_active) throw new Error('perfil inativo');
  if (!perfil.is_super_admin) {
    const { orgId, isAdmin } = resolverOrgDoPerfil(perfil);
    return { orgId, isAdmin, support: null };
  }
  if (!sessao || sessao.status !== 'active' || !sessao.expires_at || new Date(sessao.expires_at) <= now) {
    throw new Error(ERRO_SESSAO_SUPORTE);
  }
  if (access === 'write' && sessao.scope !== 'full') throw new Error('escopo full é necessário para escrita');
  return { orgId: sessao.org_id, isAdmin: false, support: { requestId: sessao.id, scope: sessao.scope } };
}

/** Permissões granulares de `profiles.permissoes` (ADR-0222). Espelho em src/lib/permissoes.ts. */
export const PERMISSOES = ['criar_kits'] as const;

/** ADR-0222: criar kit (vinculado, virtual, com variação) — admin, suporte `full` ou membro com
 *  `criar_kits`. Em sessão de suporte, as permissões do perfil do super-admin não contam.
 *  Gerenciar, encerrar, refazer, "Montar mais" e "Vender só em kit" seguem só admin (ADR-0060). */
export function podeCriarKit(ctx: {
  isAdmin: boolean; support: null | { scope: 'read' | 'full' }; permissoes?: readonly string[];
}): boolean {
  if (ctx.support) return ctx.support.scope === 'full';
  return ctx.isAdmin || (ctx.permissoes ?? []).includes('criar_kits');
}
