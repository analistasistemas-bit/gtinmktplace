import { describe, it, expect } from 'vitest';
import { estornarVendaCancelada, refazerBaixaAdiada, refBaixa, registrarBaixaVenda } from '../baixa.ts';
import { avisarKitsZerados, classificarItensKit, gravarIdentidades } from '../../kit-variacao/venda.ts';
import { tratarPedidoCancelado, type DepsCancelamento } from '../cancelamento.ts';
import { agendarCancelamentoKit } from '../cancelamento.ts';

// ADR-0200 (Task 8): venda e cancelamento de SKU de kit com variação. O kit tem saldo próprio, então a
// venda baixa o próprio SKU (o predicado do ADR-0151 é `kit_multiplicador`, nulo aqui).

interface Chamada { tabela: string; op: string; filtros: Array<[string, string, unknown]>; patch?: unknown }

/** Builder encadeável: `dados[tabela]` responde a leitura; toda chamada fica registrada. */
function fakeAdmin(dados: Record<string, unknown[]>, rpcs: Record<string, (args: Record<string, unknown>) => unknown>) {
  const chamadas: Chamada[] = [];
  const rpcChamadas: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const from = (tabela: string) => {
    const c: Chamada = { tabela, op: 'select', filtros: [] };
    chamadas.push(c);
    const resposta = () => ({ data: dados[tabela] ?? [], error: null });
    // deno-lint-ignore no-explicit-any
    const q: any = {
      select: () => q,
      update: (patch: unknown) => { c.op = 'update'; c.patch = patch; return q; },
      insert: () => Promise.resolve({ error: null }),
      eq: (k: string, v: unknown) => { c.filtros.push(['eq', k, v]); return q; },
      neq: (k: string, v: unknown) => { c.filtros.push(['neq', k, v]); return q; },
      in: (k: string, v: unknown) => { c.filtros.push(['in', k, v]); return q; },
      is: (k: string, v: unknown) => { c.filtros.push(['is', k, v]); return q; },
      not: () => q,
      lt: () => q,
      gt: () => q,
      gte: () => q,
      order: () => q,
      limit: () => q,
      maybeSingle: () => Promise.resolve({ data: (dados[tabela] ?? [])[0] ?? null, error: null }),
      then: (res: (v: unknown) => unknown) => Promise.resolve(resposta()).then(res),
    };
    return q;
  };
  const rpc = (fn: string, args: Record<string, unknown>) => {
    rpcChamadas.push({ fn, args });
    return Promise.resolve({ data: rpcs[fn]?.(args) ?? null, error: null });
  };
  // deno-lint-ignore no-explicit-any
  return { admin: { from, rpc } as any, chamadas, rpcChamadas };
}

describe('venda de kit com variação', () => {
  it('baixa só o SKU do kit, ×1', async () => {
    const { admin, rpcChamadas } = fakeAdmin(
      { variacoes: [{ familias: { codigo_pai: 'KITPAI', kit_base_codigo_pai: null, kit_multiplicador: null } }] },
      {
        baixar_estoque: (a) => ({
          aplicado: true, motivo: 'venda', movimento_id: 'm1', estoque_anterior: 2,
          quantidade_pedida: a.p_qtd, quantidade_aplicada: a.p_qtd,
        }),
      },
    );
    await registrarBaixaVenda(admin, {
      orgId: 'org-1', canal: 'mercado_livre', orderId: 55, logistica: 'propria', itens: [{ codigo: 'KIT-PB-M', quantity: 2 }],
    });
    const baixas = rpcChamadas.filter((c) => c.fn === 'baixar_estoque');
    expect(baixas).toHaveLength(1);
    expect(baixas[0].args).toMatchObject({ p_codigo: 'KIT-PB-M', p_qtd: 2, p_ref: refBaixa('mercado_livre', 55, 'KIT-PB-M') });
  });
});

/**
 * Banco em memória para o portão: identidade gravada de verdade (PK = primeira vence), vínculos e participantes
 * fixos, e o ledger de referências de baixa. Filtros `eq`/`in` são aplicados.
 */
