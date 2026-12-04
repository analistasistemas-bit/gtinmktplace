// ADR-0212: ação set_piso_planilha_org (super-admin, Central) — troca a régua da coluna PRECO da org
// e enfileira a ressincronização das promoções dela. Isolada do Deno.serve para teste (molde marca-org.ts).
export type Modo = 'liquido' | 'preco_venda';
export interface PisoOrgDeps {
  ehSuperAdmin: boolean;
  orgAlvo: string;
  modo: unknown;
  /** Devolve a mensagem de erro do banco, ou null. */
  gravar: (orgId: string, modo: Modo) => Promise<string | null>;
  auditar: (orgId: string, result: 'intent' | 'success' | 'failure', details?: Record<string, unknown>) => Promise<string | null>;
  /** Invalida a rodada de sincronização em curso e enfileira outra (ADR-0212 E5). */
  ressincronizar: (orgId: string) => Promise<void>;
}
export interface Resposta { status: number; body: Record<string, unknown> }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function executarPisoOrg(d: PisoOrgDeps): Promise<Resposta> {
  if (!d.ehSuperAdmin) return { status: 403, body: { error: 'forbidden' } };
  if (!UUID.test(d.orgAlvo)) return { status: 400, body: { error: 'org_id inválido.' } };
  if (d.modo !== 'liquido' && d.modo !== 'preco_venda') {
    return { status: 400, body: { error: 'piso_planilha (liquido|preco_venda) obrigatório.' } };
  }
  const modo: Modo = d.modo;
  if (await d.auditar(d.orgAlvo, 'intent', { piso_planilha: modo })) return { status: 500, body: { error: 'Falha ao registrar a auditoria.' } };
  const erro = await d.gravar(d.orgAlvo, modo);
  // Gravou: ressincroniza antes da auditoria final, para a falha dela nunca deixar as projeções na régua antiga.
  const ressincronizacao = erro ? false : await d.ressincronizar(d.orgAlvo).then(() => true, () => false);
  if (await d.auditar(d.orgAlvo, erro ? 'failure' : 'success', { piso_planilha: modo, ressincronizacao })) {
    return { status: 500, body: { error: 'Falha ao registrar a auditoria.' } };
  }
  if (erro) return { status: 400, body: { error: erro } };
  return { status: 200, body: { ok: true, ressincronizacao } };
}
