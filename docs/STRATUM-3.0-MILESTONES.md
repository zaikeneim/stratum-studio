# Stratum Studio 3.0 — Piano di milestone eseguibile

Documento di progetto derivato dalla *Master Development Specification* «Stratum Studio 3.0 — Production Engineering Workbench» (di seguito **SPEC**, i riferimenti `§n` rimandano alle sue sezioni). Serve a qualunque agente o persona per riprendere il lavoro: dice cosa fare, in che ordine, con quali file, come verificarlo e quando una cosa si può dire finita.

- Stato del piano: **attivo**. Ultimo aggiornamento: 2026-12-17.
- Branch di lavoro corrente: `feature/configuration-workbench` (M2 → 2.3.0).
- Versione pubblicata: **2.1.0** (`main`, commit `7a8bd39`).

Regola d'oro: la SPEC è il requisito, questo documento è il piano. Se cambia la SPEC si aggiorna il piano; se il codice diverge dal piano si aggiorna lo stato qui, non si riscrive la storia.

---

## 1. Protocollo per l'agente esecutore

Da seguire per **ogni** work package (WP). Le regole del repository (`CLAUDE.md`, `AGENTS.md`) prevalgono su questo documento.

### 1.1 Prima di iniziare

1. `git status`, `git branch`, `git log --oneline -5`, `git remote -v`. Non perdere modifiche locali: se il working tree è sporco e non sono modifiche tue, fermati e chiedi.
2. Leggi in questo documento il WP, le sue dipendenze e la sezione *Decisioni aperte* (§6): se il WP dipende da una decisione aperta, non procedere su quella parte.
3. Crea o riusa il branch della milestone (`feature/<nome>`, §37.1 SPEC). Non lavorare su `main`.
4. **Analisi d'impatto obbligatoria** prima di modificare una funzione o un componente:
   `node .gitnexus/run.cjs impact "<Simbolo>" --direction upstream --repo .`
   Riporta i chiamanti e il rischio. Con rischio HIGH o CRITICAL avvisa prima di modificare. Con `UNKNOWN` conferma con una ricerca testuale. Indice obsoleto: `node .gitnexus/run.cjs analyze --index-only`.

### 1.2 Durante

- Estendi i moduli esistenti (tabella §3.3) invece di crearne di paralleli. Niente moduli vuoti, interfacce a implementazione singola o configurazione per valori fissi.
- Sicurezza e validazione vivono nel backend Rust, non solo nella UI (§30.2).
- Nessun contenuto inventato: versioni, prezzi, flag, URL vanno verificati sulle fonti ufficiali e marcati con data di verifica. Cosa non verificato → `Unverified` / `Review required`.
- Nessuna esecuzione automatica di operazioni che modificano sistemi reali (§29.5). Il default è generare i comandi, non eseguirli.

### 1.3 Verifica (dal più rapido al più costoso)

PowerShell o Git Bash su Windows. In Git Bash premettere `export PATH="$HOME/.cargo/bin:$PATH"`.

| Controllo | Comando | Quando |
|---|---|---|
| Tipi TS | `npx tsc --noEmit` | ogni modifica TS |
| Unit frontend | `npm test` (Vitest su `src/`) | ogni modifica a `src/lib` |
| Unit Rust | `cd src-tauri && cargo test --lib` | ogni modifica Rust o a `content/` |
| Lint Rust | `cd src-tauri && cargo clippy --lib --tests -- -D warnings` | prima del commit |
| Uno spec desktop | `npm run test:desktop -- -Spec tests/desktop/<file>.spec.ts` (aggiungi `-NoBuild` se il binario è aggiornato) | ogni modifica UI |
| Suite desktop completa | `npm run test:desktop` (~9 min, WebView2 reale, Docker/kind per i laboratori) | prima del commit di fine WP |
| Grafo modifiche | `node .gitnexus/run.cjs detect-changes --scope all --repo .` | prima di ogni commit (obbligatorio) |

Gli spec desktop girano in serie sulla **stessa** istanza dell'app: ogni spec deve crearsi il proprio workspace via IPC (`invoke("workspace_create", …)` + `page.reload()`), mai dipendere dalla schermata iniziale o dall'ordine di esecuzione. Modello: `tests/desktop/m1-canvas-nodes.spec.ts`.

### 1.4 Chiusura di un WP

1. Test pertinenti verdi; nessun test segnato come passato se non eseguito (§32.7). Test simulati o con mock vanno dichiarati come tali.
2. Documentazione aggiornata insieme al codice: `CHANGELOG.md` (sezione *Unreleased*), `docs/FEATURE_MATRIX.md`, `docs/GUIDE.md` se cambia l'uso, ADR in `docs/ARCHITECTURE_DECISIONS.md` per scelte architetturali.
3. Aggiorna lo **stato del WP** in questo documento (§5) con evidenza (test, commit).
4. Commit atomico Conventional Commits (`feat:`, `fix:`, `test:`, `docs:`, `refactor:`, `security:`, `chore:`), **senza** trailer `Co-Authored-By`.
   Autorizzazione permanente della persona (2026-12-17): le milestone si eseguono in sequenza senza chiedere conferma; si fa commit quando la suite desktop completa passa e si fa push del branch della milestone su `origin`. **Mai merge o push su `main`, tag o release senza richiesta esplicita.** Le decisioni aperte (§6) restano da chiedere.
5. Non aumentare la versione per una milestone incompleta (§40 SPEC). La versione sale solo alla chiusura della milestone (§4).

### 1.5 Stati ammessi

`Not started` · `In progress` · `Partial` (alcune parti fatte, il resto elencato) · `Done` (Definition of Done §1.6 soddisfatta) · `Blocked` (indicare da cosa) · `Deferred` (rinviato con motivo).

### 1.6 Definition of Done (sintesi §39 SPEC)

Requisito implementato, modello dati definito, persistenza funzionante, UI utilizzabile, errori gestiti, sicurezza verificata, unit/integrazione/E2E pertinenti verdi, documentazione e Feature Matrix aggiornate, migrazioni verificate, nessuna regressione bloccante, limiti dichiarati, evidenze registrate. **Non è Done** se contiene solo mock, placeholder operativi, pulsanti che non eseguono l'azione o test che verificano solo l'esistenza di una schermata.

---

## 1.7 Coordinamento tra agenti

Più agenti possono lavorare in parallelo. Regole:

- **Una milestone, un agente, un branch, una cartella.** Ogni agente lavora in un proprio `git worktree` (es. `../stratum-m11`), mai nello stesso checkout di un altro agente: cambiare branch o modificare file condivisi in un checkout comune corrompe il lavoro altrui.
- **Assegnazioni correnti** (aggiornare qui quando cambiano):

| Milestone | Agente | Branch | Cartella | Base |
|---|---|---|---|---|
| M1.1 (WP-1.7–1.9) | Claude Code | `feature/architecture-hierarchy` | `../stratum-m11` | `feature/architecture-canvas-ux` (`090575f`) — chiusa, su `main` (v2.4.0) |
| M2 | Codex | `feature/configuration-workbench` | `stratum/` | `feature/architecture-canvas-ux` (`090575f`) — chiusa, su `main` (`6ea18e5`, v2.3.0) |
| M3 | Codex | `feature/technology-packs` (+ `feature/technology-packs-hardening`) | `stratum/` | `main` (`6ea18e5`) — chiusa, su `main` (v2.4.0) |
| M4 | Claude Code | `feature/knowledge-center` (WP-4.1 avanzamento, su `main` in v2.4.0); WP successive su nuovi rami da `main` v2.4.0 | `../stratum-m4` | `main` (`v2.4.0`) |

- **M4 diviso per dipendenza:** M3 sposta `content/` in `content/packs/` e modifica `knowledge.rs`, `palette.rs`, `commands.rs`. Finché M3 non è su `main`, M4 non tocca né `content/` né quei moduli: WP-4.1 lavora sullo stato di avanzamento salvato nel workspace (modulo e componenti nuovi), WP-4.7 sopra di esso. WP-4.2–4.6 (contenuti, glossario contestuale, Quick Reference, Documentation Hub, validation pipeline) partono dopo il merge di M3, sulla nuova struttura dei pack.
- **M1.1 allineata a `main`:** `feature/architecture-hierarchy` contiene il merge di `main` (v2.3.0) con i conflitti risolti; l'ADR dei gruppi è **AD-026** (AD-024 è di M2, AD-025 di M3).

