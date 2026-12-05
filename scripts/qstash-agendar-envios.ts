// ADR-0217 (Envios: prazo de despacho): agendamentos do QStash. Idempotente (scheduleId fixo = upsert).
// - envios-agenda: 07:00 BRT (10:00 UTC) — lê o horário de despacho; segunda manda a semana, outros dias só mudança.
// - envios-varredura: de hora em hora, 08:00–22:00 BRT (11–23 e 00–01 UTC) — prazos, punições, preventivo, reputação.
// Rodar só depois do deploy da edge `envios-despacho` (antes, o QStash chamaria uma função inexistente):
//   QSTASH_TOKEN=... SUPABASE_URL=https://<ref>.supabase.co \
//     deno run --allow-net --allow-env scripts/qstash-agendar-envios.ts
import { Client } from 'npm:@upstash/qstash@^2';

const token = Deno.env.get('QSTASH_TOKEN');
const base = Deno.env.get('SUPABASE_URL')?.replace(/\/$/, '');
if (!token || !base) {
  console.error('QSTASH_TOKEN e SUPABASE_URL são obrigatórios');
  Deno.exit(1);
}

const agendas = [
  // A agenda roda 1×/dia: retry cobre falha transitória. A varredura: a próxima hora já é a nova tentativa.
  { scheduleId: 'envios-agenda', cron: '0 10 * * *', tipo: 'agenda', retries: 3 },
  { scheduleId: 'envios-varredura', cron: '0 11-23,0,1 * * *', tipo: 'varredura', retries: 0 },
];

const client = new Client({ token });
for (const a of agendas) {
  const r = await client.schedules.create({
    scheduleId: a.scheduleId, destination: `${base}/functions/v1/envios-despacho`, cron: a.cron, retries: a.retries,
    body: JSON.stringify({ tipo: a.tipo }), headers: { 'Content-Type': 'application/json' },
  });
  console.log(`${a.scheduleId}: ${a.cron} → envios-despacho ${a.tipo} (${r.scheduleId})`);
}