function bancoKit(o: { vinculos?: Array<{ sku: string; item_externo_id: string }>; participantes?: string[] }) {
  const identidade: Array<Record<string, string>> = [];
  const refs = new Set<string>();
  const tabelas: Record<string, Array<Record<string, unknown>>> = {
    anuncios_externos_itens: (o.vinculos ?? []).map((v) => ({ ...v, org_id: 'org-1', catalog_listing_id: null })),
    familias: [],
    kit_variacao_skus: (o.participantes ?? []).map((codigo) => ({ codigo, org_id: 'org-1' })),
    estoque_movimentos: [],
  };
  const from = (tabela: string) => {
    const filtros: Array<[string, string, unknown]> = [];
    const linhas = () => (tabela === 'kit_venda_identidade' ? identidade : tabelas[tabela] ?? [])
      .filter((r) => filtros.every(([op, k, v]) => (op === 'eq' ? r[k] === v : op === 'in' ? (v as unknown[]).includes(r[k]) : true)));
    // deno-lint-ignore no-explicit-any
    const q: any = {
      select: () => q, order: () => q, limit: () => q, neq: () => q, is: () => q, not: () => q, lt: () => q,
      eq: (k: string, v: unknown) => { filtros.push(['eq', k, v]); return q; },
      in: (k: string, v: unknown) => { filtros.push(['in', k, v]); return q; },
      insert: () => Promise.resolve({ error: null }),
      update: () => ({ eq: () => Promise.resolve({ error: null }) }),
      upsert: (rows: Array<Record<string, string>>) => {
        for (const r of rows) {
          const k = (x: Record<string, string>) => [x.org_id, x.canal, x.order_id, x.ml_item_id, x.variation_id].join('|');
          if (!identidade.some((x) => k(x) === k(r))) identidade.push(r);
        }
        return Promise.resolve({ error: null });
      },
      maybeSingle: () => Promise.resolve({
        data: { familias: { codigo_pai: 'P', kit_base_codigo_pai: null, kit_multiplicador: null } }, error: null,
      }),
      then: (res: (v: unknown) => unknown) => Promise.resolve({ data: linhas(), error: null }).then(res),
    };
    return q;
  };
  const rpc = (fn: string, a: Record<string, unknown>) => {
    if (fn === 'kit_skus_participantes') {
      return Promise.resolve({ data: (o.participantes ?? []).filter((c) => (a.p_codigos as string[]).includes(c)), error: null });
    }
    if (fn !== 'baixar_estoque') return Promise.resolve({ data: null, error: null });
    const nova = !refs.has(a.p_ref as string);
    refs.add(a.p_ref as string);
    return Promise.resolve({
      data: nova
        ? { aplicado: true, motivo: 'venda', estoque_anterior: 5, quantidade_pedida: a.p_qtd, quantidade_aplicada: a.p_qtd }
        : { aplicado: false, motivo: 'duplicata' },
      error: null,
    });
  };
  // deno-lint-ignore no-explicit-any
  return { admin: { from, rpc } as any, refs, identidade };
}

describe('portão da Task 3: identidade estável por item (módulo ligado)', () => {
  const P = { orgId: 'org-1', canal: 'mercado_livre', orderId: 91, logistica: 'propria' as const };

  it('GTIN falha + fallback comum, depois GTIN resolve participante: um único débito', async () => {
    const b = bancoKit({ participantes: ['COMP-P'] });
    // 1ª execução: GTIN falhou, o código caiu no seller_custom_field (um SKU comum). Sem vínculo: não prova "comum".
    const r1 = await registrarBaixaVenda(b.admin, { ...P, itens: [{ codigo: 'COMUM-9', quantity: 1, ml_item_id: 'MLB-CAT' }] },
      { kit: { incerto: true } });
    expect(r1.adiados).toHaveLength(1);
    expect([...b.refs]).toEqual([]);
    // 2ª: GTIN resolve o participante. Grava a identidade e baixa.
    await registrarBaixaVenda(b.admin, { ...P, itens: [{ codigo: 'COMP-P', quantity: 1, ml_item_id: 'MLB-CAT' }] },
      { kit: { incerto: false } });
    // 3ª: outra resolução divergente (fallback de novo, leitura "completa"). Segue a identidade, sem débito novo.
    const r3 = await registrarBaixaVenda(b.admin, { ...P, itens: [{ codigo: 'COMUM-9', quantity: 1, ml_item_id: 'MLB-CAT' }] },
      { kit: { incerto: false } });
    expect([...b.refs]).toEqual([refBaixa('mercado_livre', 91, 'COMP-P')]);
    expect(r3.divergentes).toEqual([{ mlItemId: 'MLB-CAT', resolvido: 'COMUM-9', identidade: 'COMP-P' }]);
  });

  it('leitura incerta: item comum comprovado por vínculo baixa já; o participante fica para depois', async () => {
    const b = bancoKit({
      vinculos: [{ sku: '00000029', item_externo_id: 'MLB-COMUM' }, { sku: 'KIT-PB-M', item_externo_id: 'MLB-KIT' }],
      participantes: ['KIT-PB-M'],
    });
    const r = await registrarBaixaVenda(b.admin, {
      ...P, itens: [{ codigo: '00000029', quantity: 1, ml_item_id: 'MLB-COMUM' }, { codigo: 'VELHO', quantity: 1, ml_item_id: 'MLB-KIT' }],
    }, { kit: { incerto: true } });
    expect([...b.refs]).toEqual([refBaixa('mercado_livre', 91, '00000029')]);
    expect(r.adiados.map((i) => i.ml_item_id)).toEqual(['MLB-KIT']);
    expect(b.identidade.map((i) => i.codigo)).toEqual(['00000029']);
  });

  it('identidade ilegível: nada baixa nesta execução', async () => {
    const b = bancoKit({});
    const from = b.admin.from;
    b.admin.from = (t: string) => { if (t === 'kit_venda_identidade') throw new Error('fora'); return from(t); };
    const r = await registrarBaixaVenda(b.admin, { ...P, itens: [{ codigo: 'A', quantity: 1, ml_item_id: 'MLB1' }] },
      { kit: { incerto: false } });
    expect(r.adiados).toHaveLength(1);
    expect([...b.refs]).toEqual([]);
  });

  it('sem o módulo (sem opção kit): caminho de hoje, nenhuma leitura de identidade', async () => {
    const b = bancoKit({});
    const lidas: string[] = [];
    const from = b.admin.from;
    b.admin.from = (t: string) => { lidas.push(t); return from(t); };
    await registrarBaixaVenda(b.admin, { ...P, itens: [{ codigo: 'A', quantity: 1, ml_item_id: 'MLB1' }] });
    expect([...b.refs]).toEqual([refBaixa('mercado_livre', 91, 'A')]);
    expect(lidas).not.toContain('kit_venda_identidade');
  });
});