- **Suite desktop condivisa:** usa la porta CDP 9228; lo script si rifiuta di partire se è occupata. Se è occupata, aspettare che l'altra esecuzione finisca, non terminarla.
- **File ad alto rischio di conflitto** (toccati da quasi ogni milestone): `CHANGELOG.md`, `docs/FEATURE_MATRIX.md`, questo piano, `src/App.tsx`, `src/components/Sidebar.tsx`, `src/index.css`, file di versione. Modifiche piccole e localizzate; al merge si risolvono a mano.
- **Versione:** solo l'agente che chiude una milestone aggiorna la versione, e solo dopo aver integrato le milestone chiuse prima di lui.
- **M1.1 senza bump:** M1.1 completa M1 in parallelo a M2, che ha già la 2.3.0. Per non far collidere i numeri, M1.1 resta in `[Unreleased]` del CHANGELOG e il report è `docs/VERIFICATION-M1.1.md`; la versione la assegna la prima milestone che si chiude dopo il merge di M1.1 su `main` (presumibilmente M3, 2.4.0). **Esito:** M1.1 è uscita in v2.4.0 insieme a M3.

## 2. Vincoli non negoziabili (estratti dalla SPEC e dalla storia del progetto)

- Local-first, offline per le funzioni principali, nessuna dipendenza da servizi AI o cloud proprietari (§1.3).
- Stack preservato: Tauri 2, Rust, React 19 + TypeScript, Vite, Tailwind, XYFlow, ELK, Monaco, Markdown + YAML frontmatter, SQLite FTS5 ricostruibile, Vitest, Playwright. Cambi di stack solo con ADR.
- Nessuna funzionalità esistente rimossa; le sezioni si possono ricollocare.
- Nessun segreto in YAML generato, Dockerfile, Git, contenuti, log, report o export (§29.3).
- Connettori in sola lettura per default; nessun collegamento automatico a cluster o account reali.
- Nessuna modifica automatica alla produzione: `kubectl apply/delete`, `helm install/upgrade/uninstall`, `terraform apply/destroy`, restore, failover, rotazioni, chaos, push di registry restano comandi generati salvo capability esplicitamente autorizzata e documentata da ADR (§29.5).
- Processi esterni solo tramite allowlist, argomenti strutturati, timeout, audit (`src-tauri/src/exec.rs`), mai shell arbitraria (§29.4).
- Non modificare licenza (`LICENSE`, proprietaria) o identità dell'autore senza autorizzazione.
- Nessuna falsa evidenza: stime distinte da misure, simulazioni distinte da test reali, letture distinte da competenze validate.

---

## 3. Baseline verificata (2026-12-17, v2.1.0 + branch M1)

### 3.1 Cosa esiste (verificato sul repository, non sulla SPEC)

| Area | Stato reale |
|---|---|
| Architecture Studio | C4 a 3 livelli, palette dichiarativa (`content/components/`, 99 componenti in 6 categorie), 16 tipi di relazione, review contestuale, blast radius, AS-IS/TO-BE con snapshot e confronto, ELK, export SVG; Validation Lab Docker Compose (v1.6) |
| Editing relazioni sul canvas | **v2.1**: selezione, evidenziazione, doppio clic, menu contestuale, inverti, cambia tipo/origine/destinazione, Canc, riconnessione per trascinamento, undo/redo |
| Editing nodi sul canvas | **M1 (branch)**: nodo custom con nome dominante, rinomina inline (doppio clic sul nome, F2, menu), Canc, Ctrl+C/V/D, menu contestuale, densità compatta/standard/dettagliata, token di colore leggibili in chiaro e scuro |
| Navigazione | **M1 (branch)**: sidebar a 6 gruppi comprimibili (stato persistito), gruppo attivo sempre aperto |
| Configuration Studio | generazione Kubernetes, Helm, Compose deterministica; anteprima **non modificabile**; conflitti via hash (nessun three-way merge) |
| Infrastructure Studio | Monaco, lint K8s, render Helm, grafo Terraform, blocco segreti |
| Knowledge | Academy integrata nel binario (`content/knowledge/`, 13 percorsi, 33 lezioni di cui 20 del percorso *Production Engineer*), glossario integrato 31 termini, override da workspace (AD-020) |
| Runbook / Command Studio | 18 runbook universali (`content/library/`, 8 domini), 9 cataloghi comandi (`content/commands/`), alberi decisionali |
| Engineering Lab | laboratori kind `http-503`, `oom-killed` (`content/labs/`) |
| Backup & DR | strategie, Backup Validation Lab PostgreSQL/MongoDB con report (`backup.rs`, `dr.rs`, `drlab.rs`) |
| Observability / Migration / Readiness / Export | Observability Studio con SLO e regole Prometheus, Migration Studio, PRR, Export Builder (PDF A4/A5/booklet, DOCX, HTML, MD, ZIP sanitizzato) |
| Discovery | connettori read-only Kubernetes, AWS, Prometheus, Grafana; Environment Doctor |
| Test | cargo 133, Vitest 78, Playwright desktop (v2.1: 63; M1 aggiunge 3) |

### 3.2 Cosa manca rispetto alla SPEC (sintesi)

Technology Pack (§6) assente; Docker Image Studio (§14) assente; Helm Studio dedicato (§15) assente (solo generazione chart); Configuration Workbench editabile con three-way merge e layout personalizzati (§12–13) assente; Incident Studio e Troubleshooting Studio completi (§20–21) assenti; Quick Reference, Documentation Hub, Knowledge Map, Skills Assessment, progresso Academy (§7–10) assenti; gerarchie/contenitori nel canvas (§11.6) e livelli L0–L5 (§11.7) assenti; Dashboard principale (§28) assente; LAB-001 (§24.3) assente; contenuti molto sotto gli obiettivi di §31.2.

### 3.3 Dove vive cosa (punti di estensione, non duplicare)

| Responsabilità | Backend (`src-tauri/src/`) | Frontend (`src/`) |
|---|---|---|
| Workspace, indice, validazione, salvataggio atomico | `workspace.rs`, `index.rs`, `doc.rs`, `edit.rs` | `api.ts`, `components/DocEditor.tsx` |
| Contenuti integrati | `knowledge.rs`, `runbook.rs`, `palette.rs`, `commands.rs` | `components/Areas.tsx`, `CommandStudio.tsx` |
| Architettura | `architecture.rs`, `diagram.rs`, `modelimport.rs`, `vlab.rs` | `lib/architecture.ts`, `components/Architecture*.tsx`, `ValidationLab.tsx` |
| Configurazioni | `config.rs`, `k8s.rs`, `helm.rs`, `compose.rs`, `terraform.rs`, `infra.rs` | `lib/config.ts`, `components/ConfigStudio.tsx`, `Infrastructure.tsx`, `CodeEditor.tsx` |
| Esecuzione controllata e laboratori | `exec.rs`, `lab.rs`, `doctor.rs` | `Lab.tsx`, `EnvironmentDoctor.tsx` |
| Backup/DR | `backup.rs`, `dr.rs`, `drlab.rs` | `BackupStudio.tsx` |
| Discovery | `discovery.rs`, `connectors.rs` | `Discovery.tsx` |
| Export e sanitizzazione | `export.rs`, `bundle.rs`, `secrets.rs` | `ExportBuilder.tsx`, `ExportDialog.tsx` |
| Osservabilità, migrazione, readiness | `observability.rs`, `migration.rs`, `readiness.rs` | `ObservabilityStudio.tsx`, `MigrationStudio.tsx`, `ReadinessPanel.tsx` |
| Navigazione, tema, ricerca | — | `Sidebar.tsx`, `lib/theme.ts`, `SearchPalette.tsx`, `index.css` (design token) |

---

## 4. Milestone

Le release della SPEC (§35) sono rinumerate di una minor perché la 2.1.0 è già stata pubblicata con parte dei contenuti di «Release 2.1» e «2.4».

