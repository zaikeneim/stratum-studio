# Verifica M1.1 — Gerarchie, relazioni semantiche, Command Palette

Data: 2026-12-17 · Branch: `feature/architecture-hierarchy` (base `090575f`, v2.2.0) · Versione: nessun bump (vedi §1.7 del piano: M1.1 confluisce nella prossima release, la 2.3.0 è di M2).

## Funzionalità

| WP | Stato | Note |
|---|---|---|
| WP-1.7 Gerarchie e contenitori | Implementata | 10 tipi di gruppo con regole di annidamento, wrap della selezione, drag dentro/fuori, collapse con relazioni riassunte, layout ELK gerarchico, blast radius del gruppo, export SVG/PNG, diff semantico (AD-026) |
| WP-1.8 Relazioni semantiche e legenda | Implementata | 12 nuovi tipi (28 totali) con regole di propagazione, campi ambiente/provenienza/nota, legenda con livelli nascondibili, modello *Workload Kubernetes*, componenti ReplicaSet ed EndpointSlice |
| WP-1.9 Command Palette | Implementata | azioni, recenti, filtri per tipo, fuzzy sulle azioni, acronimi e sinonimi FTS5 |
| Livelli L0–L5 e drill-down | Non implementata | fuori da M1.1 |
| Palette: tecnologie, comandi, sintomi | Rinviata | richiede l'indicizzazione di M3/M4 |

## Test eseguiti (tutti sul worktree, stesso commit)

| Suite | Risultato |
|---|---|
| `npx tsc --noEmit` | 0 errori |
| Vitest (`npm test`) | 94/94 passati (17 file) |
| `cargo clippy --lib --tests -- -D warnings` | 0 warning |
| `cargo test --lib` | 139 passati, 0 falliti, 6 ignorati (preesistenti, non toccati) |
| Suite desktop completa (`npm run test:desktop`, app reale, IPC reale, nessun mock) | 73/73 passati in 8,4 min |

Nuovi spec desktop: `m11-groups.spec.ts` (2), `m11-relations.spec.ts` (1), `m11-palette.spec.ts` (1).

Prima del giro verde due giri della suite completa hanno fallito un test ciascuno; corretti nei test, non nel prodotto:
- `m1-canvas-nodes.spec.ts`: la copia duplicata (selezionata, in primo piano) copre il centro dell'originale con lo zoom della nuova toolbar; il test ora clicca l'angolo scoperto.
- `architecture.spec.ts`: il locator trovava sia la voce della lista sia il link *Recente* della barra laterale (comparso con M1); ora punta alla voce della lista.

## Limiti e rischi

- GitNexus `detect-changes` (indice del worktree): rischio **critical**, 23 file, 32 flussi; i flussi toccati (diff semantico, ricerca, handler da tastiera dell'editor, blast radius) sono coperti dai test sopra.
- Le liste dei tipi di relazione stanno in quattro punti (`RELATION_KINDS`, `RELATION_LABEL`, `NON_PROPAGATING`, `NOT_PROPAGATING`): vanno aggiornate insieme.
- I sinonimi della ricerca sono una tabella fissa (`index.rs`): niente inferenza dai nomi.
- Merge con M2 (Codex, `feature/configuration-workbench`): file in comune `src/components/Architecture.tsx`, `src-tauri/src/config.rs`, `CHANGELOG.md`, `docs/FEATURE_MATRIX.md`, `docs/GUIDE.md`, `docs/ARCHITECTURE_DECISIONS.md`; risoluzione manuale attesa.