describe('classificarItensKit (cancelamento)', () => {
  it('usa o SKU da identidade da baixa, não o resolvido agora', async () => {
    const b = bancoKit({});
    b.identidade.push({ org_id: 'org-1', canal: 'mercado_livre', order_id: '5', ml_item_id: 'MLB1', variation_id: '', codigo: 'COMP-P' });
    const c = await classificarItensKit(b.admin, {
      orgId: 'org-1', canal: 'mercado_livre', orderId: 5, itens: [{ codigo: 'OUTRO', quantity: 1, ml_item_id: 'MLB1' }], incerto: true,
    });
    expect(c.certos.map((i) => i.codigo)).toEqual(['COMP-P']);
    expect(c.incertos).toEqual([]);
  });
});

describe('avisarKitsZerados', () => {
  /** Ledger em memória: só movimentos de zeragem; `update` grava `kit_aviso_enviado_em` por id. */
  function bancoAviso(movs: Array<{ id: string; codigo: string; referencia_externa: string }>) {
    const linhas = movs.map((m) => ({ ...m, kit_aviso_enviado_em: null as string | null }));
    const skus = [
      { codigo: 'KIT-DESLIGADA', kits_variacao: { reposicao_auto: false, so_em_kit: true } },
      { codigo: 'KIT-INDIVIDUAL', kits_variacao: { reposicao_auto: true, so_em_kit: false } },
      { codigo: 'KIT-AUTO', kits_variacao: { reposicao_auto: true, so_em_kit: true } },
    ];
    const filtrosMov: Array<[string, unknown]> = [];
    const from = (tabela: string) => {
      let patch: Record<string, unknown> | null = null;
      let id: unknown = null;
      // deno-lint-ignore no-explicit-any
      const q: any = {
        select: () => q, gt: () => q,
        update: (p: Record<string, unknown>) => { patch = p; return q; },
        eq: (k: string, v: unknown) => { if (k === 'id') id = v; return q; },
        is: (k: string, v: unknown) => { filtrosMov.push([k, v]); return q; },
        in: (k: string, v: unknown) => { filtrosMov.push([k, v]); return q; },
        then: (res: (v: unknown) => unknown) => {
          if (tabela === 'kit_variacao_skus') return Promise.resolve({ data: skus, error: null }).then(res);
          if (patch) {
            const l = linhas.find((x) => x.id === id);
            if (l) Object.assign(l, patch);
            return Promise.resolve({ error: null }).then(res);
          }
          const manuais = (filtrosMov.find(([k]) => k === 'codigo')?.[1] ?? []) as string[];
          return Promise.resolve({
            data: linhas.filter((l) => l.kit_aviso_enviado_em === null && manuais.includes(l.codigo)), error: null,
          }).then(res);
        },
      };
      return q;
    };
    // deno-lint-ignore no-explicit-any
    return { admin: { from } as any, linhas, filtrosMov };
  }

  it('falha no envio não marca; a próxima varredura envia uma vez e marca', async () => {
    const b = bancoAviso([{ id: 'mov-1', codigo: 'KIT-DESLIGADA', referencia_externa: 'mercado_livre:123:KIT-DESLIGADA' }]);
    const enviados: Array<{ texto: string; chave: string }> = [];
    let falhar = true;
    const deps = {
      notificar: (_a: unknown, _o: string, _c: string, texto: string, o: { chave: string }) => {
        if (falhar) return Promise.reject(new Error('telegram fora'));
        enviados.push({ texto, chave: o.chave });
        return Promise.resolve();
      },
    };
    expect(await avisarKitsZerados(b.admin, deps as never, 'org-1')).toBe(0);
    expect(b.linhas[0].kit_aviso_enviado_em).toBeNull();
    falhar = false;
    expect(await avisarKitsZerados(b.admin, deps as never, 'org-1')).toBe(1);
    expect(await avisarKitsZerados(b.admin, deps as never, 'org-1')).toBe(0);
    expect(enviados).toEqual([{ texto: expect.stringContaining('pedido 123'), chave: 'kit_zerado:mov-1' }]);
    expect(b.linhas[0].kit_aviso_enviado_em).not.toBeNull();
  });

  it('só kits em modo manual, sem janela de tempo', async () => {
    const b = bancoAviso([]);
    await avisarKitsZerados(b.admin, { notificar: () => Promise.resolve() }, 'org-1');
    expect(b.filtrosMov).toContainEqual(['codigo', ['KIT-DESLIGADA', 'KIT-INDIVIDUAL']]);
    expect(b.filtrosMov).toContainEqual(['kit_aviso_enviado_em', null]);
  });
});

/** `bancoKit` + estorno com tombstone, como a RPC real: estorno sem baixa grava o tombstone, e a baixa tardia
 *  da mesma referência não debita. */
