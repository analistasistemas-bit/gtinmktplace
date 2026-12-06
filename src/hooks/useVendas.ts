import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { buscarVendas, marcaDagua, mesclarVendas, type Venda, type OrigemVenda } from '@/lib/faturamento';
import type { Janela } from '@/lib/metricas';
import type { CanalAtivo } from '@/lib/canal-ativo';
import { useOrgEfetivaId } from '@/hooks/useOrgEfetivaId';

/** Chave de cache da janela = o limite da busca, por DIAS INTEIROS com folga: 21:00 local do dia anterior ao do
 *  `desde` até 03:00 local do dia seguinte ao do `ate` − 1 ms, em ISO. O `queryFn` filtra SÓ pela chave (nunca pela janela da tela nem pelo
 *  relógio), então o filtro é o mesmo em todo fetch da chave e o delta por marca d'água (ADR-0082) fica correto; o
 *  `select` corta a `[desde, ate]` exata de quem chama. Assim o corte que anda com a tela aberta (`useJanela`, a cada
 *  60 s) não muda a chave dentro do mesmo dia — sem carga completa por minuto (egress, ADR-0081) — e preset, range e o
 *  "anterior" de Hoje que caem nos mesmos dias dividem o cache (emenda 2026-12-06b do ADR-0082).
 *
 *  Folga e não meia-noite: na volta do horário de verão a meia-noite pode se repetir (montar a hora local pega a 1ª
 *  ocorrência e a hora repetida ficaria fora) e há dia que não começa à meia-noite (montar 00:00 pula para depois do
 *  1º instante). As sobras das pontas são cortadas no `select`.
 *  Função pura: janela congelada (tela não migrada) mantém a chave depois da meia-noite. Em ISO (não 'AAAA-MM-DD')
 *  para trocar de fuso com o cache vivo virar chave nova. */
export function chaveJanela(janela: Janela): [string, string] {
  const d = new Date(janela.desde);
  const a = new Date(janela.ate);
  if (Number.isNaN(d.getTime()) || Number.isNaN(a.getTime())) return [janela.desde, janela.ate];
  const inicio = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1, 21);
  const fim = new Date(a.getFullYear(), a.getMonth(), a.getDate() + 1, 3).getTime() - 1;
  // Piso e teto: calendário com dia pulado (ex.: Apia, 30/12/2011) faria a folga cair dentro da janela.
  return [
    new Date(Math.min(inicio.getTime(), d.getTime())).toISOString(),
    new Date(Math.max(fim, a.getTime())).toISOString(),
  ];
}

/** Mesmo recorte do SQL (`gte desde` e `lte ate`), inclusive no empate do ms: o Postgres guarda µs e `Date.parse`
 *  corta em ms, então fração além do ms no mesmo ms do `ate` é DEPOIS do corte. Local de propósito: mexer no
 *  `dentroDaJanela` compartilhado abriria um buraco de < 1 ms na tendência da Vendas SKU (`jAnt.ate = j30.desde − 1 ms`). */
const FRACAO_ALEM_DO_MS = /\.\d{3}\d*[1-9]/;
function noRecorte(data: string | null, desde: string, ate: string): boolean {
  if (!data) return false;
  const t = Date.parse(data);
  const limite = Date.parse(ate);
  return t >= Date.parse(desde) && (t < limite || (t === limite && !FRACAO_ALEM_DO_MS.test(data)));
}

/** Vendas da janela da tela a partir do cache bruto da chave (o mesmo recorte do `select`). */
export function recortarVendas(vs: Venda[], janela: Janela): Venda[] {
  return vs.filter((v) => noRecorte(v.date_closed, janela.desde, janela.ate));
}

/** Chave do cache do `useVendas`. Exportada para quem confere o cache à frente do render (saque, F3 do ADR-0219).
 *  Org no fim: invalidateQueries(['vendas']) casa pelo prefixo, e o delta (ADR-0082) lê a marca d'água só
 *  do cache da própria org — resposta tardia de outra org cai na chave dela. */