| Milestone | Release SPEC | Versione alla chiusura | Branch | Dipende da | Stato |
|---|---|---|---|---|---|
| **M1** UX & Architecture Foundation | 2.1 | 2.2.0 | `feature/architecture-canvas-ux` | — | Done (WP-1.1–1.6; WP-1.7–1.9 in M1.1) |
| **M1.1** Gerarchie, relazioni, Command Palette | 2.1 | nessun bump proprio: uscita in 2.4.0 (vedi §1.7) | `feature/architecture-hierarchy` | M1 | Done (WP-1.7–1.9) |
| **M2** Configuration Workbench | 2.2 | 2.3.0 | `feature/configuration-workbench` | M1 (WP-1.1) | Done |
| **M3** Technology Pack Foundation | 2.3 | 2.4.0 | `feature/technology-packs` | — | Done |
| **M4** Operational Knowledge | 2.4 | 2.5.0 | `feature/knowledge-center` | M3 | Partial (WP-4.1: avanzamento Academy uscito in 2.4.0) |
| **M5** Container & Delivery Engineering | 2.5 | 2.6.0 | `feature/docker-image-studio` | M2, M3 | Not started |
| **M6** Observability & Incident Engineering | 2.6 | 2.7.0 | `feature/incident-studio` | M3, M4 | Not started |
| **M7** Recovery & Reliability Engineering | 2.7 | 2.8.0 | `feature/disaster-recovery` | M3 | Not started |
| **M8** Integrated Workbench (LAB-001, Handbook) | 3.0 | 3.0.0 | `feature/integrated-workbench` | M1–M7 | Not started |

M2 e M3 sono indipendenti tra loro e possono procedere in parallelo, purché su branch e file distinti. M7 può partire dopo M3 in parallelo con M4–M6.

Ogni milestone si chiude con: suite completa verde, `VERIFICATION-v<versione>.md` in `docs/` (§40 SPEC: feature implementate/parziali/rinviate, test eseguiti/passati/falliti/non eseguiti, limiti, rischi), bump di versione in `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `Cargo.lock`, e voce in `CHANGELOG.md`.

---

## 5. Work package

Formato: **ID · titolo** — priorità SPEC (§36) — riferimenti SPEC — stato.
Ogni WP elenca *Scopo*, *File*, *Accettazione* (verificabile), *Test*.

### M1 — UX & Architecture Foundation

Criterio di milestone (§35): l'utente modifica agevolmente l'architettura del laboratorio Observability (Service → Deployment → Pod, Prometheus, Collector, Grafana).

**WP-1.1 · Nomi dei nodi visibili e contrasto** — P0 — §11.1, §5.3 — **Done**
- Causa radice: in dark mode `body` ha testo chiaro, i nodi avevano sfondo chiaro inline; il nome ereditava il colore chiaro.
- Fatto: token semantici in `src/index.css` (`--st-*`, `:root` e `html.dark`, variabili XYFlow agganciate); nodo e frecce usano solo token.
- Accettazione: contrasto nome/sfondo ≥ 4,5:1 in chiaro e scuro; nome persistito e presente nell'export SVG (`diagram.rs` usa già `name`).
- Test: `tests/desktop/m1-canvas-nodes.spec.ts`, `tests/desktop/m1-ux-accessibility.spec.ts` (contrasto misurato in entrambi i temi).

**WP-1.2 · Nodo custom** — P0 — §11.2 — **Done**
- Fatto: `C4NodeView` in `ArchitectureCanvas.tsx` (tipo, icona `lucide-react` generica per tipo operativo/C4 senza loghi di vendor, nome dominante, tecnologia + versione, fino a 3 proprietà, badge di stato diff/blast-radius e badge reali di review/monitoraggio/rischi/SLO da `computeNodeSignals`), densità *Compatta/Standard/Dettagliata*, `NodeResizer` con `width`/`height` validati in `architecture.rs` ed esclusi da `architecture::diff` (AD-023).
- Correzione collaterale: le dimensioni misurate da XYFlow vengono conservate (`measured`), altrimenti a ogni render i nodi venivano nascosti per un frame e i clic finivano sul pane (doppi clic persi).
- Test: Rust `optional_node_dimensions_are_validated_and_ignored_by_semantic_diff`; Vitest `architecture.test.ts`; desktop `m1-canvas-nodes.spec.ts`, `m1-ux-accessibility.spec.ts`.

**WP-1.3 · Editing diretto dei nodi** — P0 — §11.3, §11.5 — **Done (voci Knowledge/Docker rinviate a M4/M5)**
- Fatto: rinomina inline (doppio clic sul nome, F2, menu), doppio clic fuori dal nome → proprietà, Canc su singolo o selezione multipla, Ctrl+C/Ctrl+V/Ctrl+D con copie a cascata, selezione multipla (Ctrl/Shift+clic, Shift+trascina) con barra allineamento (6 direzioni) e distribuzione (H/V), drag-and-drop dalla palette, ridimensionamento persistito, snap alla griglia 20 px, ricerca nel diagramma (`Invio` seleziona e centra), *Centra* e *Adatta vista*, menu contestuale (Rinomina, Modifica proprietà, Duplica, Copia, Centra nel diagramma, Mostra blast radius, Collega componente, Elimina), tutto in undo/redo; gli input testuali non sono intercettati.
- Note di dipendenza: le voci di menu verso Knowledge (Documentazione, Quick Reference, Academy, Runbook, Troubleshooting) e Docker/Config restano legate a M2/M4/M5.
- File: `ArchitectureCanvas.tsx`, `ArchitectureEditor.tsx`, `Architecture.tsx`, `lib/architecture.ts`, `src-tauri/src/architecture.rs`.
- Test: Vitest `architecture.test.ts`; desktop `m1-canvas-nodes.spec.ts`, `m1-ux-accessibility.spec.ts`.

**WP-1.4 · Editing relazioni completo** — P0 — §11.4, §11.5 — **Done**
- Fatto: selezione, evidenziazione, doppio clic, riconnessione per trascinamento, Canc, undo/redo, read-only per snapshot; menu contestuale completo con *Modifica relazione*, *Modifica protocollo*, *Modifica porta*, *Inverti direzione ⇄*, *Mostra dipendenza*, *Analizza blast radius*, *Cambia tipo/origine/destinazione*, *Elimina relazione*.
- Test: `v21-relations-knowledge.spec.ts`, `m1-ux-accessibility.spec.ts`.

**WP-1.5 · Navigazione raggruppata e personalizzazione** — P0/P1 — §5.1, §5.4 — **Done (Overview rinviato a WP-8.3)**
- Fatto: icona per ogni sezione e chevron dei gruppi (`lucide-react`, decorativi); 6 gruppi comprimibili (`localStorage: stratum-nav-collapsed`), `aria-expanded`, `aria-current`; personalizzazione (`src/lib/preferences.ts`, pannello *Personalizza* nella barra laterale): preferiti fissabili, nascondi/mostra sezioni, elementi recenti, dimensione testo (*Piccolo/Normale/Grande*), modalità compatta, pannelli laterali ridimensionabili da mouse e tastiera (`ResizeHandle`).
- Note: il gruppo *Overview* nasce con la Dashboard principale (WP-8.3).
- File: `Sidebar.tsx`, `App.tsx`, `lib/preferences.ts`, `components/Ui.tsx`.
- Test: Vitest `preferences.test.ts`; desktop `m1-canvas-nodes.spec.ts`, `m1-ux-accessibility.spec.ts`.

**WP-1.6 · Design system e accessibilità** — P0 — §5.2, §5.3 — **Done**
- Fatto: token semantici `--st-*` estesi a tutta l'UI e al canvas (`src/index.css`, `:root` e `html.dark`), libreria icone `lucide-react` (D-03, AD-023), focus visibile globale (`:focus-visible`), `prefers-reduced-motion` globale, menu WAI-ARIA con navigazione a frecce, primitivi comuni (`src/components/Ui.tsx`: `Breadcrumb`, `EmptyState`, `LoadingState`, `ErrorState`, `ResizeHandle`).
- Test: `tests/desktop/m1-ux-accessibility.spec.ts` (audit automatico del contrasto WCAG 2.2 AA su tutte le 18 aree in tema chiaro e scuro + verifica zoom 125%/150%).

**WP-1.7 · Gerarchie e contenitori** — P1 — §11.6, §11.10 — **Done (M1.1)**
- Fatto: `groups` nel frontmatter (AD-026), 10 tipi con regole di annidamento, wrap della selezione, drag dentro/fuori, collapse con relazioni riassunte, ELK `INCLUDE_CHILDREN`, blast radius del gruppo, export SVG, diff semantico, pannelli editor e vista. Test: `architecture.rs` (2), `diagram.rs` (1), Vitest «groups and containers» (6), `tests/desktop/m11-groups.spec.ts` (2).
- Differenza dal disegno iniziale: l'appartenenza è `group` sul nodo e `parent` sul gruppo (non `parent` sul nodo); il contenimento Kubernetes usa gruppi `namespace`, il controllo e lo scheduling usano le relazioni di WP-1.8.
- Scopo: gruppi annidati (Cloud, Region, AZ, VPC, Subnet, Cluster, Namespace, Node group, Worker node, Security boundary), collapse/expand, drag tra gruppi, layout gerarchico ELK.
- Modello: `parent` sul nodo per il contenimento **logico** (namespace); relazioni distinte per *controlled by*, *scheduled on* (fisico), così da non confondere i tre legami del Pod (§11.6).
- File: `architecture.rs` (validazione: parent esistente, nessun ciclo, compatibilità tipo/contenitore), `lib/architecture.ts`, `ArchitectureCanvas.tsx` (sub-flow XYFlow `parentId`), `diagram.rs` (export).
- Accettazione: i gruppi persistono, si comprimono, ELK li dispone; il blast radius segue il contenimento; workspace v2.x si aprono senza migrazione distruttiva.

**WP-1.8 · Relazioni semantiche estese e legenda** — P1 — §11.8, §11.9, §11.10 — **Done (M1.1)**
- Chiusura M1.1: 12 tipi nuovi (28 in totale), campi `environment`/`evidence`/`note` validati in Rust, legenda con livelli nascondibili, modello *Workload Kubernetes*, componenti `k8s-replicaset` e `k8s-endpointslice`. Test: `architecture.rs`, `config.rs` (`links_that_are_not_calls_create_no_connection_settings`), Vitest «extended relationship semantics» (2), `tests/desktop/m11-relations.spec.ts` (1).
- Fatto: 16 tipi incluso contenimento e gestione (AD-021).
- Manca: *controls*, *schedules*, *reads/writes*, *publishes/consumes*, *authorizes*, *pushes telemetry*, *sends logs*, *restores from*, *fails over to*, *trusts*; campi *environment*, *source evidence*, *note*; legenda configurabile con livelli nascondibili; template Kubernetes corretti (Deployment → ReplicaSet → Pod; Service → EndpointSlice → Pod).
- Vincolo: nuovi tipi retro-compatibili; aggiornare `RELATION_KINDS` (Rust), `RELATION_LABEL`, `NON_PROPAGATING` (TS) e `NOT_PROPAGATING` (`config.rs`) insieme, con test sul blast radius.

**WP-1.9 · Command Palette** — P1 — §5.5 — **Done (M1.1)**
- Fatto: `SearchPalette.tsx` con azioni (sezioni, crea, importa, backup, tema), recenti, filtri per tipo, fuzzy sulle azioni (`src/lib/palette.ts`), acronimi e sinonimi nella query FTS5 (`index.rs`, `SYNONYMS`). Test: `index.rs` (1), Vitest `palette.test.ts` (2), `tests/desktop/m11-palette.spec.ts` (1).
- Rinviato a M3/M4: indicizzazione di tecnologie, comandi e sintomi nella palette.
- Scopo: evolvere `SearchPalette.tsx` (Ctrl+K) in palette con azioni (apri sezione, crea elemento, recenti), ricerca fuzzy, sinonimi e acronimi, filtri per tipo.
- Dipende in parte da M3/M4 (indicizzazione di tecnologie, comandi, sintomi).

Chiusura M1 (v2.2.0): WP-1.1–1.6 **Done** e WP-1.4 completo; WP-1.7–1.9 dichiaratamente spostati in M1.1.

### M2 — Configuration Workbench

**WP-2.1 · Anteprima modificabile con Monaco** — P0 — §12.3, §12.4 — **Done**
- Fatto: `CodeEditor.tsx` (esteso a Dockerfile/Shell/PowerShell/SQL/XML/INI) e `DiffEditor.tsx` integrati in `ConfigStudio.tsx`: file list, tab aperti con indicatore modifiche non salvate (`●`), ripristino generato, diff affiancato Monaco, aggiunta/rinomina/esclusione file, validazione sul contenuto **modificato** con blocco di scrittura in attesa di validazione fresca (`validationStale`) e verifica crittografica di `validated_hash` in `workbench::write_draft`.
- Test: Rust `draft_validation_checks_edited_content_and_hash_guards_write`; Vitest `config.test.ts`; desktop `m2-workbench.spec.ts` (E2E-007).

**WP-2.2 · Conflitti a tre versioni** — P0 — §12.5 — **Done**
- Fatto: snapshot BASE salvati in `.stratum/generated-base/` (preservando le personalizzazioni locali), `workbench::merge3` line-level con separazione dell'intestazione `# stratum-hash:` (sicuro per YAML, Compose, Markdown e template Go di Helm non renderizzati), azioni UI *Accetta locale*, *Accetta generato*, *Applica merge 3-vie* e diff affiancato editabile in `DiffEditor.tsx`.
- Test: golden test Rust `three_way_merge_golden_cases_including_helm_templates` (tutti i 5 casi + header hash); desktop `m2-workbench.spec.ts` (E2E-009) e `config.spec.ts`.

