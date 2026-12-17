# Verifica M5 — Container & Delivery Engineering

Data: 2026-12-17 · Branch: `feature/docker-image-studio` (base `ea05973`, `main` v2.4.0) · Versione: nessun bump proprio (vedi §1.7 del piano: M4 è in parallelo su `2.5.0`, quindi M5 resta in `[Unreleased]` del CHANGELOG e riceverà il bump al merge integrato).

## Funzionalità verificate

| WP | Stato | Note |
|---|---|---|
| WP-5.1 Dockerfile Wizard, template e Stage Designer | Implementata | `docker_studio.rs` + `DockerStudio.tsx` + `src/lib/docker.ts`: 11 template versionati (Node.js Express/TS, Java Spring Maven/Gradle, Python, PHP, Go Distroless con nota trade-off, Rust, Frontend Vite/Nginx non-root, Keycloak ottimizzato build/runtime, Generic), Visual Build Stage Designer, editor Monaco sui soli file selezionati, persistenza in `containers/<id>/` (inclusa nei backup), linter di best practice + blocco segreti anche in `ENV`/`ARG` e Compose |
| WP-5.2 Build locale controllata (Decisione D-04, AD-027) | Implementata | `docker_preflight_build` + `docker_run_build`: verifica Docker/contesto/buildx e file inclusi, consenso esplicito per contesti esterni al workspace, argomenti strutturati (mai shell), log sanitizzati in streaming (`docker-log`), annullamento, timeout, rimozione prefisso verbatim Windows e audit in `audit/docker-YYYY-MM.jsonl` |
| WP-5.3 Analisi immagine e scansioni oneste | Implementata | `docker_inspect_image` (`docker image inspect` + `history`, filtro env sensibili, verifica `runs_as_root`); `docker_scan_image` per `trivy`, `docker scout`, `syft` (CycloneDX/SPDX) e `cosign` — sempre marcati `not-executed` se assenti |
| WP-5.4 Smoke test in sandbox e associazione al workload (§14.8, §14.9, §16.2) | Implementata | `docker_smoke_test` hardened (`--cap-drop=ALL`, `no-new-privileges`, `127.0.0.1`, limiti CPU/RAM, `--read-only --tmpfs /tmp`, verifica non-root, probe HTTP, `SIGTERM`, cleanup garantito); disambiguazione applicazione ≠ workload ≠ Service in `config.rs` (zero Deployment duplicati, propagazione `properties.image`, conflitti in `unknowns`, supporto StatefulSet); `docker_kind_load` confinato al solo cluster `stratum-lab`; `docker push` solo comando generato |
| WP-5.5 Helm Studio (§15) | Implementata | `helm_studio.rs` + `HelmStudio.tsx` + `src/lib/helmStudio.ts`: Release Designer (Chart ≠ Release ≠ App Version ≠ Risorse Kubernetes), persistenza in `helm-releases/<id>.json` e `infrastructure/helm/<chart>/`, generazione selettiva con avvisi CRD, `values.schema.json`, `values-<env>.yaml`, validazione offline (`helm::analyze` + JSON Schema + `secrets::scan`) + CLI reale (`helm lint` / `helm template` in directory isolata, compatibile Helm 3 e Helm 4), ispezione read-only repo/OCI, comandi lifecycle solo generati (Bash/PowerShell) |
| WP-5.6 Troubleshooting Docker (§14.10) | Implementata (contenuti) | 5 runbook universali nel pack `docker` (`UNI-DOCKER-001..005`, 17 scenari di guasto con alberi decisionali validati e fonti `docs.docker.com`) + 4 comandi read-only (`docker-build-check`, `docker-image-inspect`, `docker-image-history`, `docker-port-events`); il motore di troubleshooting dedicato resta in M6 (WP-6.3) |

## Strumenti reali usati durante la verifica

- Sistema operativo: Windows (WebView2 reale, nessun mock IPC).
- Docker Engine: `29.9.3` (build reale `node:24-alpine`, ispezione layer, smoke test hardened).
- Helm CLI: `v4.3.2+g8346aaa` (verifica reale compatibilità Helm 4 su `helm lint` e `helm template`).
- kind CLI: `v0.33.0` (presente; test lab kind eseguiti nella suite desktop).
- `trivy`, `syft`, `cosign`: non installati sulla macchina locale → verificato lo stato onesto `Non eseguito` (`not-executed`) senza falsi positivi.

## Test eseguiti (stesso stato del codice)

| Suite | Risultato |
|---|---|
| `npx tsc --noEmit` | 0 errori |
| Vitest (`npm test -- --run`) | 104/104 passati (21 file; inclusi `docker.test.ts` e `helmStudio.test.ts`) |
| `cargo clippy --lib --tests -- -D warnings` | 0 warning |
| `cargo test --lib` | 161 passati, 0 falliti, 6 ignorati (preesistenti, non toccati) |
| Suite desktop completa (`scripts/test-desktop.ps1 -NoBuild`, app reale, WebView2 reale, Docker e Helm reali) | **81/81 passati** in 9,2 min |

Nuovi test e aggiornamenti:
- Rust: `docker_studio::tests` (5), `helm_studio::tests` (4), `config::tests::app_bound_to_k8s_workload_produces_single_deployment_with_image_and_conflict_warning` (1), estensione `packs::tests::migrated_pack_ids_preserve_pre_migration_baseline`.
- Vitest: `src/lib/docker.test.ts` (3), `src/lib/helmStudio.test.ts` (2).
- Desktop E2E: `tests/desktop/m5-docker-helm-studio.spec.ts` (2 test: E2E-011, E2E-012, E2E-013, WP-5.1..WP-5.6); `tests/desktop/m1-ux-accessibility.spec.ts` esteso a tutte le **21 aree** (WCAG 2.2 AA Light + Dark mode, inclusa correzione di contrasto dark mode su `bg-teal-50` e testi `*-900` emersa durante l'audit); `tests/desktop/library.spec.ts` aggiornato per il nuovo totale di 23 runbook universali attivi (18 + 5 Docker).

## Limiti e rischi dichiarati

- **GitNexus `detect-changes --scope all`**: `20 files, 67 symbols`, `62 affected processes`, `risk: critical` (atteso per le estensioni a `config.rs`, `workspace.rs`, `lib.rs`, `api.ts`, `Sidebar.tsx`, `App.tsx`); tutti i flussi toccati sono coperti dai 161 test Rust, 104 test Vitest e 81 test desktop reali.
- **Scanner opzionali**: `trivy`, `syft` e `cosign` non erano installati sull'host locale, quindi sono stati verificati i percorsi di gestione onesta `not-executed` e non l'esecuzione del binario di scansione.
- **Multipiattaforma**: verifica eseguita su Windows; build/test su macOS e Linux non eseguiti localmente (coperti da CI su push/PR).
- **Merge parallelo con M4 (`../stratum-m4`)**: file potenzialmente in comune al merge finale: `CHANGELOG.md`, `docs/FEATURE_MATRIX.md`, `docs/GUIDE.md`, `docs/STRATUM-3.0-MILESTONES.md`, `docs/ARCHITECTURE_DECISIONS.md`, `src/App.tsx`, `src/components/Sidebar.tsx`, `src/api.ts`, `src-tauri/src/lib.rs`, `tests/desktop/m1-ux-accessibility.spec.ts`. Nessun bump di versione eseguito su questo branch.
