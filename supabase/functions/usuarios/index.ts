import { corsHeaders, handleOptions } from '../_shared/cors.ts';
import { adminClient } from '../_shared/supabase.ts';
import { requireUser } from '../_shared/auth.ts';
import { PERMISSOES } from '../_shared/auth-org.ts';
import { sanitizarDestinatario } from '../_shared/notificacoes/destinatario.ts';
import { pendenciasAtivacaoFiscal } from '../_shared/fiscal/ativacao.ts';
import { sanearTiposProduto } from './tipos-produto.ts';
import { executarArquivamento } from './arquivar-org.ts';
import { executarMarcaOrg } from './marca-org.ts';
import { executarPisoOrg } from './piso-org.ts';
import { convitesPendentes, reenviarConvite } from './convite.ts';
import { qstashClient } from '../_shared/queue.ts';
import { MODULOS_VALIDOS, gravarModulosOrg } from './modulos-org.ts';
import { registrarWebhookTelegram } from '../_shared/notificacoes/gerencial/registrar-webhook.ts';

// Espelho de src/lib/menus.ts. Divergir daqui faz `allowed_menus` sanitizar e descartar
// silenciosamente a permissão do menu novo.
const MENU_KEYS = ['dashboard', 'lotes', 'revisao', 'publicados', 'promocoes', 'estoque', 'reposicao', 'pulse', 'vitrine', 'ads', 'faturamento', 'financeiro', 'viabilidade', 'canais', 'configuracoes'];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return handleOptions();
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: corsHeaders });

  let caller;
  try { caller = await requireUser(req); }
  catch (resp) { if (resp instanceof Response) return resp; throw resp; }

  const db = adminClient();
  const body = await req.json().catch(() => ({}));
  const action = body.action as string;

  // E7: identidade org do chamador. Só admin ativo com org opera aqui.
  const { data: me } = await db.from('profiles')
    .select('is_admin, is_super_admin, is_active, org_id').eq('id', caller.id).single();
  if (!me || !me.is_active) return json({ error: 'forbidden' }, 403);
  const platformAction = ['list_orgs', 'create_org', 'set_canais_org', 'set_modulos_org', 'set_tipos_produto_org', 'set_tipo_pessoa_org', 'set_marca_org', 'set_piso_planilha_org', 'delete_org', 'archive_org', 'unarchive_org'].includes(action);
  if (!(me.is_super_admin && !me.org_id && platformAction)) {
    if (!me.org_id || !me.is_admin) return json({ error: 'forbidden' }, 403);
  }
  const orgId = me.org_id as string;
  const sanitizeMenus = (m: unknown) => (Array.isArray(m) ? m.filter((x) => MENU_KEYS.includes(x)) : []);
  const appUrl = Deno.env.get('APP_URL') ?? '';
  const auditPlatformAction = async (
    targetOrgId: string,
    auditedAction: string,
    result: 'intent' | 'success' | 'failure',
    details: Record<string, unknown> = {},
  ): Promise<string | null> => {
    const { error } = await db.from('platform_audit_events').insert({
      org_id: targetOrgId,
      actor_id: caller.id,
      category: 'admin',
      action: auditedAction,
      result,
      target: targetOrgId,
      details,
    });
    return error?.message ?? null;
  };
  const auditWriteError = (result: 'intent' | 'success' | 'failure', error: string) =>
    json({ error: `Falha ao registrar auditoria (${result}): ${error}` }, 500);

  // ADR-0175 (Codex #6): org arquivada não recebe convite nem reativação de membro.
  // Falha de leitura NÃO libera a gravação (Grok): devolve a resposta de erro em vez de seguir.
  const bloqueioArquivada = async (): Promise<Response | null> => {
    const { data, error } = await db.from('organizations').select('arquivada_em').eq('id', orgId).maybeSingle();
    if (error) return json({ error: `Falha ao ler a empresa: ${error.message}` }, 500);
    return data?.arquivada_em ? json({ error: 'Empresa arquivada: desarquive antes.' }, 409) : null;
  };

  // Erro de leitura no Auth vira 500 (não "sem pendência"); conta inexistente vira null.
  const lerUsuarioAuthOuErro = async (id: string) => {
    const { data, error } = await db.auth.admin.getUserById(id);
    if (error && error.status !== 404) throw new Error(`Falha ao ler o usuário: ${error.message}`);
    return data?.user ?? null;
  };

  switch (action) {
    case 'invite': {
      const bloqueio = await bloqueioArquivada();
      if (bloqueio) return bloqueio;
      const email = String(body.email ?? '').trim().toLowerCase();
      if (!email) return json({ error: 'email obrigatório' }, 400);
      // O Auth reenvia o convite a conta existente não confirmada, de QUALQUER org: barra e-mail
      // que já é de outra org antes de enviar (Codex 2026-12-14). Resposta neutra, sem dizer qual org.
      const { data: existente, error: errExistente } = await db.from('profiles')
        .select('org_id').eq('email', email).maybeSingle();
      if (errExistente) return json({ error: `Falha ao conferir o e-mail: ${errExistente.message}` }, 500);
      if (existente && existente.org_id !== orgId) return json({ error: 'Esse e-mail já tem cadastro.' }, 409);
      // Já é da org: o caminho é "Reenviar convite" (regras de pendência/ativo/intervalo ficam num lugar só).
      if (existente) return json({ error: 'Esse e-mail já está na lista de membros. Para reenviar, use "Reenviar convite".' }, 409);
      // E7: novo usuário herda a org do admin que convida (handle_new_user consome org_id).
      const { data, error } = await db.auth.admin.inviteUserByEmail(email, {
        data: { nome: String(body.nome ?? ''), allowed_menus: sanitizeMenus(body.allowed_menus), org_id: orgId },
        redirectTo: `${appUrl}/#/definir-senha`,
      });
      if (error) {
        const duplicado = /already.*registered/i.test(error.message);
        return json(
          { error: duplicado ? 'Esse e-mail já tem cadastro.' : error.message },
          duplicado ? 409 : 400,
        );
      }
      // Convidado como admin: o trigger já criou o profile (com org_id); promovemos.
      if (body.is_admin === true && data.user?.id) {
        await db.from('profiles').update({ is_admin: true, updated_at: new Date().toISOString() })
          .eq('id', data.user.id).eq('org_id', orgId);
      }
      return json({ ok: true, id: data.user?.id });
    }
    case 'convites_pendentes': {
      const r = await convitesPendentes({
        idsDaOrg: async () => {
          const { data, error } = await db.from('profiles').select('id').eq('org_id', orgId).eq('is_active', true);
          if (error) throw new Error(error.message);
          return (data ?? []).map((p) => p.id as string);
        },
        lerUsuarioAuth: lerUsuarioAuthOuErro,
      });
      return json(r.body, r.status);
    }
    case 'resend_invite': {
      const bloqueio = await bloqueioArquivada();
      if (bloqueio) return bloqueio;
      const r = await reenviarConvite({
        id: body.id,
        perfilDaOrg: async (id) => {
          const { data, error } = await db.from('profiles').select('is_active').eq('id', id).eq('org_id', orgId).maybeSingle();
          if (error) throw new Error(`Falha ao ler o perfil: ${error.message}`);
          return data ?? null;
        },
        lerUsuarioAuth: lerUsuarioAuthOuErro,
        convidar: async (email) => {
          // `data` só vale se o Auth CRIAR a conta (sumiu entre a leitura e o envio): nasce na org certa.
          const { error } = await db.auth.admin.inviteUserByEmail(email, { data: { org_id: orgId }, redirectTo: `${appUrl}/#/definir-senha` });
          return error?.message ?? null;
        },
      });
      return json(r.body, r.status);
    }
    case 'update_menus': {
      // E7: só atua em perfis da MESMA org do chamador.
      const { error } = await db.from('profiles')
        .update({ allowed_menus: sanitizeMenus(body.allowed_menus), nome: body.nome ?? undefined, updated_at: new Date().toISOString() })
        .eq('id', body.id).eq('org_id', orgId);
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }
    case 'update_notificacoes': {
      // Destinatário Telegram: chat_id (numérico, opcional) + categorias assinadas. Só na MESMA org.
      // Categoria gerencial (ADR-0190) só para alvo admin — lê is_admin do alvo antes de sanitizar.
      const { data: alvo } = await db.from('profiles').select('is_admin')
        .eq('id', body.id).eq('org_id', orgId).maybeSingle();
      const san = sanitizarDestinatario(body, { isAdmin: alvo?.is_admin === true });
      if (!san.ok) return json({ error: san.erro }, 400);
      const { error } = await db.from('profiles')
        .update({ telegram_chat_id: san.chatId, telegram_categorias: san.categorias, updated_at: new Date().toISOString() })
        .eq('id', body.id).eq('org_id', orgId);
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }
    case 'set_active': {
      if (body.id === caller.id && !body.is_active) return json({ error: 'não pode se desativar' }, 400);
      if (body.is_active === true) {
        const bloqueio = await bloqueioArquivada();
        if (bloqueio) return bloqueio;
      }
      const { data: alvo } = await db.from('profiles').select('is_super_admin')
        .eq('id', body.id).eq('org_id', orgId).maybeSingle();
      if (alvo?.is_super_admin && !me.is_super_admin) {
        return json({ error: 'apenas super-admin altera super-admin' }, 403);
      }
      const { error } = await db.from('profiles')
        .update({ is_active: !!body.is_active, updated_at: new Date().toISOString() })
        .eq('id', body.id).eq('org_id', orgId);
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }
    case 'set_admin': {
      if (body.id === caller.id && !body.is_admin) return json({ error: 'não pode se rebaixar' }, 400);
      const { data: alvo } = await db.from('profiles').select('is_super_admin')
        .eq('id', body.id).eq('org_id', orgId).maybeSingle();
      if (alvo?.is_super_admin && !me.is_super_admin) {
        return json({ error: 'apenas super-admin altera super-admin' }, 403);
      }
      const { error } = await db.from('profiles')
        .update({ is_admin: !!body.is_admin, updated_at: new Date().toISOString() })
        .eq('id', body.id).eq('org_id', orgId);
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }
    case 'set_permissoes': {
      // ADR-0222: permissões granulares (hoje só criar_kits). Só admin chega aqui (gate acima);
      // valores fora da lista são descartados, e o CHECK do banco barra o resto.
      const permissoes = Array.isArray(body.permissoes)
        ? [...new Set((body.permissoes as unknown[]).filter((p): p is string => typeof p === 'string' && (PERMISSOES as readonly string[]).includes(p)))]
        : [];
      const { data: alvo } = await db.from('profiles').select('is_super_admin')
        .eq('id', body.id).eq('org_id', orgId).maybeSingle();
      if (!alvo) return json({ error: 'usuário não encontrado' }, 404);
      if (alvo.is_super_admin && !me.is_super_admin) {
        return json({ error: 'apenas super-admin altera super-admin' }, 403);
      }
      const { error } = await db.from('profiles')
        .update({ permissoes, updated_at: new Date().toISOString() })
        .eq('id', body.id).eq('org_id', orgId);
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true, permissoes });
    }
    // ---- Ações de super-admin (D-E7.8): gestão de organizações ---------------
    case 'list_orgs': {
      if (!me.is_super_admin) return json({ error: 'forbidden' }, 403);
      const [{ data: orgs }, { data: profiles }, { data: configs }] = await Promise.all([
        db.from('organizations').select('id, nome, slug, criado_em, canais_habilitados, modulos_habilitados, tipos_produto_habilitados, is_test, tipo_pessoa, arquivada_em, marca_propria, marca_padrao').order('criado_em'),
        db.from('profiles').select('org_id'),
        db.from('configuracoes').select('org_id, piso_planilha'),
      ]);
      // Leitura falhou → null (o card bloqueia o salvar); sem linha → 'liquido'. Nunca apresentar o padrão no lugar de um erro.
      const pisos = configs ? new Map(configs.map((c) => [c.org_id, c.piso_planilha])) : null;
      const counts = new Map<string, number>();
      for (const member of profiles ?? []) counts.set(member.org_id, (counts.get(member.org_id) ?? 0) + 1);
      const result = (orgs ?? []).map((o) => ({
          id: o.id, nome: o.nome, slug: o.slug, criado_em: o.criado_em,
          canais_habilitados: o.canais_habilitados, modulos_habilitados: o.modulos_habilitados ?? [],
          tipos_produto_habilitados: o.tipos_produto_habilitados ?? [],
          is_test: o.is_test, membros: counts.get(o.id) ?? 0, tipo_pessoa: o.tipo_pessoa, arquivada_em: o.arquivada_em ?? null,
          marca_propria: o.marca_propria === true, marca_padrao: o.marca_padrao ?? null,
          piso_planilha: pisos ? (pisos.get(o.id) === 'preco_venda' ? 'preco_venda' : 'liquido') : null,
      }));
      return json({ orgs: result });
    }
    case 'create_org': {
      if (!me.is_super_admin) return json({ error: 'forbidden' }, 403);
      const nome = String(body.nome ?? '').trim();
      const slug = String(body.slug ?? '').trim().toLowerCase();
      const marcaPadrao = body.marca_padrao ? String(body.marca_padrao) : null;
      const adminEmail = String(body.admin_email ?? '').trim().toLowerCase();
      const adminNome = String(body.admin_nome ?? '');
      if (!nome || !slug || !adminEmail) return json({ error: 'nome, slug e admin_email obrigatórios' }, 400);

      const { data: org, error: orgErr } = await db.from('organizations')
        .insert({ nome, slug, marca_padrao: marcaPadrao }).select('id').single();
      if (orgErr) {
        const dup = /duplicate|unique/i.test(orgErr.message);
        return json({ error: dup ? 'Já existe uma empresa com esse slug.' : orgErr.message }, dup ? 409 : 400);
      }
      const intentAuditError = await auditPlatformAction(org.id, action, 'intent', { nome, slug });
      if (intentAuditError) return auditWriteError('intent', intentAuditError);

      // Convida o primeiro admin da org nova; o trigger cria o profile com a org.
      const { data: inv, error: invErr } = await db.auth.admin.inviteUserByEmail(adminEmail, {
        data: { nome: adminNome, allowed_menus: MENU_KEYS, org_id: org.id },
        redirectTo: `${appUrl}/#/definir-senha`,
      });
      if (invErr) {
        const resultAuditError = await auditPlatformAction(org.id, action, 'failure', { stage: 'invite_admin' });
        if (resultAuditError) return auditWriteError('failure', resultAuditError);
        const dup = /already.*registered/i.test(invErr.message);
        return json({ error: dup ? 'Empresa criada, mas esse e-mail já tem cadastro em outra empresa.' : `Empresa criada, mas o convite falhou: ${invErr.message}` }, dup ? 409 : 400);
      }
      if (inv.user?.id) {
        const { error: profileError } = await db.from('profiles').update({ is_admin: true, org_id: org.id, updated_at: new Date().toISOString() }).eq('id', inv.user.id);
        if (profileError) {
          const resultAuditError = await auditPlatformAction(org.id, action, 'failure', { stage: 'promote_admin' });
          if (resultAuditError) return auditWriteError('failure', resultAuditError);
          return json({ error: `Empresa e convite criados, mas a promoção do administrador falhou: ${profileError.message}` }, 500);
        }
      }
      const resultAuditError = await auditPlatformAction(org.id, action, 'success', { admin_user_id: inv.user?.id ?? null });
      if (resultAuditError) return auditWriteError('success', resultAuditError);
      return json({ ok: true, org_id: org.id });
    }
    case 'set_canais_org': {
      if (!me.is_super_admin) return json({ error: 'forbidden' }, 403);
      const alvo = String(body.org_id ?? '');
      if (!alvo) return json({ error: 'org_id obrigatório' }, 400);
      // Mesmos ids do registry do frontend (src/lib/canais.ts) — manter em sincronia.
      const CANAIS_VALIDOS = ['mercado_livre', 'shopee', 'magalu', 'amazon', 'casas_bahia'];
      const canais = Array.isArray(body.canais)
        ? (body.canais as string[]).filter((c) => CANAIS_VALIDOS.includes(c))
        : [];
      const canaisUnicos = [...new Set(canais)];
      if (!canaisUnicos.includes('mercado_livre')) {
        return json({ error: 'mercado_livre não pode ser desabilitado' }, 400);
      }
      const intentAuditError = await auditPlatformAction(alvo, action, 'intent', { canais: canaisUnicos });
      if (intentAuditError) return auditWriteError('intent', intentAuditError);
      const { error } = await db.from('organizations')
        .update({ canais_habilitados: canaisUnicos, atualizado_em: new Date().toISOString() })
        .eq('id', alvo);
      const resultAuditError = await auditPlatformAction(alvo, action, error ? 'failure' : 'success', { canais: canaisUnicos });
      if (resultAuditError) return auditWriteError(error ? 'failure' : 'success', resultAuditError);
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }
    case 'set_modulos_org': {
      if (!me.is_super_admin) return json({ error: 'forbidden' }, 403);
      const alvo = String(body.org_id ?? '');
      if (!alvo) return json({ error: 'org_id obrigatório' }, 400);
      const modulos = Array.isArray(body.modulos)
        ? (body.modulos as string[]).filter((m) => MODULOS_VALIDOS.includes(m))
        : [];
      // ADR-0135 D-2/D-7.3: ligar o módulo fiscal exige o checklist completo — as
      // pendências saem TODAS de uma vez. A constraint fiscal_exige_pj é a rede no banco;
      // esta é a mensagem legível.
      if (modulos.includes('fiscal')) {
        const [{ data: org }, { data: empresa }, { data: cfg }] = await Promise.all([
          db.from('organizations').select('tipo_pessoa').eq('id', alvo).maybeSingle(),
          db.from('empresa_fiscal').select('*').eq('org_id', alvo).maybeSingle(),
          db.from('configuracoes').select('uf_empresa').eq('org_id', alvo).maybeSingle(),
        ]);
        const pendencias = pendenciasAtivacaoFiscal(
          { tipoPessoa: (org?.tipo_pessoa ?? 'pf') as 'pf' | 'pj' },
          empresa ?? null,
          cfg?.uf_empresa ?? null,
        );
        if (pendencias.length) {
          return json({ error: `Módulo fiscal não pode ser ligado:\n- ${pendencias.join('\n- ')}` }, 400);
        }
      }
      // Diferente de set_canais_org: NÃO há módulo obrigatório. Lista vazia é estado
      // válido (org sem nenhum módulo) e é o default de toda org.
      const modulosUnicos = [...new Set(modulos)];
      const intentAuditError = await auditPlatformAction(alvo, action, 'intent', { modulos: modulosUnicos });
      if (intentAuditError) return auditWriteError('intent', intentAuditError);
      const gravado = await gravarModulosOrg(
        () => db.rpc('set_modulos_org_seguro', { p_org: alvo, p_modulos: modulosUnicos }));
      const resultado = gravado.status === 200 ? 'success' : 'failure';
      const resultAuditError = await auditPlatformAction(alvo, action, resultado, { modulos: modulosUnicos });
      if (resultAuditError) return auditWriteError(resultado, resultAuditError);
      return json(gravado.body, gravado.status);
    }
    case 'set_tipos_produto_org': {
      if (!me.is_super_admin) return json({ error: 'forbidden' }, 403);
      const alvo = String(body.org_id ?? '');
      if (!alvo) return json({ error: 'org_id obrigatório' }, 400);
      // ADR-0166. Diferente de set_canais_org: NAO ha tipo obrigatorio — lista vazia e o estado
      // padrao de toda org e significa "so cor como eixo de variacao", o comportamento de hoje.
      const tipos = sanearTiposProduto(body.tipos);
      const intentAuditError = await auditPlatformAction(alvo, action, 'intent', { tipos });
      if (intentAuditError) return auditWriteError('intent', intentAuditError);
      const { error } = await db.from('organizations')
        .update({ tipos_produto_habilitados: tipos, atualizado_em: new Date().toISOString() })
        .eq('id', alvo);
      const resultAuditError = await auditPlatformAction(alvo, action, error ? 'failure' : 'success', { tipos });
      if (resultAuditError) return auditWriteError(error ? 'failure' : 'success', resultAuditError);
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }
    case 'set_tipo_pessoa_org': {
      if (!me.is_super_admin) return json({ error: 'forbidden' }, 403);
      const alvo = String(body.org_id ?? '');
      const tipo = String(body.tipo_pessoa ?? '');
      if (!alvo || !['pf', 'pj'].includes(tipo)) {
        return json({ error: 'org_id e tipo_pessoa (pf|pj) obrigatórios' }, 400);
      }
      if (tipo === 'pf') {
        // A constraint recusaria de qualquer forma; aqui a mensagem explica a ordem certa.
        const { data: o } = await db.from('organizations')
          .select('modulos_habilitados').eq('id', alvo).maybeSingle();
        if (((o?.modulos_habilitados ?? []) as string[]).includes('fiscal')) {
          return json({ error: 'Desligue o módulo fiscal antes de voltar a organização para pessoa física.' }, 400);
        }
      }
      const intentAuditError = await auditPlatformAction(alvo, action, 'intent', { tipo_pessoa: tipo });
      if (intentAuditError) return auditWriteError('intent', intentAuditError);
      const { error } = await db.from('organizations')
        .update({ tipo_pessoa: tipo, atualizado_em: new Date().toISOString() }).eq('id', alvo);
      const resultAuditError = await auditPlatformAction(alvo, action, error ? 'failure' : 'success', { tipo_pessoa: tipo });
      if (resultAuditError) return auditWriteError(error ? 'failure' : 'success', resultAuditError);
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }
    case 'delete_org': {
      if (!me.is_super_admin) return json({ error: 'forbidden' }, 403);
      const alvo = String(body.org_id ?? '');
      if (!alvo) return json({ error: 'org_id obrigatório' }, 400);
      // Trava principal: nunca a própria org (protege a operação do super-admin, ex.: Avil).
      if (alvo === me.org_id) return json({ error: 'Não é possível excluir a sua própria empresa.' }, 400);

      const { data: alvoOrg } = await db.from('organizations').select('id').eq('id', alvo).single();
      if (!alvoOrg) return json({ error: 'Empresa não encontrada.' }, 404);
      const historyTables = ['platform_commercial_terms', 'platform_billing_statements', 'platform_billing_sale_facts',
        'platform_revenue_reconciliations', 'platform_audit_events', 'platform_sonar_searches',
        'platform_sonar_deliveries', 'platform_sonar_events', 'platform_image_deliveries'];
      for (const table of historyTables) {
        const { count, error } = await db.from(table).select('id', { count: 'exact', head: true }).eq('org_id', alvo);
        if (error) return json({ error: `Não foi possível verificar o histórico em ${table}: ${error.message}` }, 500);
        if ((count ?? 0) > 0) return json({ error: `Exclusão recusada: a organização possui histórico em ${table}.` }, 409);
      }
      const intentAuditError = await auditPlatformAction(alvo, action, 'intent', { mode: 'disabled_non_atomic_flow' });
      if (intentAuditError) return auditWriteError('intent', intentAuditError);
      const resultAuditError = await auditPlatformAction(alvo, action, 'failure', { reason: 'sequential_delete_is_not_atomic' });
      if (resultAuditError) return auditWriteError('failure', resultAuditError);
      return json({ error: 'Exclusão desabilitada: o fluxo atual não garante remoção atômica sem apagar parcialmente a organização.' }, 409);
    }
    case 'set_marca_org': {
      // ADR-0188: marca própria e nome da marca no ML.
      const r = await executarMarcaOrg({
        ehSuperAdmin: me.is_super_admin === true,
        orgAlvo: String(body.org_id ?? ''),
        marcaPropria: body.marca_propria,
        marcaPadrao: body.marca_padrao,
        atualizar: async (id, patch) => {
          const { error } = await db.from('organizations')
            .update({ ...patch, atualizado_em: new Date().toISOString() }).eq('id', id);
          return error ? error.message : null;
        },
        auditar: (orgId, result, details) => auditPlatformAction(orgId, action, result, details),
      });
      return json(r.body, r.status);
    }
    case 'set_piso_planilha_org': {
      // ADR-0212: régua da coluna PRECO (líquido mínimo × preço mínimo de venda), só na Central.
      const r = await executarPisoOrg({
        ehSuperAdmin: me.is_super_admin === true,
        orgAlvo: String(body.org_id ?? ''),
        modo: body.piso_planilha,
        gravar: async (id, modo) => {
          const { error } = await db.from('configuracoes')
            .upsert({ org_id: id, piso_planilha: modo, atualizado_em: new Date().toISOString() }, { onConflict: 'org_id' });
          return error ? error.message : null;
        },
        auditar: (orgId, result, details) => auditPlatformAction(orgId, action, result, details),
        // E5 sem mexer no estado da sync (forçar a trava abre corrida entre a lista antiga e a nova):
        // a mesma mensagem da fan-out agora (caso comum: nada rodando) e outra depois da trava da lista (5 min)
        // e do vencimento das reservas (30 min), que regrava tudo no modo novo. Entre as duas, projeção de outro
        // modo nunca decide no back (semaforoReal → exato; reajuste pede nova prévia).
        ressincronizar: async (id) => {
          const url = `${Deno.env.get('SUPABASE_URL')}/functions/v1/sincronizar-promocoes`;
          const msg = { etapa: 'lista', org_id: id };
          // Envios independentes: a falha de um não impede o outro; qualquer falha vira aviso no card.
          const envios = await Promise.allSettled([
            qstashClient().publishJSON({ url, body: msg, retries: 1 }),
            qstashClient().publishJSON({ url, body: msg, retries: 1, delay: 35 * 60 }),
          ]);
          if (envios.some((e) => e.status === 'rejected')) throw new Error('ressincronização parcialmente enfileirada');
        },
      });
      return json(r.body, r.status);
    }
    case 'registrar_webhook_telegram': {
      // ADR-0190 D-8: admin da org liga os comandos do bot (webhook + lista de comandos).
      const r = await registrarWebhookTelegram({
        orgId,
        chave: Deno.env.get('TELEGRAM_WEBHOOK_KEY'),
        supabaseUrl: Deno.env.get('SUPABASE_URL') ?? '',
        lerToken: async () => {
          const { data, error } = await db.from('configuracoes').select('telegram_bot_token').eq('org_id', orgId).maybeSingle();
          if (error) throw new Error(error.message);
          return (data?.telegram_bot_token as string | null) || null;
        },
        outraOrgComBot: async (botId) => {
          const { data, error } = await db.from('configuracoes').select('org_id')
            .eq('telegram_bot_id', botId).neq('org_id', orgId).limit(1);
          if (error) throw new Error(error.message);
          return (data ?? []).length > 0;
        },
        gravarBotId: async (botId) => {
          const { data, error } = await db.from('configuracoes').update({ telegram_bot_id: botId })
            .eq('org_id', orgId).select('org_id');
          if (error) return { code: error.code, message: error.message };
          return data?.length ? null : { message: 'configuração do Telegram não encontrada' };
        },
      });
      return json(r.body, r.status);
    }
    case 'archive_org':
    case 'unarchive_org': {
      if (!me.is_super_admin) return json({ error: 'forbidden' }, 403);
      const r = await executarArquivamento({
        orgAlvo: String(body.org_id ?? ''),
        orgDoChamador: (me.org_id as string | null) ?? null,
        arquivar: action === 'archive_org',
        existe: async (id) => {
          const { data, error } = await db.from('organizations').select('id').eq('id', id).maybeSingle();
          if (error) throw new Error(error.message);
          return !!data;
        },
        // db.rpc devolve um builder PromiseLike — o await converte para a Promise que o helper tipa.
        rpc: async (fn, args) => await db.rpc(fn, args),
        auditar: (orgId, result, details) => auditPlatformAction(orgId, action, result, details),
      });
      return json(r.body, r.status);
    }
    default:
      return json({ error: 'ação inválida' }, 400);
  }
});
