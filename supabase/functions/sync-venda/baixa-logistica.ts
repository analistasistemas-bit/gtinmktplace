// ADR-0223: logística do envio desconhecida = nada baixou e a obrigação durável PRECISA ficar gravada (a
// reconciliação refaz a baixa com o envio relido). Fora do try/catch da baixa: se gravar falhar, lança e o
// handler responde 502 para o QStash repetir.
export async function tratarLogisticaDaBaixa(
  r: { aguardandoLogistica: boolean },
  registrar: () => Promise<void>,
): Promise<void> {
  if (r.aguardandoLogistica) await registrar();
}
