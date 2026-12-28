// ADR-0231: agendamento do QStash que lê o frete das devoluções na fatura do ML, de hora em hora, no minuto 23 (fora do pico
// das varreduras da hora cheia). Idempotente (scheduleId fixo = upsert). Rodar só depois do deploy da edge `ler-frete-fatura`:
//   QSTASH_TOKEN=... SUPABASE_URL=https://<ref>.supabase.co \
//     deno run --allow-net --allow-env scripts/qstash-agendar-frete-fatura.ts
import { Client } from 'npm:@upstash/qstash@^2';

const token = Deno.env.get('QSTASH_TOKEN');
const base = Deno.env.get('SUPABASE_URL')?.replace(/\/$/, '');
if (!token || !base) {
  console.error('QSTASH_TOKEN e SUPABASE_URL são obrigatórios');
  Deno.exit(1);
}

const r = await new Client({ token }).schedules.create({
  scheduleId: 'ler-frete-fatura', destination: `${base}/functions/v1/ler-frete-fatura`, cron: '23 * * * *', retries: 0,
});
console.log(`ler-frete-fatura: 23 * * * * (${r.scheduleId})`);
