import { describe, expect, it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { fatiar, fraseResumo, gerarRelatorioMensalPdf, mesPorExtenso, passoRedondo } from '../pdf-relatorio-mensal';
import { crc16, pixPayload, pixQrDataUrl } from '@/lib/pix';
import { kpisFixture, perfilFixture, relatorioFixture, snapshotFixture } from './relatorio-mensal-fixture';

function montar(
  o: Parameters<typeof relatorioFixture>[0] = {},
  snap = snapshotFixture(),
  perfil: ReturnType<typeof perfilFixture> | null = perfilFixture(),
  report = relatorioFixture(o),
) {
  const payload = perfil && snap.total_cents > 0
    ? pixPayload({ chave: perfil.pix_key, valorCents: snap.total_cents, nome: perfil.beneficiary_name, cidade: perfil.city, txid: 'T1' })
    : null;
  return { report, statementSnapshot: snap, paymentProfile: perfil, qrDataUrl: null as string | null, pixPayload: payload };
}
// Sem o escape de parênteses do PDF, para buscar o texto como aparece.
const pdfDe = (args: ReturnType<typeof montar>) => gerarRelatorioMensalPdf(args).output().replace(/\\([()])/g, '$1');
const png = (arq: string) => `data:image/png;base64,${readFileSync(`src/assets/relatorio/${arq}`).toString('base64')}`;
/** Strings de texto do PDF na ordem do conteúdo (operadores `(…) Tj`), sem escapes. */
const textos = (pdf: string) => [...pdf.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map((m) => m[1].replace(/\\(.)/g, '$1'));
const imagens = (pdf: string) => pdf.split('/Subtype /Image').length - 1;

describe('mesPorExtenso', () => {
  it('escreve a competência', () => expect(mesPorExtenso('2026-10')).toBe('Outubro de 2026'));
});

describe('gerarRelatorioMensalPdf', () => {
  it('gera 3 páginas A4 retrato com 12 meses de evolução', () => {
    const doc = gerarRelatorioMensalPdf(montar());
    expect(doc.getNumberOfPages()).toBe(3);
    expect(doc.internal.pageSize.getWidth()).toBeLessThan(doc.internal.pageSize.getHeight());
    const pdf = doc.output();
    for (const t of ['Outubro de 2026', 'EVOLUÇÃO DOS ÚLTIMOS MESES', 'PRINCIPAIS PRODUTOS DO MÊS', 'Top 5 = 65% das vendas', 'Camiseta', 'Jaqueta', 'TOTAL A DEPOSITAR', 'O que sobrou', 'Vendas do mês', 'Valor médio do pedido']) expect(pdf).toContain(t);
    expect(pdf).toContain('Página 3/3');
  });

  it('limita a 5 produtos mesmo que o contrato traga mais', () => {
    const report = relatorioFixture();
    report.top_families!.rows = [...report.top_families!.rows, { ...report.top_families!.rows[0], key: 'P9', name: 'Produto Sexto' }];
    expect(pdfDe(montar({}, undefined, undefined, report))).not.toContain('Produto Sexto');
  });

  it('omite a evolução com 1 mês e lista sem-código / família desconhecida', () => {
    const pdf = pdfDe(montar({ meses: 1 }));
    expect(pdf).not.toContain('EVOLUÇÃO DOS ÚLTIMOS MESES');
    expect(pdf).toContain('sem código de produto');
    expect(pdf).toContain('Família desconhecida');
  });

  it('evolução aparece com um mês não calculado na série (decide pela quantidade de competências)', () => {
    const report = relatorioFixture({ meses: 2 });
    report.series[0] = { ...report.series[0], gross_cents: null, profit_cents: null, profit_after_ads_cents: null, margin_after_ads: null,
      margin: null, markup: null, profit_coverage: null, unavailable_reason: 'volume' };
    expect(pdfDe(montar({}, undefined, undefined, report))).toContain('EVOLUÇÃO DOS ÚLTIMOS MESES');
  });

  it('itens fora do lucro usam o valor do contrato (excluded_gross_cents), não uma subtração no front', () => {
    const report = relatorioFixture();
    report.summary.current = kpisFixture({ profit_partial: true, excluded_items: 2, excluded_gross_cents: 123_45 });
    expect(pdfDe(montar({}, undefined, undefined, report))).toContain('R$ 123,45 de vendas fora da sobra');
  });

  it('mostra o selo de atribuição em aberto e some quando final', () => {
    expect(pdfDe(montar())).toContain('Atribuição do ML em fechamento até 15/11');
    expect(pdfDe(montar({ atribuicaoAberta: false }))).not.toContain('Atribuição do ML em fechamento');
  });

  it('Ads indisponível: sobra antes dos anúncios rotulada e motivo', () => {
    const pdf = pdfDe(montar({ adsIndisponivel: true }));
    expect(pdf).toContain('Sobra antes dos anúncios');
    expect(pdf).toContain('Sem a conta dos anúncios: dados de Ads indisponíveis');
    expect(pdf).toContain('Dados de Ads indisponíveis neste momento');
  });

  it('total <= 0: sem QR nem instruções de pagamento', () => {
    const pdf = pdfDe(montar({}, snapshotFixture({ total_cents: -5_000 })));
    expect(pdf).toContain('Sem valor a pagar nesta competência');
    expect(pdf).not.toContain('PIX COPIA E COLA');
    expect(pdf).not.toContain('TOTAL A DEPOSITAR');
  });

  it('sem dados de recebimento: aviso e sem QR', () => {
    const pdf = pdfDe(montar({}, undefined, null));
    expect(pdf).toContain('Dados de recebimento não cadastrados');
    expect(pdf).not.toContain('PIX COPIA E COLA');
  });

  it('ponte da P3: parte das vendas da P1, linhas de cupom/ajuste e total impresso = snapshot', () => {
    const pdf = pdfDe(montar());
    for (const t of ['Vendas do mês (página 1)', 'R$ 184.523,90', '+ Cupons de desconto da loja', '+ R$ 610,00', '= Faturamento bruto considerado', 'R$ 185.133,90',
      'Devoluções', '= Base de cálculo', 'R$ 181.010,90', '× Percentual do contrato', '= Remuneração sobre as vendas', 'R$ 9.050,54', '= Total a depositar', 'R$ 9.018,54']) expect(pdf).toContain(t);
    expect(pdf).not.toContain('Ajustes posteriores');
    expect(pdf).not.toContain('Diferença para o faturamento');
    // Ajuste = o que sobra além do cupom (snapshot 185.133,90 − vendas 184.523,90 − cupom 500,00).
    const ajuste = pdfDe(montar({}, snapshotFixture({ seller_coupon_cents: 50_000 })));
    expect(ajuste).toContain('± Ajustes posteriores ao fechamento');
    expect(ajuste).toContain('+ R$ 110,00');
    // Snapshot antigo sem cupom: linha única com a diferença.
    const antigo = pdfDe(montar({}, snapshotFixture({ seller_coupon_cents: undefined })));
    expect(antigo).toContain('Diferença para as vendas do mês (cupons e ajustes)');
    expect(antigo).not.toContain('Cupons de desconto');
    // O total vem do snapshot, mesmo que não feche com as linhas.
    expect(pdfDe(montar({}, snapshotFixture({ total_cents: 123_456 })))).toContain('R$ 1.234,56');
  });

  it('P3: total no topo com percentual e rótulos leigos das linhas', () => {
    const pdf = pdfDe(montar());
    for (const t of ['Referente a 5% das vendas de outubro de 2026', 'Análises de mercado (Sonar): 14 × R$ 12,00', 'Créditos de meses anteriores', 'Chave Pix (CNPJ)']) expect(pdf).toContain(t);
    expect(pdf).not.toContain('Faixa 1');
    expect(pdf).not.toContain('competências anteriores');
  });

  it('Ads em 3 cartões leigos + linha de detalhe', () => {
    const pdf = pdfDe(montar());
    for (const t of ['Investido em anúncios', 'Vendas que vieram dos anúncios', 'Retorno: cada R$ 1 investido trouxe', 'R$ 7,20', 'Detalhe para análise: ACOS 13,9%']) expect(pdf).toContain(t);
    for (const t of ['RECEITA ATRIBUÍDA', 'IMPRESSÕES', 'CLASSE']) expect(pdf).not.toContain(t);
  });

  it('vencimento usa due_day do snapshot, padrão 5', () => {
    expect(pdfDe(montar())).toContain('05/11/2026');
    expect(pdfDe(montar({}, snapshotFixture({ due_day: 12 })))).toContain('12/11/2026');
    expect(pdfDe(montar({}, snapshotFixture({ due_day: undefined })))).toContain('05/11/2026');
  });

  it('sem mês anterior não inventa variação', () => {
    expect(pdfDe(montar({ semAnterior: true }))).not.toContain('vs mês anterior');
  });

  it('opcional (RELATORIO_PDF_DIR): grava PDFs para revisão visual', async () => {
    const dir = process.env.RELATORIO_PDF_DIR;
    if (!dir) return;
    const logos = { daludi: png('logo-daludi.png'), publiai: png('logo-publiai-icone.png') };
    const comLogo = montar();
    const cenarios: Array<[string, ReturnType<typeof montar>]> = [
      ['a-completo-12m', montar()],
      ['b-1mes-ads-indisponivel', montar({ meses: 1, semAnterior: true, adsIndisponivel: true })],
      ['c-total-zero', montar({}, snapshotFixture({ total_cents: -20_000 }))],
      ['d-parcial', (() => { const r = relatorioFixture({ meses: 3 }); r.summary.current = kpisFixture({ profit_partial: true, excluded_items: 41, covered_gross_cents: 15_100_000, profit_coverage: 0.82, profit_after_ads_cents: null, margin_after_ads: null, markup_after_ads: null, unavailable_reason: 'lucro_parcial' }); r.ads!.coverage = 'partial'; r.ads!.days_covered = 20; return montar({}, undefined, undefined, r); })()],
      ['e-com-logo-cliente', comLogo],
      // Pior caso da frase-resumo: vendas na casa do milhão, fevereiro, prejuízo antes dos anúncios e parcial.
      ['f-frase-longa', (() => {
        const r = relatorioFixture({ meses: 12 });
        r.month = '2026-02'; r.previous_month = '2026-01';
        r.summary.current = kpisFixture({ gross_cents: 187_654_321, profit_cents: -12_345_678, profit_partial: true, profit_after_ads_cents: null, margin_after_ads: null, markup_after_ads: null, unavailable_reason: 'lucro_parcial' });
        return montar({}, snapshotFixture({ month: '2026-02', total_cents: 12_345_678 }), undefined, r);
      })()],
      // Pico no penúltimo mês, parecido com o atual (rótulos colidiriam) + chave e-mail de 77 caracteres
      // + nome com espaço exatamente na borda do corte do copia e cola.
      ['g-pico-penultimo-chave-longa', (() => {
        const r = relatorioFixture();
        r.series[10] = { ...r.series[10], gross_cents: 19_000_000 };
        const chave = `${'financeiro.cobranca.'.repeat(3)}daludi@exemplo.com.br`.slice(0, 77);
        return montar({}, undefined, { ...perfilFixture(), beneficiary_name: `${'D'.repeat(13)} ${'L'.repeat(10)}`, pix_key_type: 'email', pix_key: chave }, r);
      })()],
    ];
    for (const [nome, args] of cenarios) {
      if (args.pixPayload) args.qrDataUrl = await pixQrDataUrl(args.pixPayload);
      const l = { ...logos, cliente: args === comLogo ? png('logo-daludi.png') : null };
      writeFileSync(`${dir}/${nome}.pdf`, Buffer.from(gerarRelatorioMensalPdf({ ...args, logos: l }).output('arraybuffer')));
    }
  });
});

describe('logos no cabeçalho', () => {
  it('sem logos o PDF sai com PubliAI e DALUDI em texto', () => {
    const pdf = pdfDe(montar());
    expect(pdf).toContain('Innovit Consult');
    expect(pdf).toContain('DALUDI');
    expect(pdf).toContain('PubliAI  ·  Daludi');
  });

  it('logo inválido (ex.: HTML de um 404) não derruba o PDF: cai para o nome em texto', () => {
    const html = `data:image/png;base64,${btoa('<html>404</html>')}`;
    const pdf = gerarRelatorioMensalPdf({ ...montar(), logos: { daludi: html, publiai: html } }).output();
    expect(pdf).toContain('DALUDI');
    expect(pdf).toContain('Innovit Consult');
  });
});

describe('logo da loja', () => {
  it('presente: entra no PDF; ausente ou inválido: mesmo layout, sem quebrar', () => {
    const sem = pdfDe(montar());
    const com = gerarRelatorioMensalPdf({ ...montar(), logos: { daludi: null, publiai: null, cliente: png('logo-publiai-icone.png') } }).output();
    expect(imagens(com)).toBeGreaterThan(imagens(sem));
    // Com logo: só a logo centralizada na P1 (sem nome, mês e "Seu mês em números").
    expect(com).not.toContain('Seu mês em números');
    expect(sem).toContain('Seu mês em números');
    const invalido = gerarRelatorioMensalPdf({ ...montar(), logos: { daludi: null, publiai: null, cliente: `data:image/png;base64,${btoa('<html>404</html>')}` } }).output();
    expect(imagens(invalido)).toBe(imagens(sem));
    expect(invalido).toContain('Loja Exemplo Comércio');
  });
});

describe('fraseResumo', () => {
  const snap = snapshotFixture();
  it('completa: vendas, variação, sobra após anúncios e valor a depositar', () => {
    expect(fraseResumo(relatorioFixture(), snap)).toBe(
      'Em outubro de 2026 a loja vendeu R$ 184.523,90 (alta de 14,6% sobre setembro) e sobraram R$ 51.040,00 depois de taxas, imposto, custo dos produtos e anúncios. Valor a depositar à Daludi: R$ 9.018,54 até 05/11/2026.');
  });
  it('sem mês anterior: omite a comparação', () => {
    const f = fraseResumo(relatorioFixture({ semAnterior: true }), snap);
    expect(f).not.toContain('sobre setembro');
    expect(f).toContain('a loja vendeu R$ 184.523,90 e sobraram');
  });
  it('sem sobra após anúncios: usa a sobra antes dos anúncios (parcial)', () => {
    const r = relatorioFixture();
    r.summary.current = kpisFixture({ profit_after_ads_cents: null, profit_partial: true });
    expect(fraseResumo(r, snap)).toContain('e sobraram R$ 61.240,00 antes dos anúncios (parcial).');
  });
  it('sem lucro e sem lucro após anúncios: diz que a sobra ficou indisponível', () => {
    const r = relatorioFixture();
    r.summary.current = kpisFixture({ profit_after_ads_cents: null, profit_cents: null });
    expect(fraseResumo(r, snap)).toContain('(alta de 14,6% sobre setembro) e a sobra do mês ficou indisponível. Valor a depositar');
  });
  it('"igual" só com centavos idênticos; diferença mínima mostra o sinal', () => {
    const com = (atual: number, anterior: number) => {
      const r = relatorioFixture();
      r.summary.current = kpisFixture({ gross_cents: atual });
      r.summary.previous = kpisFixture({ gross_cents: anterior });
      return fraseResumo(r, snap);
    };
    expect(com(10_000, 10_000)).toContain('(igual a setembro)');
    expect(com(9_995, 10_000)).toContain('(queda de 0,1% sobre setembro)');
    expect(com(10_000_000, 10_000_001)).toContain('(queda de menos de 0,1% sobre setembro)');
    expect(com(10_000_001, 10_000_000)).toContain('(alta de menos de 0,1% sobre setembro)');
    expect(com(9_995, 10_000)).not.toContain('igual');
  });
  it('total <= 0: sem valor a depositar', () => {
    expect(fraseResumo(relatorioFixture(), snapshotFixture({ total_cents: 0 }))).toContain('Neste mês não há valor a depositar à Daludi.');
  });
});

describe('fatiar (Pix copia e cola)', () => {
  it('não perde caracteres e nunca deixa espaço na borda da linha', () => {
    for (let j = 0; j < 24; j++) {
      const payload = pixPayload({ chave: '11222333000181', valorCents: 901_854, nome: `${'X'.repeat(j)} ${'Y'.repeat(23 - j)}`, cidade: 'SAO PAULO', txid: 'T1' });
      const f = fatiar(payload, 48);
      expect(f.join('')).toBe(payload);
      expect(f.every((l) => l.length <= 48 && l === l.trim())).toBe(true);
    }
  });

  it('PDF: o código lido como um leitor faria (linhas sem espaço de borda, coladas) é o payload byte a byte, com CRC válido', () => {
    const qr = png('logo-publiai-icone.png');
    // Espaço em cada posição do nome: algumas caem exatamente na borda do corte (índices 95–97 do payload).
    for (let j = 0; j < 24; j++) {
      const perfil = { ...perfilFixture(), beneficiary_name: `${'D'.repeat(j)} ${'L'.repeat(23 - j)}`, city: 'SAO PAULO' };
      const args = montar({}, undefined, perfil);
      const payload = args.pixPayload!;
      const linhas = textos(gerarRelatorioMensalPdf({ ...args, qrDataUrl: qr }).output()).map((t) => t.trim());
      const ini = linhas.findIndex((t) => t.startsWith('000201'));
      let lido = '';
      for (let i = ini; ini >= 0 && lido.length < payload.length; i++) lido += linhas[i];
      expect(lido).toBe(payload);
      expect(crc16(lido.slice(0, -4))).toBe(lido.slice(-4));
    }
  });
});

describe('chave Pix longa', () => {
  it('e-mail de 77 caracteres aparece inteiro ao lado do QR', () => {
    const chave = `${'financeiro.cobranca.'.repeat(3)}daludi@exemplo.com.br`.slice(0, 77);
    expect(chave).toHaveLength(77);
    const args = montar({}, undefined, { ...perfilFixture(), pix_key_type: 'email', pix_key: chave });
    expect(textos(gerarRelatorioMensalPdf({ ...args, qrDataUrl: png('logo-publiai-icone.png') }).output()).join('')).toContain(chave);
  });
});

describe('gráfico: rótulos de valor', () => {
  it('pico no penúltimo mês colado ao atual: fica só o rótulo do mês atual', () => {
    const r = relatorioFixture();
    r.series[10] = { ...r.series[10], gross_cents: 19_000_000 };
    const pdf = pdfDe(montar({}, undefined, undefined, r));
    expect(pdf).toContain('185 mil');
    expect(pdf).not.toContain('190 mil');
  });
});

describe('passoRedondo', () => {
  it('escolhe 1/2/2,5/5 × 10^n', () => {
    expect(passoRedondo(9_226_195)).toBe(10_000_000);
    expect(passoRedondo(1_800_000)).toBe(2_000_000);
    expect(passoRedondo(2_400)).toBe(2_500);
    expect(passoRedondo(0)).toBe(1);
  });
});