**WP-2.3 · Validazione multilivello** — P0/P1 — §12.7 — **Done**
- Fatto: Livelli 1–3 in Rust (`workbench::validate_draft`: sintassi YAML/JSON/Helm/Dockerfile, schema, semantica con `service-target-port`, riferimenti ConfigMap/Secret/PVC, `valid_k8s_quantity`); Livello 4 opt-in in directory temporanea isolata tramite `exec::run` (`helm lint`, `helm template`, `kubectl --dry-run=client`, `docker compose config`, più `--dry-run=server` solo con contesto scelto esplicitamente); Livello 5 policy/segreti (`secrets::scan`). Ogni controllo dichiara *Passato / Avviso / Errore / Non eseguito*.
- Test: Rust `draft_validation_checks_edited_content_and_hash_guards_write`; desktop `m2-workbench.spec.ts` (E2E-008).

**WP-2.4 · Layout di progetto e Layout Designer** — P1 — §13.1–13.3 — **Done**
- Fatto: profili `legacy` (predefinito per retro-compatibilità), `simple`, `helm`, `kustomize`, `gitops`, `terraform`, `monorepo` e `custom` con variabili `${project}`..`${release}`, template personalizzati salvabili in `stratum-layouts.json`, validazione rigorosa in `workbench::resolve_output_path` (traversal, UNC, drive, symlink, `.git`/`.stratum`/`.env`/`*.tfstate`).
- Test: Rust `layout_expansion_and_path_validation_block_unsafe_targets`, `custom_layouts_and_workbench_preview_work_with_external_dir_and_divergences`; desktop `m2-workbench.spec.ts` (E2E-010).

**WP-2.5 · Source of truth e divergenze** — P1 — §12.6 — **Done**
- Fatto: `workbench::divergences` e tab *Divergenze & Git* in `ConfigStudio.tsx`: classificazione provenienza/stato per file, azioni *Mantieni architettura*, *Mantieni configurazione*, *Riconcilia* e *Importa modifiche supportate* tramite `modelimport::import` (senza promettere round-trip universale).
- Test: Rust `custom_layouts_and_workbench_preview_work_with_external_dir_and_divergences`; desktop `m2-workbench.spec.ts` (E2E-010).

