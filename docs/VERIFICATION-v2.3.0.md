# Verification Report — Stratum Studio v2.3.0 (Milestone M2)

Data: 2026-12-17  
Branch: `feature/configuration-workbench`  
Baseline precedente: `v2.2.0` (`090575f`)  
Piano di riferimento: `docs/STRATUM-3.0-MILESTONES.md` (Milestone **M2 — Configuration Workbench**, derivata da SPEC §12 e §13).

---

## 1. Funzionalità implementate (Done)

| WP | Titolo | File principali | Evidenza |
|---|---|---|---|
| **WP-2.1** | Anteprima modificabile con Monaco Editor e guardia di validazione | `src/components/ConfigStudio.tsx`, `src/components/CodeEditor.tsx`, `src/components/DiffEditor.tsx`, `src/lib/config.ts`, `src-tauri/src/workbench.rs` | File generati modificabili direttamente prima del salvataggio con tab aperti, indicatore modifiche non salvate (`●`), aggiunta/rinomina/esclusione file e ripristino del generato; `CodeEditor` esteso a Dockerfile, Shell, PowerShell, SQL, XML e INI; validazione eseguita sul contenuto effettivamente modificato con blocco UI (`validationStale`) e verifica crittografica di `validated_hash` in `workbench::write_draft`. |
| **WP-2.2** | Gestione conflitti a tre versioni (BASE / LOCAL / GENERATED) | `src-tauri/src/workbench.rs`, `src-tauri/src/config.rs`, `src/components/DiffEditor.tsx`, `src/components/ConfigStudio.tsx` | Snapshot BASE salvati in `.stratum/generated-base/` (preservando le personalizzazioni manuali esistenti), `workbench::merge3` line-level con separazione dell'intestazione `# stratum-hash:` per evitare conflitti spuri ed evitare di trattare i template Go di Helm non renderizzati come YAML puro; azioni *Accetta locale*, *Accetta generato*, *Applica merge 3-vie* e diff affiancato editabile in Monaco. |
| **WP-2.3** | Validazione multilivello (Livelli 1–5) | `src-tauri/src/workbench.rs`, `src/components/ConfigStudio.tsx` | L1 sintassi (YAML, JSON, bilanciamento template Helm, `FROM` Dockerfile), L2 schema, L3 semantica (`k8s::lint`, `helm::analyze`, `compose::lint`, `service-target-port`, riferimenti ConfigMap/Secret/PVC, `valid_k8s_quantity`), L4 tool ufficiali opt-in in staging temporaneo RAII tramite `exec::run` (`helm lint`, `helm template`, `kubectl --dry-run=client`, `docker compose config` e `kubectl --dry-run=server` solo con contesto esplicito), L5 segreti e policy (`secrets::scan`). Ogni controllo dichiara *Passato / Avviso / Errore / Non eseguito*. |
| **WP-2.4** | Layout di progetto e Layout Designer | `src-tauri/src/workbench.rs`, `src/components/ConfigStudio.tsx`, `src/lib/config.ts` | Profili `legacy` (predefinito per retro-compatibilità), `simple`, `helm`, `kustomize`, `gitops`, `terraform`, `monorepo` e `custom` con variabili `${project}`, `${application}`, `${technology}`, `${environment}`, `${namespace}`, `${architecture}`, `${release}`; salvataggio/eliminazione template in `stratum-layouts.json`; `resolve_output_path` blocca traversal, percorsi assoluti, UNC, prefissi drive, symlink/junction e file sensibili (`.git`, `.stratum`, `.terraform`, `.env`, `*.tfstate`, `*.tfvars`, `*.key`, `kubeconfig`). |
| **WP-2.5** | Source of truth e gestione divergenze | `src-tauri/src/workbench.rs`, `src/components/ConfigStudio.tsx`, `src/components/Architecture.tsx` | Classificazione per file (`in-sync`, `model-ahead`, `local-customized`, `clean-merge`, `conflict`, `not-written`) senza sovrascrivere automaticamente il modello architetturale; azioni *Mantieni architettura*, *Mantieni configurazione*, *Riconcilia* e *Importa modifiche supportate* tramite `modelimport::import` (senza promettere round-trip universale su formati arbitrari). |
| **WP-2.6** | Cartelle di output esterne autorizzate e Git in sola lettura | `src-tauri/src/workbench.rs`, `src/components/ConfigStudio.tsx`, `src/api.ts`, `src-tauri/src/lib.rs` | Export verso cartelle esterne esplicitamente selezionate e validate (`validate_external_dir`, con audit in `audit/config-YYYY-MM.jsonl`); `workbench_git_status` e `workbench_git_diff` in sola lettura via `exec::run` (branch, file modificati, diff per file, ultimi 10 commit, messaggio di commit suggerito copiabile; nessun commit, push o merge automatico). |

