# ADR-0222 — Permissão "Criar kits" para usuário sem ser admin

**Status:** Aceito (no ar em 2026-12-14, main `2aea40819`; aceite real pendente)
**Data:** 2026-12-14
**Decisor:** Diego
**Relacionado:** [ADR-0060](0060-pausar-reativar-anuncio-ml.md) (ações restritas a admin),
[ADR-0090](0090-lockdown-da-escrita-em-profiles.md) (escrita em `profiles` só pela edge `usuarios`),
[ADR-0151](0151-kit-vinculado-a-partir-de-produto-existente.md), [ADR-0200](0200-kit-com-variacao.md).

## Contexto

Criar kit (vinculado, virtual e com variação) era só para admin, tanto na tela quanto nas edges
(ADR-0060). Diego quer dar essa permissão a alguns usuários sem torná-los admin.

## Decisão

1. **Coluna `profiles.permissoes text[]`** (default `{}`, CHECK `<@ {criar_kits}`). É a primeira
   permissão granular por pessoa. Escrita só pela edge `usuarios`, ação `set_permissoes` (gate de
   admin da edge; o grant de escrita em `profiles` continua revogado do cliente, ADR-0090).
2. **`podeCriarKit(ctx)`** em `_shared/auth-org.ts`: em sessão de suporte vale só o escopo `full`
   (as permissões do perfil do super-admin não contam); fora dela, `isAdmin` ou `criar_kits`.
   O espelho no front é `usePodeCriarKit()` (`src/hooks/useOperacoes.ts`).
3. **Escopo: só criar.** O gate passa a `podeCriarKit` nas edges do fluxo de criação:
   `criar-kit-vinculado`, `criar-kit-virtual`, `criar-kit-variacao` (sem `kit_id`),
   `preview-kit-virtual`, `buscar-componentes-kit-virtual`, `subir-foto-kit-virtual`,
   `gerar-capa-kit-virtual`, `gerar-capa-kit-unidades`, `gerar-foto-kit`, `gerar-texto-kit`,
   `fotos-base-kit` e `fotos-pecas-kit`.
4. **Continuam só admin (ADR-0060):** gerenciar kit (`gerenciar-kit-variacao`), encerrar e refazer
   kit virtual (`encerrar-kit-virtual`), "Montar mais" (`criar-kit-variacao` com `kit_id`) e
   "Vender só em kit" (`so_em_kit` na criação). A edge recusa esses casos com 403, mesmo para
   quem tem `criar_kits`.
5. **Tela:** na tela Usuários há uma coluna "Criar kits" com interruptor por membro (admin já
   pode, então o interruptor fica travado ligado). Publicados ("Criar kit", "Criar kit com
   variação", "Criar kit virtual") e a Revisão ("Criar kits") usam `usePodeCriarKit`.

## Consequências

- Quem tem `criar_kits` publica anúncio novo no ML. A criação de kit com variação pausa os
  anúncios individuais durante a montagem (quarentena, ADR-0200); esse risco foi aceito pelo Diego.
- **Ordem de deploy:** a migration vai **antes** das edges e do front (o `select` de `profiles`
  passa a ler `permissoes`; sem a coluna, o perfil não carrega e as edges devolvem 403).
- Uma permissão nova entra no CHECK da coluna, em `PERMISSOES` (`auth-org.ts`) e na tela Usuários.