**WP-2.6 · Repository esterni e Git (lettura)** — P2 — §13.4, §13.5 — **Done**
- Fatto: cartelle di output esterne validate esplicitamente (`validate_external_dir`, audit in `audit/config-YYYY-MM.jsonl`); `workbench_git_status` e `workbench_git_diff` in sola lettura via `exec::run` (branch, file modificati, diff per file, ultimi 10 commit, messaggio di commit suggerito copiabile; nessun commit/push automatico).
- Test: Rust `git_status_reads_real_repo_without_mutating`; desktop `m2-workbench.spec.ts` (E2E-010).

Test di milestone: E2E-007, E2E-008, E2E-009, E2E-010 (`tests/desktop/m2-workbench.spec.ts`, 3/3) + `config.spec.ts` (4/4).

### M3 — Technology Pack Foundation

**WP-3.1 · Schema e loader dei pack** — P1 — §6.2, §6.3, §6.8 — **Done**
- Fatto: AD-025 + `src-tauri/src/packs.rs` con schema `apiVersion: stratum.io/v1`, `kind: TechnologyPack`, distinzione esplicita tra `packVersion`, `schemaVersion`, `minStratumVersion`, `contentVersion`, `validationStatus` e `supportedVersions` (mai inventate); estende AD-020 con un solo `include_dir!("../content/packs")` e override da `<workspace>/packs/<id>/`; validazione puramente dichiarativa anti path-traversal, symlink/junction, zip-bomb, eseguibili/script, segreti (`secrets::scan`), URL `https://`, ID duplicati, riferimenti e SHA-256.
- Test: Rust `packs::tests::sha256_matches_nist_test_vector`, `packs::tests::security_rejects_malicious_packs_scripts_traversal_secrets_and_tampered_checksums`.

**WP-3.2 · Migrazione dei contenuti esistenti in pack** — P1 — §6.1, §6.6 — **Done**
- Fatto: migrati tutti i contenuti integrati in 12 pack core (`kubernetes`, `docker`, `helm`, `postgresql`, `mongodb`, `aws`, `terraform`, `rabbitmq`, `redis`, `linux`, `rancher`, `core-platform`) e rimosse le 6 cartelle duplicate `content/{components,commands,knowledge,library,templates,labs}` (preservata `content/starter/`).
- Test: Rust `packs::tests::migrated_pack_ids_preserve_pre_migration_baseline` verifica tutti i 259 ID pre-migrazione senza perdite.

**WP-3.3 · Technology Catalog** — P1 — §6.4, §6.5 — **Done**
- Fatto: `src/components/TechnologyCatalog.tsx` + `src/lib/packs.ts` + 9 comandi IPC `packs_*`: ricerca, filtro categoria/stato, anteprima capability e integrità SHA-256, attivazione/disattivazione salvata in `stratum.yaml` (`packs: [...]`) con controllo dipendenze, preservazione automatica di personalizzazioni e architetture esistenti, import/export `.zip` o cartella e rollback da `.stratum/pack-history/<id>/`.
- Test: Vitest `packs.test.ts`; desktop `m3-technology-packs.spec.ts` (E2E-002), `m1-ux-accessibility.spec.ts` (WCAG 2.2 AA su 19 aree).

**WP-3.4 · Technology Dashboard** — P1 — §7.2 — **Done**
- Fatto: `packs::pack_dashboard` + tab *Technology Dashboard* con copertura a denominatore dichiarato (`X / 8 dimensioni coperte`) ed evidenze calcolate solo dal workspace (asset, versioni, architetture, runbook, rischi, backup/restore test, SLO, personalizzazioni locali).
- Test: Rust `packs::tests::keycloak_pack_end_to_end_activation_dashboard_and_safe_deactivation`; desktop `m3-technology-packs.spec.ts`.

**WP-3.5 · Keycloak Pack (pack modello)** — P1 — §23 — **Done**
- Fatto: `content/packs/keycloak/` completo end-to-end (12 componenti `Identity & Access`, 10 comandi `kc.sh`/`kcadm.sh`/OIDC/JWKS/health/metrics senza segreti, `track-keycloak` con 6 lezioni, 28 termini di glossario con distinzione per versione su Standard Token Exchange V2 in 26.2+ vs Legacy V1, 10 runbook `UNI-KC-001..010` con 8 incidenti + Backup/DR distinto dal realm export + Observability, 2 template `keycloak-docker` e `keycloak-k8s` validati puliti).
- Test: Rust `packs::tests::keycloak_pack_end_to_end_activation_dashboard_and_safe_deactivation`; desktop `m3-technology-packs.spec.ts` (E2E-002).

**WP-3.6 · Technology Pack Builder** — P2 — §6.7 — **Done**
- Fatto: wizard *Pack Builder* in `TechnologyCatalog.tsx` + `packs::create_pack` con stato obbligatorio `draft` (bozza), nessuna fonte inventata e validazione attraverso la pipeline di sicurezza.
- Test: Rust `packs::tests::security_rejects_malicious_packs_scripts_traversal_secrets_and_tampered_checksums`; desktop `m3-technology-packs.spec.ts`.

Test di milestone: E2E-002 e security test §32.5 (`tests/desktop/m3-technology-packs.spec.ts`, 2/2; Rust `packs::tests`, 4/4).

### M4 — Operational Knowledge

Contenuti derivati dal Pocket Runbook: secondo D-01 (cartella `content/cc-by-sa/`, attribuzione, frontmatter `license` e `source`). Il PDF non entra nel repository.

**WP-4.1 · Struttura Diátaxis e progressione Academy** — P1 — §7.1, §8.4, §8.6 — **Done**
- Stato per lezione nel workspace (`progress.rs`, `learning/progress.json`), conteggio per percorso, «validata in pratica» vincolata a un report `validation_report`/`backup_report` esistente, ritorno a «da rivedere» se il report sparisce (v2.4.0).
- Metadati di lezione estesi, tutti facoltativi e validati in `doc.rs`: `skill_level` (L1–L4, §8.2; `level` resta la difficoltà), `diataxis` (tutorial, explanation, how-to, reference + troubleshooting, incident-response, lab, production-readiness, disaster-recovery, §7.1), `prerequisites` (lezioni esistenti, senza cicli: verificato su tutto il corpus in `knowledge.rs`), `objectives`, `compatible_versions`, `quiz` (2–6 risposte, indice della corretta, soluzione commentata obbligatoria), `last_reviewed`.
- Tutte le 39 lezioni dei pack hanno livello e tipo; prerequisiti dove la sequenza è necessaria (Keycloak, AS-IS/TO-BE, roadmap); quiz e versioni compatibili sulle due lezioni Kubernetes, versioni compatibili su Token Exchange (Keycloak).
- Interfaccia: *Scheda della lezione* (livello, tipo, prerequisiti con il loro stato, obiettivi, versioni, ultima revisione), *Quiz di autovalutazione* con soluzione mostrata solo dopo la verifica, filtri del percorso per livello e tipo.
- Test: `doc.rs` `lesson_metadata_is_validated`, `knowledge.rs` (livello, tipo e prerequisiti su tutto il corpus), Vitest `lesson.test.ts` (2), `tests/desktop/m4-lesson-metadata.spec.ts` (1), oltre ai test dell'avanzamento.
- Non incluso (resta in WP-4.2 e WP-4.7): quiz sulle altre lezioni (contenuti), cronologia dei quiz, segnalibri, note personali, Skills Matrix.

