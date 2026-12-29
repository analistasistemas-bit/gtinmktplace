// ADR-0234: agendamento do QStash que confere o estoque dos anúncios no ML a cada 6 h. A rodada das 11:45 UTC vem antes da
// `reconciliar-estoque` (12:30 UTC). Idempotente (scheduleId fixo = upsert). Rodar só depois do deploy da edge:
//   QSTASH_TOKEN=... SUPABASE_URL=https://<ref>.supabase.co \
//     deno run --allow-net --allow-env scripts/qstash-agendar-conferir-estoque.ts
import { Client } from 'npm:@upstash/qstash@^2';

const token = Deno.env.get('QSTASH_TOKEN');
const base = Deno.env.get('SUPABASE_URL')?.replace(/\/$/, '');
if (!token || !base) {
  console.error('QSTASH_TOKEN e SUPABASE_URL são obrigatórios');
  Deno.exit(1);
}

const cron = '45 5,11,17,23 * * *';
const r = await new Client({ token }).schedules.create({
  scheduleId: 'conferir-estoque-ml', destination: `${base}/functions/v1/conferir-estoque-ml`, cron, retries: 1,
});
console.log(`conferir-estoque-ml: ${cron} (${r.scheduleId})`);
