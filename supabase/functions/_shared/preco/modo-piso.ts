// ADR-0212: o que a coluna PRECO da planilha significa para a org (configuracoes.piso_planilha).
// Sem linha de configuracoes = 'liquido' (padrão da coluna). Erro de leitura ou valor fora do domínio
// rejeita: modo financeiro nunca defaulta em silêncio (ADR-0055).
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';

import type { PisoPlanilha } from './tipo-piso.ts';
export type { PisoPlanilha };

export async function lerModoPiso(admin: SupabaseClient, orgId: string): Promise<PisoPlanilha> {
  const { data, error } = await admin.from('configuracoes').select('piso_planilha').eq('org_id', orgId).maybeSingle();
  if (error) throw new Error(`lerModoPiso: ${error.message}`);
  const modo = data?.piso_planilha ?? 'liquido';
  if (modo !== 'liquido' && modo !== 'preco_venda') throw new Error(`lerModoPiso: piso_planilha inválido (${modo})`);
  return modo;
}