**WP-4.2 · Contenuti Academy e glossario** — P1 — §8.3, §8.5, §9, §31.2 — **Partial**
- Fatto (incremento 1, percorso Kubernetes §8.5): 17 lezioni nel percorso `track-02` (15 nuove, le 2 esistenti ristrutturate e rinumerate con gli stessi id), tutte con la struttura §8.4 (Concetti, Come funziona, Diagramma, Esempio, Comandi in sola lettura, Errori comuni, Caso realistico, Esercitazione, Criteri di successo, Autovalutazione) più obiettivi, prerequisiti, versioni compatibili, quiz con soluzioni commentate, fonti ufficiali e `last_reviewed`. 36 termini Kubernetes nuovi con esempio, rilevanza operativa e fonte. Corpus: 54 lezioni, 95 termini.
- Test: `knowledge.rs` verifica la struttura delle lezioni Kubernetes, la copertura di tutti gli argomenti §8.5 tramite i tag, l'assenza di segnaposto in lezioni e termini; il test di baseline dei pack conta esplicitamente i 51 documenti aggiunti.
- Fatto (incremento 2): percorso **Docker Engineering** (`track-docker`, pack docker con academy e glossario dichiarati nel manifest) con 5 lezioni a struttura §8.4 completa (build e cache, immagini sicure senza segreti nei layer, runtime con PID 1/segnali/reti/volumi/limiti, Compose con healthcheck, troubleshooting senza azioni distruttive) e 18 termini Docker. Corpus: 59 lezioni, 113 termini, 15 percorsi. Il test di corpus verifica la struttura anche per il percorso Docker e la copertura dei suoi argomenti.
- Fatto (incremento 3): percorsi **MongoDB Engineering** (`track-mongodb`: replica set e concern, modellazione e indici, backup e restore con PITR, troubleshooting) e **Redis Engineering** (`track-redis`: strutture dati e cache, persistenza, alta disponibilità, troubleshooting), 4 lezioni ciascuno a struttura §8.4 completa; 21 termini (10 MongoDB, 11 Redis). I pack MongoDB e Redis dichiarano ora Academy (e glossario per Redis). Corpus: 67 lezioni, 134 termini, 17 percorsi.
- Manca: gli altri percorsi §8.3 (oggi 17 su 24: mancano Linux & Networking, RabbitMQ, Node.js, Java & Spring Boot, Observability Engineering, Incident Management, Backup & Disaster Recovery), la ristrutturazione §8.4 delle lezioni degli altri percorsi, quiz su di esse, il glossario fino a ≥ 250 termini.
- Obiettivi indicativi: ≥ 80 lezioni sostanziali, ≥ 250 termini, 24 percorsi (§8.3), percorso Kubernetes §8.5 completo. Ogni contenuto con fonti ufficiali e `last_reviewed`. Il test di `knowledge.rs` va esteso (sezioni obbligatorie, link risolti, nessun placeholder).
- Qualità prima dei numeri: un contenuto vuoto o duplicato non conta.

**WP-4.3 · Glossario contestuale e Knowledge Map** — P1/P2 — §9.3, §9.4 — Not started
- Tooltip e pannello laterale in Academy, canvas, configurazioni, runbook; grafo dei collegamenti navigabile.

**WP-4.4 · Quick Reference** — P1 — §10.1, §18 — Not started
- Schede comando con rischio **su dimensioni separate** (`risk`, `productionPrecautions`, `validation`, §18.2), placeholder sostituibili da inventario, varianti Bash/PowerShell validate, preferiti, stampa. Estende `content/commands/` e `CommandStudio.tsx`.

**WP-4.5 · Documentation Hub e stato delle fonti** — P1 — §10.2, §10.3 — Not started
- Link per sezione (installazione, CLI, upgrade, breaking changes…), stato *Verified / Review required / Outdated / Unavailable / Unverified*, verifica esplicita e opzionale.

**WP-4.6 · Content validation pipeline e Coverage Report** — P1 — §31.3, §31.4 — Not started
- Test Rust su frontmatter, id, riferimenti, metadati di rischio/validazione e provenienza; report di copertura per tecnologia con denominatori espliciti.

**WP-4.7 · Skills Assessment** — P2 — §8.7 — Not started

### M5 — Container & Delivery Engineering

**WP-5.1 · Dockerfile Wizard, template e Stage Designer** — P1 — §14.2–14.5 — Not started
- Template versionati per Node.js, Java, Python, PHP, Go, Rust, frontend, Keycloak; best practice ufficiali (multi-stage, non-root, exec-form, `.dockerignore`, BuildKit secret mount, OCI label, digest). Generazione dei soli file selezionati, modificabili con Monaco (riuso WP-2.1).

**WP-5.2 · Build locale controllata** — P1 — §14.6 — Not started
- Tramite `exec.rs`: verifica Docker/contesto/buildx, anteprima di contesto e comando, avvio esplicito, log in streaming sanitizzati, timeout, annullamento, risultato (ID, tag, digest, dimensione, layer). Nessun build automatico di Dockerfile non attendibili. ADR richiesto.

**WP-5.3 · Analisi immagine e scansioni** — P1 — §14.7 — Not started
- `docker image inspect`/`history`; Trivy, Docker Scout, Syft solo se installati, altrimenti stato *non eseguito*.

**WP-5.4 · Smoke test e associazione al workload** — P1 — §14.8, §14.9, §16.2 — Not started
- Smoke test senza privileged, host network, docker socket, mount host; associazione immagine ↔ Deployment/StatefulSet/Job (modello: applicazione ≠ workload ≠ risorsa di rete, nessun Deployment duplicato); aggiornamento values Helm; `kind load` per il laboratorio; push solo come comando generato.

**WP-5.5 · Helm Studio** — P1 — §15 — Not started
- Release designer (chart ≠ release ≠ risorsa ≠ app version), struttura chart conforme, generazione delle sole risorse necessarie, `values.schema.json`, operazioni `lint/template/dry-run` eseguite, `install/upgrade/rollback/uninstall` solo generate. Differenze Helm 3/4.

**WP-5.6 · Troubleshooting Docker** — P1 — §14.10 — Not started (contenuti; dipende da M6 per il motore).

Test di milestone: E2E-011, E2E-012, E2E-013.

### M6 — Observability & Incident Engineering

**WP-6.1 · Observability Wizard e Pipeline Designer** — P1 — §17.3–17.5 — Not started
- Distinzione metriche infrastrutturali (kubelet, cAdvisor, kube-state-metrics, Node Exporter) e applicative (SDK); Collector con pipeline metrics/logs/traces validate; chart ufficiali con versione fissata e verificata.

**WP-6.2 · Dashboard e Alert Designer** — P1/P2 — §17.6, §17.7 — Not started
- Estende `observability.rs`; ogni alert con runbook, owner, stato di verifica; metriche verificate sul backend quando possibile.

**WP-6.3 · Troubleshooting Studio** — P1 — §20 — Not started
- Motore deterministico ad alberi decisionali (estende `DecisionTree.tsx` e i runbook universali); ricerca per sintomo/errore/exit code; catalogo §20.3–20.8 come contenuti dei pack.