function comEstorno(b: ReturnType<typeof bancoKit>) {
  const tombstones = new Set<string>();
  const debitos: string[] = [];
  const rpcBaixa = b.admin.rpc;
  b.admin.rpc = (fn: string, a: Record<string, unknown>) => {
    if (fn === 'estornar_estoque') {
      const ref = a.p_ref_venda as string;
      if (b.refs.has(ref)) return Promise.resolve({ data: { aplicado: true, motivo: 'estorno_venda' }, error: null });
      tombstones.add(ref);
      return Promise.resolve({ data: { aplicado: false, motivo: 'sem_baixa_registrada' }, error: null });
    }
    if (fn === 'baixar_estoque' && tombstones.has(a.p_ref as string)) {
      return Promise.resolve({ data: { aplicado: false, motivo: 'cancelada_antes_da_baixa' }, error: null });
    }
    if (fn === 'baixar_estoque' && !b.refs.has(a.p_ref as string)) debitos.push(a.p_ref as string);
    return rpcBaixa(fn, a);
  };
  return { tombstones, debitos };
}

describe('cancelamento antes da baixa fixa a identidade (rodada 2)', () => {
  it('cancelamento resolve A; baixa tardia que resolveria B não debita', async () => {
    const b = bancoKit({ participantes: ['KIT-A'] });
    const x = comEstorno(b);
    const deps = {
      classificarItensKit, gravarIdentidades,
      estornarVendaCancelada,
      skusParticipantes: () => Promise.resolve(new Set(['KIT-A'])),
      agendarCancelamentoKit: () => Promise.resolve([]),
      despacharPushPendente: () => Promise.resolve({ marcados: 0, falhas: 0 }),
      enfileirarSincronizacaoEstoque: () => Promise.resolve('x'),
      registrarPendenciaKit: () => Promise.resolve(),
    } as unknown as DepsCancelamento;
    const pedido = { orgId: 'org-1', userId: null, canal: 'mercado_livre', orderId: 300, statusPedido: 'cancelled',
      shipmentStatus: 'ready_to_ship', temEnvio: true, kitLigado: true };
    await tratarPedidoCancelado(b.admin, deps, { ...pedido, itens: [{ codigo: 'KIT-A', quantity: 1, ml_item_id: 'MLB-K' }] });
    expect(b.identidade.map((i) => i.codigo)).toEqual(['KIT-A']);
    expect([...x.tombstones]).toEqual([refBaixa('mercado_livre', 300, 'KIT-A')]);
    // Webhook `paid` atrasado, com outra resolução do mesmo item.
    const r = await registrarBaixaVenda(b.admin, {
      orgId: 'org-1', canal: 'mercado_livre', orderId: 300, logistica: 'propria', itens: [{ codigo: 'KIT-B', quantity: 1, ml_item_id: 'MLB-K' }],
    }, { kit: { incerto: false } });
    expect(x.debitos).toEqual([]);
    expect(r.divergentes).toEqual([{ mlItemId: 'MLB-K', resolvido: 'KIT-B', identidade: 'KIT-A' }]);
  });
});

