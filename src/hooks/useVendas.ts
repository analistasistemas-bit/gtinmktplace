import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { buscarVendas, marcaDagua, mesclarVendas, type Venda, type OrigemVenda } from '@/lib/faturamento';
import { diaLocal, type Janela } from '@/lib/metricas';
import type { CanalAtivo } from '@/lib/canal-ativo';
import { useOrgEfetivaId } from '@/hooks/useOrgEfetivaId';

/** Chave de cache da janela: `desde` inteiro, `ate` truncado na data SÓ quando a janela termina
 *  HOJE — hoje no fuso LOCAL (`diaLocal`), não em UTC. Comparar `ate.slice(0, 10)` com a data UTC
 *  de hoje quebrava o "Personalizado": em BRT, um range que termina ONTEM 23:59:59.999 vira HOJE
 *  em UTC, era truncado, e colidia com a chave de 'mes_atual' (mesmo `desde`) — a tela mostrava os
 *  números do mês inteiro em cima do range escolhido.
 *
 *  `resolverJanela` chama `new Date()`, então o `ate` de 'hoje'/'mes_atual'/'preset' é sempre
 *  "agora". Com o ISO cheio na chave, duas montagens do mesmo período viravam caches distintos —
 *  e como as abas do Faturamento desmontam ao trocar (Radix `TabsContent`), cada ida e volta
 *  refazia o fetch completo da janela e descartava o cache de que o delta do ADR-0082 depende.
 *  Trocar o `ate` pelo FIM DO DIA LOCAL de hoje (em ISO) resolve isso e é seguro PRA JANELA QUE
 *  TERMINA HOJE: não existe venda com `date_closed` no futuro, então duas janelas que terminam hoje
 *  cobrem o mesmo conjunto pelo lado de cima.
 *
 *  O segundo elemento da chave É o limite da busca (o `queryFn` lê do `queryKey`, nunca da janela da
 *  tela). O delta (ADR-0082) só é correto se o filtro de linhas for o MESMO em todo fetch da chave:
 *  com o `ate` congelado da tela (T0, memoizado) no filtro e a chave só com a data, venda fechada
 *  depois de T0 ficava fora do delta e, quando outra venda avançava a marca, sumia até a próxima carga
 *  completa. Em ISO (não 'AAAA-MM-DD') para trocar de fuso com o cache vivo virar chave nova.
 *  O cache da chave guarda então até o fim do dia; cada tela vê só a própria janela pelo `select`.
 *  Efeito intencional: esse ISO pode ser igual ao `ate` de um range que termina no mesmo dia (ex.: cache de
 *  'mes_atual' de ontem reaproveitado hoje pelo range 1º..ontem). Benigno: o filtro das duas é idêntico.
 *
 *  Fora disso — a janela "anterior" de 'hoje' (termina ONTEM na mesma hora do relógio de agora,
 *  comparativo "vs. anterior") e qualquer range/'Personalizado' com data passada — o `ate` fica
 *  inteiro na chave. Truncar aí colidiria duas janelas com hora de corte DIFERENTE no mesmo dia
 *  PASSADO: ex. "anterior" de 'hoje' calculada às 06h (corta ontem 06h) e recalculada às 18h
 *  (corta ontem 18h) cairiam na mesma chave truncada; o refetch em modo delta (`buscarVendas` só
 *  filtra `atualizado_em >= marca`, ADR-0082) não preenche o buraco — uma venda de ontem entre
 *  06h-18h com `atualizado_em` mais velho que a marca já cacheada nunca seria buscada. KPI
 *  financeiro menor que o real, em silêncio.
 *
 *  O `desde` NÃO pode ser truncado, e isso custa caro: um preset resolvido às 15:00 começa às
 *  15:00 de N dias atrás, enquanto um range que escolha aquele mesmo dia começa às 00:00. Pela
 *  data os dois colidiriam, o segundo herdaria o cache do primeiro e o refetch — em modo delta —
 *  nunca traria as vendas da madrugada que faltam: KPI menor que o real, sem aviso. Preferimos
 *  perder o compartilhamento de cache entre presets a arriscar número financeiro errado.
 *  Consequência aceita: telas com período 'preset' ('preset' tem `desde` móvel) continuam
 *  refazendo o fetch completo a cada remontagem; 'hoje', 'mes_atual' e 'range' têm `desde` fixo
 *  e passam a reaproveitar o cache (quando `ate` também cai no dia de hoje). */
export function chaveJanela(janela: Janela): [string, string] {
  const agora = new Date();
  if (diaLocal(janela.ate) !== diaLocal(agora)) return [janela.desde, janela.ate];
  // Próxima meia-noite local − 1 ms, não `23:59:59.999` local: na volta do horário de verão essa hora acontece duas
  // vezes e o `Date` pega a primeira — o limite ficaria antes do corte de uma tela aberta na hora repetida.
  const proximaMeiaNoite = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + 1);
  return [janela.desde, new Date(proximaMeiaNoite.getTime() - 1).toISOString()];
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
  // O cache da chave pode ir além do `ate` desta tela (vai até o fim do dia): o recorte é o que impede KPI,
  // tabela e comparativo de cortes diferentes — e contagem em dobro no anterior de "range só hoje", que
  // termina hoje 00:00 e cai numa chave com o dia inteiro. Estável por limites: delta só com venda fora do
  // corte devolve a MESMA referência (structural sharing), sem recalcular KPIs nem o selo "Novo".
  const { desde, ate } = janela;
  const recortar = useCallback((vs: Venda[]) => recortarVendas(vs, { desde, ate }), [desde, ate]);
  return useQuery<Venda[], Error, Venda[], typeof queryKey>({
    queryKey,
    // Tempo real "leve": re-busca enquanto a aba está aberta e ao voltar o foco, para a venda
    // incorporada pelo webhook (ADR-0037) aparecer sozinha, sem clicar Sincronizar. Só dentro do corte da
    // tela: venda com `date_closed` depois do `ate` congelado entra no cache e aparece ao remontar ou trocar
    // de período (emenda de 2026-12-06 do ADR-0082; corte que avança é decisão pendente).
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