**WP-6.4 · Incident Studio** — P1 — §21 — Not started
- Separare template, simulazione, incidente reale, post-mortem. Evidence Journal con classificazione (*Observed … Confirmed*), Hypothesis Tracker (l'ipotesi non diventa causa senza evidenza), timeline con TTD/TTM/TTR distinti dall'RTO, post-mortem blameless con azioni collegate al backlog. 12 incidenti trasversali INC-001…INC-012 (contenuto soggetto a D-01).

Test di milestone: E2E-015, E2E-016.

### M7 — Recovery & Reliability Engineering

**WP-7.1 · Backup Strategy Designer avanzato** — P1 — §22.2–22.6 — Not started
- Estende `backup.rs`/`dr.rs`: tecnologie §22.3 (PostgreSQL, MongoDB, Kubernetes, RabbitMQ, Redis, Keycloak, Terraform state), confronto con stime **distinte** dai valori misurati, policy 3-2-1, classi di storage contro RTO.

**WP-7.2 · Disaster Recovery Plan e Recovery Dependency Graph** — P1 — §22.7, §22.8 — Not started
- Ordine di ripristino derivato dall'architettura (riuso del grafo di blast radius in senso inverso), modificabile; rilevazione di dipendenze circolari e di repository di backup dipendenti dal sistema da ripristinare.

**WP-7.3 · Restore Validation e Recovery Report** — P1 — §22.9, §22.10 — Not started
- Estende `drlab.rs` (Redis, PITR, ricostruzione applicativa Kubernetes); report legato a versione e configurazione testate.

**WP-7.4 · Drift e Impact Analysis** — P2 — §25.3, §25.4 — Not started
- Confronto progettato/generato/Git/importato/scoperto; distinguere drift da proprietà non rilevate; runbook, SLO, backup e ADR impattati marcati *Review required* (§19.6), mai riscritti.

**WP-7.5 · Capacity Planning e FinOps** — P2 — §26.5, §26.6 — Not started
- Stime dichiarate come tali; prezzi con fonte, regione, valuta, data.

Test di milestone: E2E-017.

### M8 — Integrated Workbench

**WP-8.1 · LAB-001 Kubernetes Observability with Helm** — P1 — §24.3 — Not started
- Scenario end-to-end obbligatorio (15 passi §24.3) su kind: API Node.js con endpoint `/health/live`, `/health/ready`, `/api/demo`, `/api/slow`, `/api/error`; Docker Image Studio → Helm (`demo-app`, `monitoring`, `otel-collector`) → metriche → incidenti simulati → runbook → evidenze → export.
- Fault injection solo nel laboratorio, mai su contesti non di laboratorio (verifica del contesto in `lab.rs`).

**WP-8.2 · Project Handbook ed export** — P1 — §27 — Not started
- Struttura in 30 capitoli (§27.2), profili aggiuntivi, indici automatici (comandi, sintomi, tecnologie, glossario), legende, leggibilità in bianco e nero, sanitizzazione (riuso `export.rs`/`bundle.rs`/`secrets.rs`).

**WP-8.3 · Dashboard principale** — P1 — §28 — Not started
- Project Health, Knowledge Coverage con denominatori espliciti, Next Actions deterministiche con motivazione; nasce qui il gruppo di navigazione *Overview*.

**WP-8.4 · Engineering Lab 3.0 e LAB-002…LAB-012** — P1/P2 — §24.1, §24.2, §24.4 — Not started
- Ogni laboratorio con stato reale di implementazione.

**WP-8.5 · Review finali** — P0 — §30.4, §32.5, §32.6 — Not started
- Migrazione di workspace v1.x/v2.x (backup prima di migrazioni irreversibili, test su copie), security review, accessibility review, performance (liste virtualizzate, lazy loading), build multi-piattaforma (solo quelle realmente eseguite vanno dichiarate).

Test di milestone: E2E-001, E2E-014, E2E-018, E2E-019, E2E-020 e intera §38 SPEC.

---

## 6. Decisioni aperte (richiedono la persona)

| ID | Decisione | Contesto | Blocca |
|---|---|---|---|
| ~~D-01~~ | Licenza dei contenuti derivati dal *Production Engineering Pocket Runbook* | **Decisa 2026-12-17: contenuti CC BY-SA 4.0 separati, con attribuzione.** Vivono in una cartella propria (`content/cc-by-sa/`) con il proprio `LICENSE` e una nota `ATTRIBUTION.md` (titolo, autore, versione 1.1.0, URL della licenza, modifiche apportate); ogni documento derivato ha in frontmatter `license: CC-BY-SA-4.0` e `source` con pagina del PDF. Gli script derivati restano MIT con la loro nota. Il `LICENSE` proprietario del repository dichiara l'eccezione per quella cartella. Il codice di Stratum non diventa CC BY-SA. Nessun contenuto attribuito al PDF se non è nel PDF. | — |
| ~~D-02~~ | Schema e collocazione dei Technology Pack | **Decisa 2026-12-17: estensione di AD-020.** I pack integrati stanno in `content/packs/<id>/` (manifest `pack.yaml` + contenuti per tipo), inclusi nel binario come `content/knowledge/`; un pack nel workspace (`packs/<id>/`) con lo stesso id lo sostituisce. Nessun secondo meccanismo di caricamento. Il primo WP di M3 scrive l'ADR di dettaglio (schema del manifest, regole di validazione). | — |
| ~~D-03~~ | Libreria di icone | **Decisa 2026-12-17: `lucide-react` (ISC)**. Solo icone generiche; loghi di tecnologie esclusi finché non se ne verifica la licenza d'uso del marchio (§11.11). | — |
| ~~D-04~~ | Runner di build/deploy con scrittura | **Decisa 2026-12-17: `docker build` e `kind load` eseguibili solo nel laboratorio.** Su azione esplicita, tramite `exec.rs` (allowlist, argomenti strutturati, timeout, audit, log sanitizzati), solo verso il cluster kind del laboratorio (contesto verificato, es. `kind-stratum-lab`); nessun push di registry, nessun deploy su contesti non di laboratorio, che restano comandi generati. ADR di dettaglio nel primo WP che li introduce (WP-5.2). | — |

---

## 7. Matrice di tracciabilità (sezioni SPEC → WP)

| SPEC | Requisito | Priorità | WP | Stato |
|---|---|---|---|---|
| §1–2 | Assessment, regole | — | §3 di questo documento | Done |
| §3 | Pocket Runbook come riferimento | P1 | WP-4.2/4.4/6.3/6.4 | Not started (D-01 decisa) |
| §4 | Modello di dominio coerente, id stabili | P1 | trasversale; id stabili già in uso | Partial |
| §5.1 | Navigazione raggruppata | P0 | WP-1.5 | Done (Overview → WP-8.3) |
| §5.2–5.3 | Design system, WCAG 2.2 AA | P0 | WP-1.6, WP-1.1 | Done |
| §5.4 | Personalizzazione | P2 | WP-1.5 | Done |
| §5.5 | Command Palette | P1 | WP-1.9 | Done (M1.1); tecnologie/comandi/sintomi con M3/M4 |
| §6 | Technology Pack, Catalog, Builder, sicurezza | P1/P2 | WP-3.1–3.6 | Done |
| §7 | Knowledge Center, Technology Dashboard, accesso contestuale | P1 | WP-4.1, WP-3.4, WP-1.3 | Partial (Technology Dashboard Done; accesso contestuale/Diátaxis in M4) |
| §8 | Academy 3.0 | P1 | WP-4.1, WP-4.2, WP-4.7 | Partial (67 lezioni, 17 percorsi su 24; Kubernetes, Docker, MongoDB e Redis a struttura §8.4 completa) |
| §9 | Glossario | P1 | WP-4.2, WP-4.3 | Partial (134 termini su ≥ 250) |
| §10 | Quick Reference, Documentation Hub | P1 | WP-4.4, WP-4.5 | Not started |
| §11.1–11.5 | Canvas: nomi, nodo, editing | P0 | WP-1.1–1.4 | Done |
| §11.6–11.10 | Gerarchie, livelli, semantica, legenda | P1 | WP-1.7, WP-1.8 | Done (M1.1); livelli L0–L5 e drill-down non pianificati |
| §11.11 | Palette avanzata | P2 | WP-1.3 (drag&drop), WP-3.3 | Not started |
| §11.12–11.13 | AS-IS/TO-BE, review | P1 | esistente; estensioni in WP-7.4 | Partial |
| §12 | Configuration Workbench | P0/P1 | WP-2.1–2.3, WP-2.5 | Done |
| §13 | Project Explorer, layout, Git | P1/P2 | WP-2.4, WP-2.6 | Done |
| §14 | Docker Image Studio | P1 | WP-5.1–5.4, WP-5.6 | Not started |
| §15 | Helm Studio | P1 | WP-5.5 | Not started |
| §16 | Generazione dal modello | P1 | WP-5.4, WP-5.5, WP-2.3 | Partial (K8s/Helm/Compose base) |
| §17 | Observability Studio 3.0 | P1 | WP-6.1, WP-6.2 | Partial (SLO, regole) |
| §18 | Command Studio | P1 | WP-4.4 | Partial |
| §19 | Runbook Studio 3.0 | P1 | WP-4.4, WP-6.3, WP-7.4 | Partial (18 universali) |
| §20 | Troubleshooting Studio | P1 | WP-6.3 | Not started |
| §21 | Incident Studio | P1 | WP-6.4 | Not started |
| §22 | Backup & DR Studio | P1 | WP-7.1–7.3 | Partial (PG/Mongo) |
| §23 | Keycloak Pack | P1 | WP-3.5 | Done |
| §24 | Engineering Lab 3.0, LAB-001…012 | P1 | WP-8.1, WP-8.4 | Partial (2 lab) |
| §25 | Discovery, drift | P2 | WP-7.4 | Partial (discovery read-only) |
| §26 | Governance, PRR, capacity, FinOps | P1/P2 | esistente; WP-7.5 | Partial |
| §27 | Project Handbook, export | P1 | WP-8.2 | Partial (Export Builder) |
| §28 | Dashboard | P1 | WP-8.3 | Not started |
| §29 | Sicurezza e safety | P0 | trasversale, ogni WP | In vigore |
| §30 | Architettura tecnica, schemi, migrazioni | P0 | trasversale, WP-8.5 | Partial |
| §31 | Popolamento e validazione contenuti | P1 | WP-4.2, WP-4.6 | Partial |
| §32 | Testing strategy, E2E-001…020 | P0 | per milestone (vedi sotto) | Partial |
| §33 | Documentazione | P1 | ogni WP | Partial |
| §37 | Git, CI, release | P0 | §1.4, §4 | In vigore |

### Scenari E2E (§32.4) → milestone

| E2E | Scenario | Milestone | Stato / spec |
|---|---|---|---|
| 001 | Creare e riaprire un workspace | M8 (già coperto) | `architecture.spec.ts` e altri |
| 002 | Attivare un pack | M3 | `m3-technology-packs.spec.ts` |
| 003 | Rinominare un nodo e verificare persistenza | M1 | `m1-canvas-nodes.spec.ts` |
| 004 | Invertire una relazione e verificare persistenza | M1 | `v21-relations-knowledge.spec.ts` |
| 005 | Cancellare una relazione e ripristinarla con Undo | M1 | `v21-relations-knowledge.spec.ts` (undo su destinazione), `m1-canvas-nodes.spec.ts` (undo su nodo) |
| 006 | Light ↔ Dark | M1 | `v20-release.spec.ts`, `m1-canvas-nodes.spec.ts`, `m1-ux-accessibility.spec.ts` |
| 007–010 | Chart Helm, YAML modificato, rigenerazione, layout | M2 | `m2-workbench.spec.ts`, `config.spec.ts` |
| 011–013 | Dockerfile, build, associazione | M5 | — |
| 014 | Laboratorio Observability | M8 | — |
| 015–016 | HTTP 503, incidente e post-mortem | M6 | — |
| 017 | Restore test | M7 (parziale in `backup-dr.spec.ts`) | — |
| 018 | Handbook PDF | M8 | — |
| 019 | Migrazione workspace | M8 | — |
| 020 | Nessun segreto nell'export | M8 (parziale in `v17-studios.spec.ts`) | — |

---

## 8. Registro di avanzamento

Aggiungere una riga a ogni chiusura di WP o milestone. Evidenze verificabili (commit, test).

| Data | WP / Milestone | Esito | Evidenza |
|---|---|---|---|
| 2026-12-17 | v2.1.0 — Academy e glossario integrati, editing relazioni | Pubblicato su `main` | `7a8bd39`; suite desktop 63/63, cargo 133, Vitest 76 |
| 2026-12-17 | WP-1.1, WP-1.2 (parz.), WP-1.3 (parz.), WP-1.5 (parz.) | In branch `feature/architecture-canvas-ux` | Vitest 78; suite desktop 66/66 (prima delle icone); `m1-canvas-nodes.spec.ts` 3/3 con le icone |
| 2026-12-17 | **M1 chiuso (v2.2.0)** — WP-1.1..WP-1.6 Done; WP-1.7..WP-1.9 → M1.1 | Committato su `feature/architecture-canvas-ux` | `090575f`; `tsc` 0, Vitest 84/84, `clippy -D warnings` 0, `cargo test --lib` 134/134, suite desktop 69/69 (`docs/VERIFICATION-v2.2.0.md`) |
| 2026-12-17 | **M2 chiuso (v2.3.0)** — WP-2.1..WP-2.6 Done | Integrato su `main` + tag `v2.3.0` | `6ea18e5`; `tsc` 0, Vitest 85/85, `clippy -D warnings` 0, `cargo test --lib` 139/139, suite desktop 72/72 (`docs/VERIFICATION-v2.3.0.md`) |
| 2026-12-17 | **M3 chiuso (v2.4.0)** — WP-3.1..WP-3.6 Done | Committato su `feature/technology-packs` | `tsc` 0, Vitest 87/87, `clippy -D warnings` 0, `cargo test --lib` 143/143, suite desktop 74/74 (`docs/VERIFICATION-v2.4.0.md`) |
| 2026-12-17 | Revisione di M3: correzioni (integrità onesta, cronologia nei backup, registro in cache, componenti dei soli pack attivi, SHA-256, export) | Committato su `feature/technology-packs-hardening` (base `adf509a`) | Vitest 87/87, `clippy -D warnings` 0, `cargo test --lib` 144/144 (6 ignorati), suite desktop 74/74 |
| 2026-12-17 | **M1.1 chiuso** — WP-1.7, WP-1.8, WP-1.9 Done (nessun bump) | Committato su `feature/architecture-hierarchy` | `tsc` 0, Vitest 94/94, `clippy -D warnings` 0, `cargo test --lib` 139/139 (6 ignorati), suite desktop 73/73 (`docs/VERIFICATION-M1.1.md`) |
| 2026-12-17 | M1.1 allineata a `main` (v2.3.0, merge di `6ea18e5`) | Committato su `feature/architecture-hierarchy` | Vitest 95/95, `clippy -D warnings` 0, `cargo test --lib` 144/144 (6 ignorati), suite desktop 76/76 |
| 2026-12-17 | M1.1 allineata a M3 + correzioni (`d69ef48`); palette da 99 a 101 componenti (ReplicaSet, EndpointSlice nel pack kubernetes) | Committato su `feature/architecture-hierarchy` | Vitest 97/97, `clippy -D warnings` 0, `cargo test --lib` 149/149 (6 ignorati), suite desktop 78/78 |
| 2026-12-17 | WP-4.1 parziale — stato di avanzamento Academy (indipendente da M3) | Committato su `feature/knowledge-center` | `tsc` 0, Vitest 87/87, `clippy -D warnings` 0, `progress.rs` 2/2, suite desktop 73/73 (incluso `m4-academy-progress.spec.ts`) |
| 2026-12-17 | M4 (WP-4.1 parziale) allineata a M3 + correzioni (`d69ef48`) | Committato su `feature/knowledge-center` | Vitest 89/89, `clippy -D warnings` 0, `cargo test --lib` 146/146 (6 ignorati), suite desktop 75/75 |
| 2026-12-17 | **Release v2.4.0** — M3 (WP-3.1..3.6) + correzioni della revisione + M1.1 (WP-1.7..1.9) + WP-4.1 parziale (avanzamento Academy) | Integrato su `main` + tag `v2.4.0` | merge `4b42559`: `tsc` 0, Vitest 99/99, `clippy -D warnings` 0, `cargo test --lib` 151/151 (6 ignorati), suite desktop 79/79; il commit di release cambia solo documenti |
| 2026-12-17 | **WP-4.1 Done** — scheda della lezione (L1–L4, Diátaxis, prerequisiti, obiettivi, versioni), quiz con soluzioni commentate, filtri del percorso | Committato su `feature/knowledge-center` | `tsc` 0, Vitest 101/101, `clippy -D warnings` 0, `cargo test --lib` 152/152 (6 ignorati), suite desktop 80/80 |
| 2026-12-17 | WP-4.2 parziale, incremento 1 — percorso Kubernetes §8.5 (17 lezioni, 36 termini) (`56b7ba0`) | Committato su `feature/knowledge-center` | `tsc` 0, Vitest 101/101, `clippy -D warnings` 0, `cargo test --lib` 152/152 (6 ignorati), suite desktop 80/80 |
| 2026-12-17 | WP-4.2 parziale, incremento 2 — percorso Docker Engineering (5 lezioni, 18 termini) | Committato su `feature/knowledge-center` | `tsc` 0, Vitest 101/101, `clippy -D warnings` 0, `cargo test --lib` 152/152 (6 ignorati), suite desktop 81/81 |
| 2026-12-17 | WP-4.2 parziale, incremento 3 — percorsi MongoDB Engineering e Redis Engineering (8 lezioni, 21 termini) | Committato su `feature/knowledge-center` | `tsc` 0, Vitest 101/101, `clippy -D warnings` 0, `cargo test --lib` 152/152 (6 ignorati), suite desktop 82/82 |
