// Grava `familias.qstash_message_id` depois de enfileirar. Era um UPDATE por vez: 171 famílias com o
// banco carregado passavam dos 150 s da edge (16–17/12/2026), o operador via erro com tudo já na fila.
// O campo é só diagnóstico — a mensagem já foi aceita pela QStash — então falha aqui só vai para o log.
const BLOCO = 10;

export async function gravarMessageIds(
  pares: { id: string; messageId: string }[],
  gravar: (id: string, messageId: string) => Promise<unknown>,
): Promise<void> {
  for (let i = 0; i < pares.length; i += BLOCO) {
    await Promise.all(pares.slice(i, i + BLOCO).map((p) =>
      gravar(p.id, p.messageId).catch((e) =>
        console.error(`qstash_message_id não gravado (${p.id}):`, (e as Error).message))));
  }
}
