import { describe, expect, it } from 'vitest';
import { type FatosElegibilidade, MSG_PAR_NAO_SUPORTADO, motivoInelegivel, motivoTravaOferta } from '../elegibilidade.ts';
import { oferta } from '../ofertas.ts';

const o = (id: string, preco: number | null) => oferta({ promocao_id: id, tipo: 'DEAL', status: 'started', preco, offer_id: null, inicio: null, fim: null });

const ok = (): FatosElegibilidade => ({
  vivo: { preco: 10, variacoes: null, status: 'active', sub_status: [], catalog_listing: false, relacoes: [] },
  ehKit: false, ofertas: [], familiaPublicando: false, migracaoPxv: false,
});
const MODERADO = 'Anúncio moderado, encerrado ou inativo';

describe('motivoInelegivel', () => {
  it('elegível → null (active e paused)', () => {
    expect(motivoInelegivel(ok())).toBeNull();
    const f = ok(); f.vivo.status = 'paused';
    expect(motivoInelegivel(f)).toBeNull();
  });
  it('status fora de active/paused → moderado', () => {
    for (const s of ['closed', 'under_review', 'inactive']) {
      const f = ok(); f.vivo.status = s;
      expect(motivoInelegivel(f)).toBe(MODERADO);
    }
  });
  it('sub_status bloqueante → moderado; out_of_stock sozinho não bloqueia', () => {
    for (const s of ['forbidden', 'waiting_for_patch', 'poor_quality_thumbnail', 'poor_quality_picture']) {
      const f = ok(); f.vivo.sub_status = ['out_of_stock', s];
      expect(motivoInelegivel(f)).toBe(MODERADO);
    }
    const f = ok(); f.vivo.sub_status = ['out_of_stock'];
    expect(motivoInelegivel(f)).toBeNull();
  });
  it('kit', () => expect(motivoInelegivel({ ...ok(), ehKit: true })).toBe('Kit Virtual não entra no reajuste'));
  it('catálogo sem par e par único sem variação são elegíveis (ADR-0196, emenda 2026-11-30)', () => {
    const a = ok(); a.vivo.catalog_listing = true;
    const b = ok(); b.vivo.relacoes = [{ id: 'MLB2', variation_id: null }];
    expect(motivoInelegivel(a)).toBeNull();
    expect(motivoInelegivel(b)).toBeNull();
  });
  it('relação por variação ou mais de um relacionado → par não suportado', () => {
    const a = ok(); a.vivo.relacoes = [{ id: 'MLB2', variation_id: '123' }];
    const b = ok(); b.vivo.relacoes = [{ id: 'MLB2', variation_id: null }, { id: 'MLB3', variation_id: null }];
    expect(motivoInelegivel(a)).toBe(MSG_PAR_NAO_SUPORTADO);
    expect(motivoInelegivel(b)).toBe(MSG_PAR_NAO_SUPORTADO);
  });
  it('oferta vigente deixa de excluir', () => {
    expect(motivoInelegivel({ ...ok(), ofertas: [o('P', 39.9)] })).toBeNull();
  });
  it('promoção inconclusiva', () => {
    expect(motivoInelegivel({ ...ok(), ofertas: null })).toBe('Não foi possível conferir promoções — tente de novo');
  });
  it.each(['LIGHTNING', 'SMART_LIGHTNING'])('%s é elegível em `started` e `pending` (Teste 2, 07/11): quem barra é a trava', (tipo) => {
    expect(motivoInelegivel({ ...ok(), ofertas: [{ ...o('L', 100), tipo }] })).toBeNull();
    expect(motivoInelegivel({ ...ok(), ofertas: [{ ...o('L', 100), tipo, status: 'pending' }] })).toBeNull();
  });
  it('família publicando', () => expect(motivoInelegivel({ ...ok(), familiaPublicando: true })).toBe('Família em publicação/atualização'));
  it('migração PxV', () => expect(motivoInelegivel({ ...ok(), migracaoPxv: true })).toBe('Migração para preço por variação em curso'));
  it('ordem: moderado > kit > catálogo > inconclusiva > família > migração', () => {
    const t: FatosElegibilidade = {
      vivo: { preco: 10, variacoes: null, status: 'closed', sub_status: [], catalog_listing: true, relacoes: [{ id: 'MLB2', variation_id: '1' }] },
      ehKit: true, ofertas: null, familiaPublicando: true, migracaoPxv: true,
    };
    expect(motivoInelegivel(t)).toBe(MODERADO);
    t.vivo.status = 'active';
    expect(motivoInelegivel(t)).toBe('Kit Virtual não entra no reajuste');
    t.ehKit = false;
    expect(motivoInelegivel(t)).toBe(MSG_PAR_NAO_SUPORTADO);
    t.vivo.relacoes = [];
    expect(motivoInelegivel(t)).toBe('Não foi possível conferir promoções — tente de novo');
    t.ofertas = [];
    expect(motivoInelegivel(t)).toBe('Família em publicação/atualização');
    t.familiaPublicando = false;
    expect(motivoInelegivel(t)).toBe('Migração para preço por variação em curso');
  });
});

describe('motivoTravaOferta', () => {
  it('alvo igual ou abaixo da maior oferta trava; um centavo acima passa', () => {
    expect(motivoTravaOferta(39.9, [o('P', 39.9)])).toBe('Preço igual ou abaixo da oferta de R$ 39,90 — ajuste a oferta antes');
    expect(motivoTravaOferta(39.91, [o('P', 39.9)])).toBeNull();
  });
  it('vale a maior das ofertas', () => {
    expect(motivoTravaOferta(50, [o('P', 39.9), o('Q', 1234.5)])).toMatch(/R\$ 1\.234,50/);
  });
  it('sem ofertas não trava', () => expect(motivoTravaOferta(10, [])).toBeNull());
  it('oferta sem preço comprovado é inconclusiva', () => {
    expect(motivoTravaOferta(500, [o('P', 39.9), o('Q', null)])).toBe('Não foi possível conferir promoções — tente de novo');
  });
});
