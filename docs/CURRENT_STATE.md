# Stato attuale (assessment)

Data: 2026-12-15, versione 1.0.0 (commit `0fd40c7`). Aggiornare a ogni fase.

## Stack

| Livello | Tecnologia | Note |
|---|---|---|
| Desktop | Tauri 2 | CSP restrittiva, capability minime (dialog, opener) |
| Backend | Rust 2021, ~7 600 righe in `src-tauri/src` | comandi Tauri; il frontend non tocca il filesystem |
| Frontend | React 19 + TypeScript, Tailwind | ~6 400 righe; logica pura in `src/lib` testata con Vitest |
| Canvas | React Flow + ELK.js | Architecture Studio, grafo Terraform |
| Editor | Monaco | Infrastructure Studio |
| Persistenza | file Markdown + frontmatter YAML nel workspace; SQLite FTS5 in `.stratum/` ricostruibile | nessuna migrazione di DB: l'indice si rigenera |
| PDF | Typst incorporato | font incorporati, offline |
| Test | `cargo test` (80), Vitest (48), Playwright su WebView2 reale (26) | i test desktop richiedono Windows; laboratori e connettori richiedono Docker/kind |

## Moduli backend

| Modulo | Responsabilità |
|---|---|
| `workspace`, `index`, `doc`, `edit` | workspace, validazione, indice, salvataggio atomico con controllo di revisione |
| `import`, `export` | import YAML/JSON/CSV sanitizzato; export runbook PDF (A5, A4, booklet A4→A5) |
| `architecture` | review deterministica e confronto delle viste C4 |
| `infra`, `k8s`, `helm`, `terraform` | file di infrastruttura, lint, render Helm, grafo Terraform, blocco segreti |
| `lab`, `exec` | laboratori kind, runner di processi con timeout e audit |
| `discovery`, `connectors`, `secrets` | connettori read-only, portachiavi |
| `backup` | backup/ripristino del workspace |
| `config`, `compose`, `modelimport` | generazione delle configurazioni dal modello, lint Compose, import nel modello AS-IS (v1.5) |
| `dr`, `drlab` | strategie di backup, valutazione e report (v1.4); Backup Validation Lab su container |
| `vlab` | Architecture Validation Lab su Docker Compose locale: 5 scenari di fault injection, confronto AS-IS/TO-BE, report `VLR-…` (v1.6) |
| `migration`, `observability`, `readiness`, `bundle` | Migration Studio, Observability Studio (SLO/burn-rate/snippet), Production Readiness Review, Export Builder, DOCX OOXML e Document Bundle sanitizzato (v1.7) |
| `doctor`, `demos` | Environment Doctor completo (CLI, Docker, cache immagini) e 5 progetti dimostrativi preinstallati; connettori Prometheus e Grafana in `connectors.rs` (v2.0) |

## Funzionalità reali (non mockup)

Tutte le aree della barra laterale sono funzionanti e coperte da test: Academy (12 percorsi, 1 lezione), Glossario (1 termine), Runbook Studio (2 procedure starter, editor, versioni, export PDF), Asset Inventory e rischi, Architecture Studio (C4 AS-IS/TO-BE, baseline, confronto, review), ADR, Infrastructure Studio, Product Governance, Engineering Lab (HTTP 503, OOMKilled su kind), Live Discovery (Kubernetes, SonarQube, PostgreSQL, MongoDB, RabbitMQ, Rancher, AWS), Quality & Reliability, backup del workspace.

## Modello dati

Documenti tipizzati (`kind`): `track`, `lesson`, `term`, `procedure`, `asset`, `risk`, `architecture`, `adr`, `backlog_item`, `raci`, `onboarding` (v1.4: `backup_strategy`, `backup_report`; v1.6: `validation_report`; v1.7: `migration_plan`, `slo`, `readiness_review`). Riferimenti tipizzati per id con validazione e propagazione delle esclusioni (SPEC §4.4). L'evidenza esiste solo sull'asset (`declared`, `detected`, `to-verify`) e sulle procedure (`draft` → `prod-verified`).

## Lacune rispetto alla nuova specifica

| Area | Stato | Lacuna principale |
|---|---|---|
| Architecture Studio | C4 a 3 livelli, 4 tipi di elemento + `facts` (v1.2: palette, relazioni tipizzate, blast radius, snapshot, branch e promozione, undo/redo, minimap, export SVG/PNG) | livelli L0–L5 e drill-down, selezione multipla e raggruppamento, template, modalità presentazione |
| Command Studio | assente (v1.1: catalogo, parametri dall'inventario, export script) | esecuzione controllata, comandi da componenti del modello architetturale |
| Configuration Studio | template statici (4) (v1.5: generazione Kubernetes/Helm/Compose dal modello, lint Compose, `docker compose config`, import Compose/K8s/Helm/plan JSON) | Terraform HCL e altre configurazioni dalla §8, kubeconform/helm lint esterni |
| Backup & DR Studio | solo campi `rpo`, `rto`, `last_restore_test` sull'asset (v1.4: strategie PostgreSQL/MongoDB, valutazione, confronto, Backup Validation Lab su container con 3 scenari, report BVR) | Kubernetes, RabbitMQ, Redis, Terraform, S3/Glacier; snapshot gestiti e sharded cluster nel laboratorio |
| Runbook Library | 2 procedure starter (v1.3: libreria universale di 18 runbook inclusa nell'app, alberi decisionali, 4 tipologie, stati di approvazione, export Markdown/HTML) | domini restanti della §12.1, verifica in laboratorio dei runbook, merge con nuove versioni della libreria, runbook impattati da modifiche all'architettura |
| Export | PDF A5, A4, booklet (v1.1: A4 2-up) | Markdown/HTML/DOCX, Export Builder, bundle, sanitizzazione |
| Migration, Observability Studio | assenti | interi moduli |
| Academy | 12 percorsi, 1 lezione | contenuti, integrazione contestuale |
| UX | barra laterale per aree | inspector contestuale, command palette azioni, dark mode |
| Demo | assenti | 5 progetti dimostrativi |

## Debito tecnico

- `lib.rs` concentra tutti i comandi Tauri (~500 righe): accettabile, da dividere per motore quando cresce.
- Nessuna strategia di stato derivato/obsolescenza (es. test invalidati da un cambio versione).
- Test desktop solo Windows; nessun test visuale dei PDF oltre al numero e all'ordine delle pagine.
- La finestra dei test desktop è visibile e può essere toccata durante la suite.
