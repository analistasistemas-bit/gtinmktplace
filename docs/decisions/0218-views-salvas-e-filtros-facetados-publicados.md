# ADR-0218 — Publicados: filtros facetados, exibição de colunas e views salvas

**Status:** Aceito (2026-12-05). No ar em 3 fatias no mesmo dia: F1 filtros facetados, F2 exibição de colunas, F3 views salvas (tabela `publicados_views` + RPC `publicados_view_favoritar`). Revisão independente do Codex em cada fatia.

**Emenda (2026-12-06, ADR-0219):** o padrão vale para todas as telas; `publicados_views` foi substituída pela tabela genérica `telas_views` (mesmas regras, coluna `tela`).

**Emenda da implementação (F3):** a URL é a fonte da verdade dos filtros. Um link `view=<id>` marca a aba e traz só as colunas da view (se a sessão ainda não tem as suas); se os filtros da URL diferem da view, a aba mostra "modificada". Abrir uma view troca só os parâmetros de estado: busca, `aba` e deep link `kit=` ficam. A favorita abre só na montagem, com a tela sem estado e sem deep link `kit=`.
**Decisores:** Diego
**Relacionadas:** [ADR-0027](0027-multi-tenancy-organizations.md) (escopo por org), [ADR-0043](0043-fluxo-canonico-de-migrations.md) (migrations só via CLI), [ADR-0077](0077-registry-hibrido-menus-multicanal.md) (UI multicanal).
**Classificação:** F1 e F2 MODERADAS (só frontend); F3 CRÍTICA (migration + RLS) — revisão independente antes do merge.

## Contexto

A tela Publicados tem 5 filtros de escolha única (Fornecedor, Status, Tipo, Kits, Atacado) combinados em E,
4 atalhos liga/desliga (Incompletos, Moderados, Sem catálogo, Encalhados), colunas fixas e nenhuma forma de
guardar uma configuração. O operador refaz os mesmos filtros todo dia e não consegue ver, por exemplo,
"Ativos ou Pausados de dois fornecedores" de uma vez, nem "tudo menos um fornecedor".

## Decisão

1. **Views no banco, pessoais.** Nada em localStorage: a view acompanha o usuário entre navegadores.
2. **Combinação:** OU entre os valores de um mesmo filtro, E entre filtros, com operador **é / não é** por filtro.
   Status vazio continua "todos exceto encerrados". "Com problema" deixa de ser valor fantasma: vira atalho que
   marca os status de `STATUS_PROBLEMA`. Os 4 atalhos ficam como estão.
3. **Colunas:** botão **Exibição** com interruptor e alça de arrasto por coluna (`@dnd-kit`). Seleção, Título e
   Ações travadas. Sem arrasto no cabeçalho (conflita com o clique de ordenar e com a coluna fixa no celular).
4. **Colunas opcionais novas**, ocultas na view padrão: Código, Fornecedor, Tipo, Tipo de anúncio, Variações.
   Só dados que o item já carrega; margem/ROAS ficam fora (custo de backend e cota do ML).
5. **Conteúdo da view:** filtros, atalhos, colunas (ordem + visibilidade), ordenação e itens por página. **Não**
   guarda o texto da busca nem o período do dashboard. Fluxo: abas acima da tabela; mexeu → "• modificada" com
   Salvar / Salvar como nova / Descartar; menu ⋯ renomeia, duplica, apaga, marca como favorita (abre ao entrar).
   **View padrão** é do sistema, imutável, igual à tela de hoje. Valor de filtro que a org não suporta (ex.: kit com
   variação sem o módulo) é ignorado em silêncio, como `filtroKitEfetivo` já faz.
6. **Visual dos filtros:** botões facetados sempre visíveis (`⊕ Fornecedor`), popover com busca, caixinhas,
   contagem de anúncios por opção e interruptor é/não é (`cmdk`). Marcado vira `Fornecedor: Hairfly +2`.
7. **Escopo:** a view pertence a **usuário + org**; RLS por `user_id` e org. Favorita também por org.
8. **Entrega em 3 fatias com merge cada:** F1 filtros facetados (URL), F2 exibição de colunas (sessão),
   F3 views salvas (tabela + RLS + abas).

## Alternativas descartadas

- **localStorage:** perde a view ao trocar de PC; não é "grande sistema".
- **Compartilhar view com a org:** abre a discussão de quem edita/apaga; fica para depois (coluna nova, sem refazer).
- **Construtor livre de E/OU com grupos:** poder demais para o operador.
- **Salvamento automático:** estraga a view sem querer.
- **View só por usuário (sem org):** filtros de fornecedor de uma org não fazem sentido em outra.
- **Colunas globais por usuário + filtros por org:** duas fontes de verdade para uma coisa só.

## Consequências

- Dependências novas: `@dnd-kit` (~12 kB) e `cmdk` (~6 kB).
- O formato de `FiltroPublicados` muda de valor único para lista + operador; a URL precisa continuar lendo o
  formato antigo (links já compartilhados) e convertê-lo.
- A view salva guarda um JSON versionado: coluna nova ou filtro novo no futuro não podem quebrar views antigas
  (campo desconhecido é ignorado; coluna nova entra oculta no fim).