describe('refazerBaixaAdiada (reconciliação, rodada 2)', () => {
  const P = { orgId: 'org-1', canal: 'mercado_livre', orderId: 400, logistica: 'propria' as const, kitLigado: true };

  it('ainda incerto: renova a obrigação e não é sucesso', async () => {
    const b = bancoKit({ participantes: ['COMP-P'] });
    const obrigacoes: string[] = [];
    const ok = await refazerBaixaAdiada(b.admin, {
      registrarPendenciaKit: (_a, _o, id, erro) => { obrigacoes.push(`${id}|${erro}`); return Promise.resolve(); },
      despachar: () => Promise.resolve(),
    }, { ...P, itens: [{ codigo: 'COMUM-9', quantity: 1, ml_item_id: 'MLB-CAT' }], incerto: true });
    expect(ok).toBe(false);
    expect(obrigacoes).toEqual([expect.stringMatching(/^400\|kit_baixa_adiada: adiado MLB-CAT/)]);
    expect([...b.refs]).toEqual([]);
  });

  it('leitura certa na retomada: baixa uma vez e conclui', async () => {
    const b = bancoKit({ participantes: ['COMP-P'] });
    const deps = { registrarPendenciaKit: () => Promise.reject(new Error('não devia')), despachar: () => Promise.resolve() };
    const item = { codigo: 'COMP-P', quantity: 1, ml_item_id: 'MLB-CAT' };
    expect(await refazerBaixaAdiada(b.admin, deps, { ...P, itens: [item], incerto: false })).toBe(true);
    expect(await refazerBaixaAdiada(b.admin, deps, { ...P, itens: [item], incerto: false })).toBe(true);
    expect([...b.refs]).toEqual([refBaixa('mercado_livre', 400, 'COMP-P')]);
  });

  it('retomada sem SKU resolvido: mantém a obrigação e alerta (nunca some em silêncio)', async () => {
    const b = bancoKit({});
    const obrigacoes: string[] = [];
    const alertas: Array<{ texto: string; chave: string }> = [];
    const ok = await refazerBaixaAdiada(b.admin, {
      registrarPendenciaKit: (_a, _o, id, erro) => { obrigacoes.push(`${id}|${erro}`); return Promise.resolve(); },
      despachar: () => Promise.resolve(),
      alertar: (texto, chave) => { alertas.push({ texto, chave }); return Promise.resolve(); },
    }, { ...P, itens: [{ codigo: null, quantity: 1, ml_item_id: 'MLB-SEM', titulo: 'Blusa' }], incerto: false });
    expect(ok).toBe(false);
    expect(obrigacoes).toEqual([expect.stringContaining('sem SKU')]);
    expect(alertas).toEqual([{ texto: expect.stringContaining('pedido 400'), chave: 'kit_baixa_adiada:400' }]);
  });

  it('diagnóstico sem SKU que falha ao gravar: a retomada ainda não é sucesso (rodada 4)', async () => {
    const b = bancoKit({});
    const from = b.admin.from;
    b.admin.from = (t: string) => {
      const q = from(t);
      if (t === 'estoque_movimentos') q.insert = () => Promise.resolve({ error: { code: '42501', message: 'permission denied' } });
      return q;
    };
    const obrigacoes: string[] = [];
    const ok = await refazerBaixaAdiada(b.admin, {
      registrarPendenciaKit: (_a, _o, id, erro) => { obrigacoes.push(`${id}|${erro}`); return Promise.resolve(); },
      despachar: () => Promise.resolve(),
      alertar: () => Promise.resolve(),
    }, { ...P, itens: [{ codigo: null, quantity: 1, ml_item_id: 'MLB-SEM' }], incerto: false });
    expect(ok).toBe(false);
    expect(obrigacoes).toEqual([expect.stringContaining('sem SKU: MLB-SEM')]);
  });

  // ADR-0223: a retomada relê a logística do pedido.
  it('refazer: fulfillment encerra', async () => {
    const b = bancoKit({ participantes: ['COMP-P'] });
    const obrigacoes: string[] = [];
    let despachos = 0;
    const ok = await refazerBaixaAdiada(b.admin, {
      registrarPendenciaKit: (_a, _o, id, erro) => { obrigacoes.push(`${id}|${erro}`); return Promise.resolve(); },
      despachar: () => { despachos++; return Promise.resolve(); },
      alertar: () => Promise.resolve(),
    }, { ...P, logistica: 'fulfillment', itens: [{ codigo: 'COMP-P', quantity: 1, ml_item_id: 'MLB-CAT' }], incerto: false });
    expect(ok).toBe(true);
    expect(obrigacoes).toEqual([]);
    expect(despachos).toBe(0);
    expect([...b.refs]).toEqual([]);
  });

  it('refazer: desconhecida renova', async () => {
    const b = bancoKit({ participantes: ['COMP-P'] });
    const obrigacoes: string[] = [];
    const alertas: string[] = [];
    const ok = await refazerBaixaAdiada(b.admin, {
      registrarPendenciaKit: (_a, _o, id, erro) => { obrigacoes.push(`${id}|${erro}`); return Promise.resolve(); },
      despachar: () => Promise.resolve(),
      alertar: (t) => { alertas.push(t); return Promise.resolve(); },
    }, { ...P, logistica: 'desconhecida', itens: [{ codigo: 'COMP-P', quantity: 1, ml_item_id: 'MLB-CAT' }], incerto: false });
    expect(ok).toBe(false);
    expect(obrigacoes).toEqual(['400|logistica_desconhecida: aguardando o envio do pedido']);
    expect(alertas).toEqual([]);
    expect([...b.refs]).toEqual([]);
  });

  it('refazer sem kit: sem opts.kit', async () => {
    const b = bancoKit({ participantes: ['COMP-P'] });
    const tabelas: string[] = [];
    const rpcs: string[] = [];
    const from = b.admin.from;
    const rpc = b.admin.rpc;
    b.admin.from = (t: string) => { tabelas.push(t); return from(t); };
    b.admin.rpc = (fn: string, a: Record<string, unknown>) => { rpcs.push(fn); return rpc(fn, a); };
    const ok = await refazerBaixaAdiada(b.admin, {
      registrarPendenciaKit: () => Promise.reject(new Error('não devia')), despachar: () => Promise.resolve(),
      alertar: () => Promise.resolve(),
    }, { ...P, kitLigado: false, itens: [{ codigo: 'COMP-P', quantity: 1, ml_item_id: 'MLB-CAT' }], incerto: true });
    expect(ok).toBe(true);
    expect(tabelas).not.toContain('kit_venda_identidade');
    expect(rpcs).not.toContain('kit_skus_participantes');
    expect([...b.refs]).toEqual([refBaixa('mercado_livre', 400, 'COMP-P')]);
  });

  // ADR-0223: sem kit, a obrigação veio só da logística desconhecida; o webhook não avisou (listas vazias). A retomada
  // avisa pela mesma reserva do webhook (estoque_venda_sem_sku / estoque_sku_desconhecido por pedido): sai uma vez só.
  function reservas() {
    const feitas = new Set<string>();
    const avisos: string[] = [];
    return {
      avisos, feitas,
      avisarSemBaixa: { reservar: (e: string, c: string) => Promise.resolve(!feitas.has(`${e}:${c}`) && !!feitas.add(`${e}:${c}`)),
        notificar: (t: string) => { avisos.push(t); return Promise.resolve(); } },
    };
  }

  it('refazer sem kit, item sem SKU → true, avisa uma vez pela reserva do webhook', async () => {
    const b = bancoKit({});
    const alertas: string[] = [];
    const r = reservas();
    const ok = await refazerBaixaAdiada(b.admin, {
      registrarPendenciaKit: () => Promise.reject(new Error('não devia')), despachar: () => Promise.resolve(),
      alertar: (t) => { alertas.push(t); return Promise.resolve(); }, avisarSemBaixa: r.avisarSemBaixa,
    }, { ...P, kitLigado: false, itens: [{ codigo: null, quantity: 1, ml_item_id: 'MLB-SEM', titulo: 'Blusa' }], incerto: false });
    expect(ok).toBe(true);
    expect(alertas).toEqual([]);
    expect(r.avisos).toEqual([expect.stringContaining('Venda sem SKU reconhecido (pedido 400)')]);
    expect([...r.feitas]).toEqual(['estoque_venda_sem_sku:400']);
  });

  it('refazer sem kit, SKU fora do catálogo → true, avisa uma vez (deferred 16)', async () => {
    const b = bancoKit({});
    const rpc = b.admin.rpc;
    b.admin.rpc = (fn: string, a: Record<string, unknown>) => (fn === 'baixar_estoque'
      ? Promise.resolve({ data: { aplicado: false, motivo: 'sku_nao_encontrado' }, error: null }) : rpc(fn, a));
    const r = reservas();
    const deps = {
      registrarPendenciaKit: () => Promise.reject(new Error('não devia')), despachar: () => Promise.resolve(),
      alertar: () => Promise.resolve(), avisarSemBaixa: r.avisarSemBaixa,
    };
    const p = { ...P, kitLigado: false, itens: [{ codigo: 'SUMIU-1', quantity: 2, ml_item_id: 'MLB-X' }], incerto: false };
    expect(await refazerBaixaAdiada(b.admin, deps, p)).toBe(true);
    // Webhook ou outra retomada com a mesma reserva: não repete.
    expect(await refazerBaixaAdiada(b.admin, deps, p)).toBe(true);
    expect(r.avisos).toEqual([expect.stringContaining('Venda de SKU fora do catálogo (pedido 400)')]);
    expect(r.avisos[0]).toContain('• SUMIU-1 — 2 un.');
  });

  it('obrigação não gravada: lança (o pedido conta como falha)', async () => {
    const b = bancoKit({});
    await expect(refazerBaixaAdiada(b.admin, {
      registrarPendenciaKit: () => Promise.reject(new Error('banco fora')), despachar: () => Promise.resolve(),
    }, { ...P, itens: [{ codigo: 'X', quantity: 1, ml_item_id: 'MLB-X' }], incerto: true })).rejects.toThrow('banco fora');
  });
});

