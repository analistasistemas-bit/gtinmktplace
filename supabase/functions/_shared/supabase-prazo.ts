// Incidente 17/12/2026: com o banco saturado uma leitura levou 131 s. Workers que escrevem estoque absoluto no ML
// (update-familia-ml, publicar-split-ml) usam este cliente: cada chamada ao Supabase tem 15 s; o abort vira `{ error }`
// e o worker devolve retry (antes do PUT) ou só registra (depois dele).
import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';

const PRAZO_CONSULTA_MS = 15_000;
const fetchComPrazo: typeof fetch = (input, init) => {
  const prazo = AbortSignal.timeout(PRAZO_CONSULTA_MS);
  return fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, prazo]) : prazo });
};

export function adminClientComPrazo(): SupabaseClient {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { fetch: fetchComPrazo },
  });
}
