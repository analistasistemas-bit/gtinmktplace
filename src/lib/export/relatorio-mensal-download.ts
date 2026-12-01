import { callPlatformAdmin, type MonthlyReport, type PaymentProfile } from '@/lib/platform-admin';
import { pixPayload, pixQrDataUrl } from '@/lib/pix';

/** Logo da loja como PNG data URL (o bucket aceita png/jpg/webp; o jsPDF não lê webp, por isso o canvas).
 *  Logo é enfeite: erro, CORS ou demora > 4 s → null e o PDF sai sem logo. */
export function logoClienteDataUrl(url: string, prazoMs = 4000): Promise<string | null> {
  return new Promise((ok) => {
    const img = new Image();
    let feito = false;
    // Encerramento único: depois dele nenhum evento (load tardio, erro) faz mais nada.
    const fim = (v: string | null) => {
      if (feito) return;
      feito = true;
      clearTimeout(prazo);
      img.onload = null;
      img.onerror = null;
      if (v == null) img.src = '';
      ok(v);
    };
    const prazo = setTimeout(() => fim(null), prazoMs);
    img.crossOrigin = 'anonymous';
    img.onerror = () => fim(null);
    img.onload = () => {
      if (feito) return;
      try {
        // ponytail: até 600 px no lado maior, sobra para 30×14 mm impresso e mantém o PDF leve.
        const esc = Math.min(1, 600 / Math.max(img.naturalWidth, img.naturalHeight, 1));
        const c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * esc);
        c.height = Math.round(img.naturalHeight * esc);
        const ctx = c.getContext('2d');
        if (!ctx || !c.width || !c.height) return fim(null);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        fim(c.toDataURL('image/png'));
      } catch {
        fim(null);
      }
    };
    img.src = url;
  });
}

/** Busca o relatório do mês, os dados de recebimento e baixa o PDF (ADR-0193 D-1: só mês fechado). */
export async function baixarRelatorioMensal(orgId: string, month: string): Promise<void> {
  const [report, perfil] = await Promise.all([
    callPlatformAdmin<MonthlyReport>('monthly_report', { org_id: orgId, month }),
    callPlatformAdmin<PaymentProfile | null>('payment_profile', {}),
  ]);
  if (report.statement.status !== 'closed') throw new Error('Este mês não tem demonstrativo fechado.');
  const snapshot = report.statement.snapshot;
  const payload = perfil && snapshot.total_cents > 0
    ? pixPayload({ chave: perfil.pix_key, valorCents: snapshot.total_cents, nome: perfil.beneficiary_name, cidade: perfil.city, txid: snapshot.id })
    : null;
  const qrDataUrl = payload ? await pixQrDataUrl(payload) : null;
  const { gerarRelatorioMensalPdf, carregarLogosRelatorio } = await import('./pdf-relatorio-mensal');
  const urlLogo = report.org.logo_claro_url;
  const [logos, cliente] = await Promise.all([carregarLogosRelatorio(), urlLogo ? logoClienteDataUrl(urlLogo) : null]);
  gerarRelatorioMensalPdf({ report, statementSnapshot: snapshot, paymentProfile: perfil, qrDataUrl, pixPayload: payload, logos: { ...logos, cliente } })
    .save(`relatorio-${report.org.slug}-${month}.pdf`);
}