---

## 2. Parti rinviate o dipendenti da milestone successive

- **Generatori aggiuntivi (Gateway API, operatori database, Terraform moduli completi)**: legati a **M5** (WP-5.4, WP-5.5) e **M6**.
- **Operazioni Git di scrittura (commit esplicito collegato ad ADR)**: fuori perimetro M2; in M2 l'integrazione Git è strettamente in sola lettura (con suggerimento messaggio copiabile).
- **`infra::resolve` e `config_preview`/`config_write` esistenti**: mantenuti invariati per preservare la compatibilità con tutti i chiamanti esistenti (`infra::resolve` aveva rischio CRITICAL nell'analisi GitNexus).

---

## 3. Test eseguiti ed evidenze reali

Ambiente di esecuzione: Windows 11, Rust/Cargo + Tauri 2 debug binary (`stratum-studio.exe` v2.3.0), WebView2 reale su CDP `127.0.0.1:9228`, Docker Desktop + kind (`stratum-lab`), Git locale reale. Nessun test è stato simulato dove dichiarato reale.

| Controllo | Tipo | Esito | Dettaglio |
|---|---|---|---|
| `npx tsc --noEmit` | Statico TypeScript | **Passato (0)** | Zero errori di tipo |
| `npm test -- --run` | Unit Vitest (`src/`) | **Passato (85/85)** | 16 file di test (`config.test.ts`: 4/4, + 15 esistenti) |
| `cargo clippy --lib --tests -- -D warnings` | Lint Rust | **Passato (0)** | Zero warning con `-D warnings` |
| `cargo test --lib` | Unit / Integrazione Rust | **Passato (139/139)** | 139 passati, 0 falliti, 6 ignorati (incl. 5 nuovi test in `workbench.rs`: merge 3-vie golden con template Helm, validazione contenuto modificato e guardia `validated_hash`, layout/path security, divergenze/external dir, Git read-only su repo reale) |
| `npm run test:desktop` | E2E desktop reale (Playwright + WebView2 + Docker/kind + Git) | **Passato (72/72)** | Tutte le 19 spec verdi in 8.2 min, incluse `m2-workbench.spec.ts` (3/3 — E2E-007, E2E-008, E2E-009, E2E-010 con Monaco reale, merge 3-vie, layout custom, export su repository Git esterno e Git status/diff), `config.spec.ts` (4/4), `infrastructure.spec.ts` (3/3), `m1-canvas-nodes.spec.ts` (3/3), `m1-ux-accessibility.spec.ts` (3/3) |

---

## 4. Limiti noti e rischi residui

- **Build multi-piattaforma**: verificata su Windows 11; macOS e Linux non sono stati eseguiti su macchine reali in questo ciclo (coperti dal workflow GitHub Actions).
- **Tool ufficiali Livello 4**: eseguiti solo quando installati nell'ambiente locale e richiesti esplicitamente dall'utente; in assenza dello strumento il controllo riporta esplicitamente `Non eseguito` (mai `Passato`). `kubectl --dry-run=server` resta bloccato finché l'utente non seleziona un contesto esplicito.
- **Merge 3-vie**: basato su LCS a livello di riga (sicuro per template Go di Helm e preservazione dei commenti YAML); modifiche sovrapposte sulla stessa riga producono marcatori di conflitto che l'utente risolve in `DiffEditor` prima del salvataggio.
- **Compatibilità workspace**: i file `.stratum/generated-base/` e `stratum-layouts.json` sono opzionali e generati su richiesta; tutti i workspace v1.x e v2.x si aprono senza migrazioni distruttive.
- **Sicurezza**: nessun segreto incorporato nei file generati; tutte le verifiche di percorso, hash, validazione e allowlist comandi (`helm`, `kubectl`, `docker`, `git`) sono eseguite nel backend Rust (`src-tauri/src/workbench.rs`, `src-tauri/src/exec.rs`), senza shell injection.
