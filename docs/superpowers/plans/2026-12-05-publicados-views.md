# Plano — Publicados: filtros facetados, exibição de colunas e views salvas (ADR-0218)

Três fatias, merge na `main` ao fim de cada uma (CI verde + validação visual + revisão Codex Sol).

## F1 · Filtros facetados (só frontend, estado na URL)

### Modelo
```ts
// src/lib/publicados.ts
export interface FiltroValores<T extends string = string> { valores: T[]; negar?: boolean }
export interface FiltroPublicados {
  busca?: string;
  fornecedor?: FiltroValores | null;
  status?: FiltroValores<StatusPublicado> | null;   // 'problema' deixa de existir como valor
  tipo?: FiltroValores | null;
  kit?: FiltroValores<FiltroKit> | null;
  atacado?: FiltroValores<FiltroAtacado> | null;
  somenteEncalhados?, somenteIncompletos?, somenteSemCatalogo?  // inalterados
}
```
Regras em `filtrarPublicados` (OU dentro, E entre):
- `valores` vazio = filtro inativo.
- `negar` = item passa se NÃO casa com nenhum valor.
- Status: sem filtro de status ou com `negar`, encerrado continua oculto (salvo busca digitada). Encerrado só aparece
  marcado com "é" ou via busca. Itens sem status: casam só se o filtro estiver inativo (como hoje).
- Kit: cada valor é um predicado (o atual); OU entre predicados; índice ausente = não filtra (como hoje).
  `filtroKitEfetivo` remove `variacao` da lista quando o módulo está desligado (lista vazia → inativo).
- Atacado: `com`/`sem` viram valores; marcar os dois = todos.

### Contagem por opção (faceta)
`contarFaceta(itens, filtro, faceta, kits)` → `Map<valor, n>`: aplica todos os filtros **menos a própria faceta**
e conta cada opção. Status conta com o filtro de status = todos os status (inclui encerrado). Kit conta por predicado
(um item pode somar em várias opções).

### URL (compatível com links antigos)
- Valores repetidos: `fornecedor=A&fornecedor=B`; negação: `nao=fornecedor` (repetível).
- Link antigo `status=problema` (cockpit) → `status=['moderado','inativo']`. `comkit=1` → `['variacao']` (já existia).
- Valor de status/kit/atacado inválido é descartado.

### UI
- Novo `src/components/ui/command.tsx` (shadcn sobre `cmdk`) e `src/components/filtro-facetado.tsx`:
  botão tracejado `⊕ Fornecedor`; selecionado vira `Fornecedor: Hairfly +2` (ou `Fornecedor ≠ Zaven`).
  Popover: busca, caixinhas com contagem à direita, alternador "é / não é", "Limpar filtro".
  Status ganha o atalho "Com problema" no topo (marca moderado + inativo).
- Barra: busca + 5 facetas + botão "Limpar" (só com filtro ativo). Some a linha `FiltrosAtivos` (o próprio botão
  mostra o estado) — o arquivo é apagado.
- Chip "Moderados" do topo: ativo quando status é exatamente `é [moderado]`; alterna isso.

### Testes (vitest, antes da implementação)
- `publicados-filtro-facetado.test.ts`: OU dentro/E entre; negar; encerrado oculto com negar; kit multi; atacado com+sem.
- `publicados-url` ida e volta: multi, negar, link antigo `status=problema`, `fornecedor=X` único.
- `contarFaceta`: ignora a própria faceta; status conta encerrado.
- Atualizar os testes existentes que usam `status: 'problema'`, `kit: 'variacao'` etc. para o formato novo.

### Validação
`pnpm preflight` → `vite preview` + playwright-cli logado (VALIDATION) → prints desktop e 390 px: barra, popover
aberto, multi + não é aplicado, contagens batendo com a tabela. Revisão Codex Sol do diff. CI verde → ff na main.

## F2 · Exibição de colunas (só frontend)
- Registro único de colunas (`id`, rótulo, fixa?, padrão visível?, ordenável?, célula) em `src/lib/publicados-colunas.ts`.
- Novas opcionais (ocultas): Código, Fornecedor, Tipo, Tipo de anúncio, Variações.
- Botão "Exibição" (popover): interruptor por coluna + arrasto `@dnd-kit/sortable` (teclado incluso);
  Seleção/Título/Ações travadas; "Restaurar padrão".
- Estado `{ ordem: string[], ocultas: string[] }` em URL? Não: fica em estado da sessão (sessionStorage) até a F3.
- As 3 variantes de linha (normal, kit virtual, incompleta) renderizam pela mesma ordem de colunas; `colSpan` derivado.

## F3 · Views salvas (CRÍTICA: migration + RLS)
- Tabela `publicados_views (id uuid pk, user_id uuid default auth.uid(), org_id uuid, nome text, config jsonb,
  favorita bool default false, criado_em, atualizado_em)`; índice único parcial `(user_id, org_id) where favorita`;
  único `(user_id, org_id, nome)`. RLS: select/insert/update/delete só `user_id = auth.uid() and org_id = current_org_id()`.
- `config` = `{ v: 1, filtro (sem busca), atalhos, colunas, ord, tamanho }`; leitura tolerante (campo desconhecido
  ignorado, coluna nova entra oculta no fim).
- UI: abas acima da tabela (Padrão + views); "• modificada" com Salvar / Salvar como nova / Descartar; menu ⋯
  renomear, duplicar, apagar, favoritar. Ao entrar sem query na URL abre a favorita.
- Revisão independente obrigatória (Codex Sol high) da migration + hook.

## Revisão Fable (2026-12-05) — APROVADO COM AJUSTES

F1 (aplicados): item sem status passa com "não é"; opções = existentes ∪ marcados (contagem 0); contagem sobre
`doCanal` e Kits sem número quando o índice falta; exportação (`export/adapters.ts`) formata lista e "≠";
botão "Limpar" considera busca e atalhos; faceta de kit segue em `comkit` (o `kit=` é deep link por id).

F2: registro de colunas com predicado "disponível" (coluna Fiscal só com o módulo); `colSpan` derivado.

F3:
- Tabela no padrão de `20261205195635_envios_despacho.sql`: `org_id not null default public.current_org_id()
  references organizations on delete cascade`, `user_id not null default auth.uid() references auth.users on
  delete cascade`; policies `to authenticated` com `(select auth.uid())`/`(select public.current_org_id())`;
  `with check` no update; escrita exige `can_write_current_org()` (sessão de suporte só leitura não grava);
  `grant select, insert, update, delete ... to authenticated`; `check` de tamanho em `nome` e `config`.
- View aberta fica na URL (`view=<id>`); "modificada" compara estado normalizado (conjuntos, kit efetivo, sem busca/página).
- Favorita abre só na montagem e só sem parâmetros de estado (`aba`, `kit` não contam).
- Trocar favorita: desmarcar antes de marcar (índice único parcial). Nome duplicado (23505) → mensagem pt-BR;
  "Duplicar" gera sufixo.