export function chaveVendas(janela: Janela, origem: OrigemVenda, canal: CanalAtivo, orgId: string | null | undefined) {
  const [desdeChave, ateChave] = chaveJanela(janela);
  return ['vendas', desdeChave, ateChave, origem, canal, orgId] as const;
}

export function useVendas(janela: Janela, origem: OrigemVenda, canal: CanalAtivo = 'todos', enabled = true) {
  const qc = useQueryClient();
  const orgId = useOrgEfetivaId();
  const queryKey = chaveVendas(janela, origem, canal, orgId);
  // O cache da chave sobra nas duas pontas (21:00 da véspera .. 03:00 do dia seguinte): o recorte é o que impede KPI,
  // tabela e comparativo de cortes diferentes — e contagem em dobro no anterior de "range só hoje", que
  // termina hoje 00:00 e cai numa chave com o dia inteiro. Estável por limites: delta só com venda fora do
  // corte devolve a MESMA referência (structural sharing), sem recalcular KPIs nem o selo "Novo".
  const { desde, ate } = janela;
  const recortar = useCallback((vs: Venda[]) => recortarVendas(vs, { desde, ate }), [desde, ate]);
  return useQuery<Venda[], Error, Venda[], typeof queryKey>({
    queryKey,
    // Tempo real "leve": re-busca enquanto a aba está aberta e ao voltar o foco, para a venda
    // incorporada pelo webhook (ADR-0037) aparecer sozinha, sem clicar Sincronizar. O corte da tela anda com o
    // relógio do `useJanela` (60 s) sem mudar a chave no mesmo dia: a venda nova aparece no tick seguinte ao poll.
    // refetchIntervalInBackground fica off (default) → não consome quando a aba não está visível.
    // 3min (era 45s): o payload é a janela inteira de vendas com itens (~centenas de KB) e o
    // poll respondia por ~30% do egress da conta (ADR-0081). refetchOnWindowFocus cobre o
    // caso "voltei para a aba e quero ver agora".
    //
    // Poll incremental (ADR-0082): a partir do 2º tick, busca só o delta desde a marca d'água
    // (maior atualizado_em do cache atual) e mescla no que já tinha, em vez de rebaixar a janela
    // inteira a cada 3min. A marca vem sempre dos DADOS, nunca do relógio do cliente (clock skew
    // perderia updates em silêncio). Um tick sem mudança responde `[]` (~2 bytes) em vez de
    // ~120 KB. `prev.length > 0` garante que cache vazio (janela sem vendas) sempre faz fetch
    // completo, nunca fica preso em delta permanente.
    //
    // Filtro e cache SÓ do `queryKey` do contexto: nada da janela da tela (closure) nem do relógio aqui.
    // Carga completa passa por `mesclarVendas([])`: a paginação por offset repete a linha da fronteira se uma
    // venda entra durante a carga, e o agrupamento a somaria duas vezes.
    queryFn: async ({ queryKey: chave }) => {
      const [, desdeQ, ateQ, origemQ, canalQ] = chave;
      const filtro = { desde: desdeQ, ate: ateQ };
      const prev = qc.getQueryData<Venda[]>(chave);
      const marca = prev && prev.length > 0 ? marcaDagua(prev) : null;
      if (!marca) return mesclarVendas([], await buscarVendas(filtro, origemQ, canalQ));
      const delta = await buscarVendas(filtro, origemQ, canalQ, marca);
      return mesclarVendas(prev!, delta);
    },
    select: recortar,
    enabled: enabled && orgId != null,
    staleTime: 5 * 60_000,
    refetchInterval: 180_000,
    refetchOnWindowFocus: true,
  });
}

// ponytail: venda que SAI do filtro corrente (ex.: is_publiai flipando com filtro `origem`
// ativo) fica stale até o próximo fetch completo (troca de janela/canal/origem, ou cache vazio).
// O delta só enxerga updates de linhas que ainda casam o filtro atual — aceito, é o mesmo tipo de
// staleness que qualquer poll incremental tem, e o caso é raro (webhook não deveria re-matchear
// is_publiai depois de fechado).