describe('estornarVendaCancelada', () => {
  it('devolve os SKUs creditados nesta execução', async () => {
    const { admin } = fakeAdmin({}, {
      estornar_estoque: (a) => (a.p_codigo === 'A'
        ? { aplicado: true, motivo: 'estorno_venda' }
        : { aplicado: false, motivo: 'duplicata' }),
    });
    const r = await estornarVendaCancelada(admin, {
      orgId: 'org-1', canal: 'mercado_livre', orderId: 9,
      itens: [{ codigo: 'A', quantity: 1 }, { codigo: 'B', quantity: 1 }],
    });
    expect(r.aplicados).toEqual(['A']);
  });
});

describe('agendarCancelamentoKit', () => {
  const ITENS = [
    { sku: 'KIT-PB-M', item_externo_id: 'MLB1', user_product_id: 'UP1', catalog_listing_id: 'MLB9' },
  ];

  it('cria transferência cancelamento por kit, enfileira e tira o estorno do push', async () => {
    const enfileirados: string[] = [];
    const { admin, rpcChamadas, chamadas } = fakeAdmin({
      kit_variacao_skus: [{ codigo: 'KIT-PB-M', kit_id: 'kit-1' }],
      anuncios_externos_itens: ITENS,
      estoque_movimentos: [{ id: 'est-1' }],
    }, { kit_criar_transferencia: () => ({ ok: true, id: 't-1' }) });
    const ids = await agendarCancelamentoKit(admin, (id) => { enfileirados.push(id); return Promise.resolve(); }, {
      orgId: 'org-1', canal: 'mercado_livre', orderId: 77, codigos: ['KIT-PB-M', 'COMP-P'],
    });
    expect(rpcChamadas[0]).toEqual({
      fn: 'kit_criar_transferencia',
      args: {
        p_org: 'org-1', p_kit: 'kit-1', p_tipo: 'cancelamento',
        p_itens: [{ codigo: 'KIT-PB-M', quantidade: 0 }],
        p_alvos: [{ codigo: 'KIT-PB-M', up_id: 'UP1', item_ids: ['MLB1', 'MLB9'] }],
      },
    });
    expect(enfileirados).toEqual(['t-1']);
    expect(ids).toEqual(['est-1']);
    const marca = chamadas.find((c) => c.tabela === 'estoque_movimentos' && c.op === 'update');
    expect(marca?.filtros).toContainEqual(['in', 'referencia_externa', [`estorno:${refBaixa('mercado_livre', 77, 'KIT-PB-M')}`]]);
    // Item retirado não é alvo.
    const leitura = chamadas.find((c) => c.tabela === 'anuncios_externos_itens');
    expect(leitura?.filtros).toContainEqual(['eq', 'retirado', false]);
  });

  it.each<[string, () => Promise<boolean>]>([
    ['peça no Full', async () => true],
    ['leitura falha', async () => { throw new Error('ML 500'); }],
  ])('ADR-0223 §5: %s → nenhuma transferência, o estorno fica no push', async (_n, temFull) => {
    const { admin, rpcChamadas, chamadas } = fakeAdmin({
      kit_variacao_skus: [{ codigo: 'KIT-PB-M', kit_id: 'kit-1' }],
      anuncios_externos_itens: ITENS,
    }, { kit_criar_transferencia: () => ({ ok: true, id: 't-1' }) });
    expect(await agendarCancelamentoKit(admin, () => Promise.resolve(), {
      orgId: 'org-1', canal: 'mercado_livre', orderId: 77, codigos: ['KIT-PB-M'],
    }, undefined, temFull)).toEqual([]);
    expect(rpcChamadas).toEqual([]);
    expect(chamadas.some((c) => c.op === 'update')).toBe(false);
  });

  it.each<[string, (up: string) => Promise<boolean>]>([
    ['outra peça do kit no Full', async (up) => up === 'UP-B'],
    ['outra peça do kit ilegível', async (up) => { if (up === 'UP-B') throw new Error('ML 500'); return false; }],
  ])('ADR-0223 §5 (I2): %s → nenhuma transferência', async (_n, temFull) => {
    const lidos: string[] = [];
    const { admin, rpcChamadas } = fakeAdmin({
      kit_variacao_skus: [{ id: 's1', codigo: 'KIT-PB-M', kit_id: 'kit-1' }],
      kit_variacao_componentes: [{ kit_sku_id: 's1', codigo: 'COMP-B' }],
      anuncios_externos_itens: [...ITENS, { sku: 'COMP-B', item_externo_id: 'MLB-B', user_product_id: 'UP-B', catalog_listing_id: null }],
    }, { kit_criar_transferencia: () => ({ ok: true, id: 't-1' }) });
    expect(await agendarCancelamentoKit(admin, () => Promise.resolve(), {
      orgId: 'org-1', canal: 'mercado_livre', orderId: 77, codigos: ['KIT-PB-M'],
    }, undefined, async (up, ids) => { lidos.push(up); return temFull(up); })).toEqual([]);
    expect(lidos).toContain('UP-B');
    expect(rpcChamadas.filter((r) => r.fn === 'kit_criar_transferencia')).toEqual([]);
  });

  // I2: o mesmo SKU com dois vínculos vivos em UPs diferentes (um próprio, um Full) — a ordem não decide.
  const DOIS_UPS = [...ITENS, { sku: 'KIT-PB-M', item_externo_id: 'MLB2', user_product_id: 'UP2', catalog_listing_id: null }];
  it.each([['UP1'], ['UP2']])('ADR-0223 §5 (I2): SKU com dois UPs vivos, Full em %s → nenhuma transferência', async (upFull) => {
    const { admin, rpcChamadas } = fakeAdmin({
      kit_variacao_skus: [{ codigo: 'KIT-PB-M', kit_id: 'kit-1' }],
      anuncios_externos_itens: DOIS_UPS,
    }, { kit_criar_transferencia: () => ({ ok: true, id: 't-1' }) });
    expect(await agendarCancelamentoKit(admin, () => Promise.resolve(), {
      orgId: 'org-1', canal: 'mercado_livre', orderId: 77, codigos: ['KIT-PB-M'],
    }, undefined, async (up) => up === upFull)).toEqual([]);
    expect(rpcChamadas.filter((r) => r.fn === 'kit_criar_transferencia')).toEqual([]);
  });
  it('ADR-0223 §5 (F): vários itens vivos no mesmo UP leem a oferta uma vez só por UP', async () => {
    const lidos: string[] = [];
    const { admin } = fakeAdmin({
      kit_variacao_skus: [{ id: 's1', codigo: 'KIT-PB-M', kit_id: 'kit-1' }],
      kit_variacao_componentes: [{ kit_sku_id: 's1', codigo: 'COMP-B' }],
      anuncios_externos_itens: [...ITENS, { sku: 'KIT-PB-M', item_externo_id: 'MLB1b', user_product_id: 'UP1', catalog_listing_id: null },
        { sku: 'COMP-B', item_externo_id: 'MLB-B', user_product_id: 'UP-B', catalog_listing_id: null },
        { sku: 'COMP-B', item_externo_id: 'MLB-Bb', user_product_id: 'UP-B', catalog_listing_id: null }],
    }, { kit_criar_transferencia: () => ({ ok: true, id: 't-1' }) });
    await agendarCancelamentoKit(admin, () => Promise.resolve(), {
      orgId: 'org-1', canal: 'mercado_livre', orderId: 77, codigos: ['KIT-PB-M'],
    }, undefined, async (up) => { lidos.push(up); return false; });
    expect([...lidos].sort()).toEqual(['UP-B', 'UP1']);
  });
  it.each([['MLB1', 'MLB2'], ['MLB2', 'MLB1']])(
    'ADR-0223 §5 (R5): mesmo UP com itens %s e %s, busca só com MLB1 → nenhuma transferência, nas duas ordens', async (x, y) => {
      const lidos: string[][] = [];
      const { admin, rpcChamadas } = fakeAdmin({
        kit_variacao_skus: [{ codigo: 'KIT-PB-M', kit_id: 'kit-1' }],
        anuncios_externos_itens: [x, y].map((id) => ({ sku: 'KIT-PB-M', item_externo_id: id, user_product_id: 'UP1', catalog_listing_id: null })),
      }, { kit_criar_transferencia: () => ({ ok: true, id: 't-1' }) });
      const temFull = async (_up: string, ids: string[]) => {
        lidos.push(ids);
        if (ids.includes('MLB2')) throw new Error('UP UP1: busca sem MLB2');
        return false;
      };
      const erro = vi.spyOn(console, 'error').mockImplementation(() => {});
      expect(await agendarCancelamentoKit(admin, () => Promise.resolve(), {
        orgId: 'org-1', canal: 'mercado_livre', orderId: 77, codigos: ['KIT-PB-M'],
      }, undefined, temFull)).toEqual([]);
      erro.mockRestore();
      expect(rpcChamadas.filter((r) => r.fn === 'kit_criar_transferencia')).toEqual([]);
      expect(lidos).toHaveLength(1);
    });
  it('ADR-0223 §5 (I2): SKU com dois UPs vivos fora do Full → transferência com o alvo de sempre', async () => {
    const lidos: string[] = [];
    const { admin, rpcChamadas } = fakeAdmin({
      kit_variacao_skus: [{ codigo: 'KIT-PB-M', kit_id: 'kit-1' }],
      anuncios_externos_itens: DOIS_UPS,
    }, { kit_criar_transferencia: () => ({ ok: true, id: 't-1' }) });
    await agendarCancelamentoKit(admin, () => Promise.resolve(), {
      orgId: 'org-1', canal: 'mercado_livre', orderId: 77, codigos: ['KIT-PB-M'],
    }, undefined, async (up) => { lidos.push(up); return false; });
    expect(lidos).toEqual(expect.arrayContaining(['UP1', 'UP2']));
    expect(rpcChamadas.find((r) => r.fn === 'kit_criar_transferencia')?.args.p_alvos)
      .toEqual([{ codigo: 'KIT-PB-M', up_id: 'UP1', item_ids: ['MLB1', 'MLB9'] }]);
  });

  it('SKU retirado (sem item vivo): sem transferência, o estorno fica no push', async () => {
    const { admin, rpcChamadas } = fakeAdmin({
      kit_variacao_skus: [{ codigo: 'KIT-PB-M', kit_id: 'kit-1' }],
      anuncios_externos_itens: [],
    }, {});
    expect(await agendarCancelamentoKit(admin, () => Promise.resolve(), {
      orgId: 'org-1', canal: 'mercado_livre', orderId: 77, codigos: ['KIT-PB-M'],
    })).toEqual([]);
    expect(rpcChamadas).toEqual([]);
  });

  it('transferência recusada (up_ocupado): nada marcado, o outbox segue', async () => {
    const { admin, chamadas } = fakeAdmin({
      kit_variacao_skus: [{ codigo: 'KIT-PB-M', kit_id: 'kit-1' }],
      anuncios_externos_itens: ITENS,
    }, { kit_criar_transferencia: () => ({ ok: false, motivo: 'up_ocupado' }) });
    expect(await agendarCancelamentoKit(admin, () => Promise.resolve(), {
      orgId: 'org-1', canal: 'mercado_livre', orderId: 77, codigos: ['KIT-PB-M'],
    })).toEqual([]);
    expect(chamadas.some((c) => c.op === 'update')).toBe(false);
  });

  it('Encerrar kit: estorno em SKU de kit encerrado não vira transferência e avisa o saldo preso (não remonta)', async () => {
    const avisos: string[] = [];
    const { admin, rpcChamadas } = fakeAdmin({
      kit_variacao_skus: [{ codigo: 'KIT-PB-M', kit_id: 'kit-1', kits_variacao: { status: 'encerrado' } }],
      anuncios_externos_itens: ITENS,
    }, { kit_criar_transferencia: () => ({ ok: true, id: 't-1' }) });
    expect(await agendarCancelamentoKit(admin, () => Promise.resolve(), {
      orgId: 'org-1', canal: 'mercado_livre', orderId: 77, codigos: ['KIT-PB-M'],
    }, async () => { avisos.push('varredura'); })).toEqual([]);
    expect(rpcChamadas).toEqual([]);
    expect(avisos).toEqual(['varredura']);
  });

  it('componente individual (não é SKU de kit) não vira transferência cancelamento', async () => {
    const { admin, rpcChamadas } = fakeAdmin({ kit_variacao_skus: [] }, {});
    expect(await agendarCancelamentoKit(admin, () => Promise.resolve(), {
      orgId: 'org-1', canal: 'mercado_livre', orderId: 77, codigos: ['COMP-P'],
    })).toEqual([]);
    expect(rpcChamadas).toEqual([]);
  });
});
