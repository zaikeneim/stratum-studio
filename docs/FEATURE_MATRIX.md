# Matrice delle funzionalità

Legenda: **sì** implementato e testato; **parziale** implementato in parte (dettaglio in nota); **no** assente. Nessuna voce è segnata come implementata se esiste solo come mockup.

| Area (specifica) | Funzione | Stato | Note |
|---|---|---|---|
| Technology Catalog | Technology Pack unificati (`content/packs/<id>/` + override locale `packs/<id>/`) | **sì (v2.4)** | 13 pack integrati (12 core migrati preservando 259 ID + modello `keycloak`), manifest `stratum.io/v1`, attivazione per workspace senza perdita personalizzazioni, import/export `.zip` SHA-256, rollback da `.stratum/pack-history/` e sicurezza dichiarativa (§6.8) |
| | Technology Dashboard e Pack Builder | **sì (v2.4)** | dashboard per tecnologia con evidenze reali dal workspace e copertura `X / 8`; Pack Builder con bozze `draft` senza fonti inventate |
| Architecture Studio | Canvas, zoom/pan, drag, auto-layout ELK | sì | React Flow |
| | Livelli L0–L5, drill-down | no | oggi C4 context/container/component |
| | Palette tecnologica dichiarativa | **sì (v2.4)** | 101 componenti core (M1.1: ReplicaSet, EndpointSlice) in 6 categorie + 12 componenti Keycloak (`Identity & Access`) quando attivato; estensibile via Technology Pack |
| | Relazioni tipizzate con protocollo/porta/cifratura | **sì (v1.2)** | 28 tipi (v2.1: contenimento e gestione; M1.1: controlla, schedulato su, legge/scrive, pubblica/consuma, autorizzazione, telemetria, log, ripristina da, failover verso, si fida di), porta, autenticazione, cifratura, criticità, ambiente, provenienza, nota |
| | Legenda e livelli nascondibili | **sì (M1.1)** | legenda nel canvas con i tipi presenti, conteggio e «non propaga»; nascondere un livello non modifica il modello |
| | Editing delle relazioni sul canvas | **sì (v2.2)** | clic seleziona ed evidenzia, doppio clic modifica, tasto destro: menu completo (modifica relazione/protocollo/porta, inverti ⇄, tipo, origine, destinazione, mostra dipendenza, blast radius, elimina), Canc elimina, trascinamento delle estremità riconnette; ogni azione è un passo di undo |
| | Nodo del canvas e editing degli elementi | **sì (v2.2)** | nome dominante leggibile in chiaro/scuro (≥ 4,5:1), icona per tipo operativo (`lucide-react`), tecnologia, proprietà, badge da evidenze reali (review/monitoraggio/rischi/SLO), densità compatta/standard/dettagliata, ridimensionamento persistito; rinomina inline (doppio clic, F2), Canc, Ctrl+C/V/D, selezione multipla con allineamento e distribuzione, drag-and-drop dalla palette, snap alla griglia, ricerca nel diagramma, centra/adatta vista, menu contestuale, undo |
| | Gerarchie e contenitori (Cloud → Cluster → Namespace…) | **sì (M1.1)** | 10 tipi di gruppo annidabili con regole di compatibilità, trascinamento dentro/fuori, compressione con relazioni riassunte, layout ELK gerarchico, blast radius del gruppo, export SVG/PNG, diff semantico; nessun livello L0–L5 né drill-down |
| | Blast radius | **sì (v1.2)** | transitivo, sulle relazioni modellate |
| | AS-IS/TO-BE, baseline, confronto | sì | v1.2: overlay visuale, rischi introdotti e mitigati |
| | Snapshot immutabili, branch, promozione controllata | **sì (v1.2)** | ripristino di uno snapshot: crearne un'alternativa TO-BE e promuoverla |
| | Assessment deterministico contestuale | parziale | 8 regole (v1.2: collegamenti non cifrati, monitoraggio non modellato) |
| | Undo/redo, minimap | **sì (v1.2)** | |
| | Export diagrammi SVG/PNG | **sì (v1.2)** | dal modello salvato, font inclusi |
| | Raggruppamento, container gerarchici, annotazioni, template, modalità presentazione | parziale | selezione multipla e allineamento (v2.2); gruppi gerarchici e modello *Workload Kubernetes* (M1.1); annotazioni e modalità presentazione no |
| Discovery | Connettori read-only K8s, Rancher, AWS, PG, Mongo, RabbitMQ, SonarQube, Prometheus, Grafana | **sì (v2.0)** | v2.0: aggiunti Prometheus (target/regole/alert) e Grafana (datasource/dashboard/alert) |
| | Import CSV/JSON/YAML/MD/DOCX/PDF + template scaricabili (procedure, asset, rischi, glossario) | **sì (v2.0)** | template pronti in `.md`, `.docx`, `.pdf`, `.yaml`, `.csv` con istruzioni di compilazione |
| | Import Compose, YAML Kubernetes, chart Helm, Terraform plan JSON in una vista AS-IS | **sì (v1.5)** | relazioni solo da riferimenti espliciti; Prometheus, Grafana, Terraform HCL no |
| Command Studio | Catalogo comandi con metadati | **sì (v1.1 / M5)** | esteso in M5 con 4 comandi read-only Docker (`docker-build-check`, `docker-image-inspect`, `docker-image-history`, `docker-port-events`) e parametri `image`/`build_dir` |
| | Parametri dall'inventario | **sì (v1.1)** | |
| | Export Bash/PowerShell/Markdown | **sì (v1.1)** | |
| | Esecuzione | no | per scelta (AD-003) |
| Configuration Studio | Editor Monaco (multi-linguaggio) + Diff Editor affiancato, lint K8s, render Helm, grafo Terraform | **sì (v2.3)** | modificabile prima del salvataggio, tab, aggiunta/rinomina/esclusione/ripristino file, validazione vincolata da `validated_hash` |
| | Generazione dal modello: Kubernetes, Helm, Compose | **sì (v2.3 / M5)**: deterministica, senza segreti, valori ipotizzati elencati, merge a 3 vie (BASE/LOCAL/GENERATED) anche per template Go Helm; M5: separazione applicazione ≠ workload ≠ rete (§16.2) senza Deployment duplicati, propagazione `properties.image` e supporto StatefulSet | Terraform HCL, Prometheus/OpenTelemetry/RabbitMQ; database su Kubernetes (operator) |
| | Validazione multilivello (L1–L5) | **sì (v2.3)**: sintassi, schema, semantica (`targetPort`, riferimenti, quantità), tool CLI ufficiali su richiesta (`helm lint/template`, `kubectl --dry-run=client/server`, `docker compose config`), policy/segreti | `kubeconform` e policy engine esterni opzionali in milestone successive |
| | Layout di progetto, Layout Designer, output esterno, Source of Truth e Git (sola lettura) | **sì (v2.3)** | profili `legacy/simple/helm/kustomize/gitops/terraform/monorepo/custom`, variabili `${project}`…, template salvabili, cartelle esterne autorizzate, riconciliazione divergenze e Git sola lettura (`status/diff/log`) |
| Docker Image Studio | Dockerfile Wizard, 11 template versionati, Visual Build Stage Designer, editor Monaco e linter | **sì (M5)** | Node.js (Express/TS), Java (Maven/Gradle), Python, PHP, Go Distroless (trade-off dichiarati), Rust, Vite/Nginx non-root, Keycloak ottimizzato, Generic; persistenza in `containers/<id>/`, blocco segreti anche in `ENV`/`ARG` |
| | Build locale controllata, ispezione layer, scanner onesti e smoke test in sandbox | **sì (M5)** | pre-flight, argomenti strutturati, log sanitizzati, cancel/timeout, audit `audit/docker-YYYY-MM.jsonl`; `docker image inspect`/`history`; `trivy`/`docker scout`/`syft`/`cosign` sempre *Non eseguito* se assenti; smoke test hardened (`--cap-drop=ALL`, `no-new-privileges`, `127.0.0.1`, non-root, HTTP, `SIGTERM`, cleanup) |
| | Integrazione architettura, Helm, kind e push | **sì (M5)** | associazione `properties.image` su workload architetturali, sync values Helm, `kind load` confinato al solo cluster `stratum-lab` (D-04), `docker push` solo comando generato |
| Helm Studio | Release Designer, chart selettivo, `values.schema.json`, CLI lint/template e lifecycle generato | **sì (M5)** | distinzione Chart ≠ Release ≠ App Version ≠ Risorse Kubernetes, emissione selettiva con avvisi CRD, editor Monaco, validazione offline + `helm lint`/`template` CLI (compatibile Helm 3 e Helm 4), ispezione read-only repo/OCI, comandi install/upgrade/rollback/uninstall solo generati (Bash/PowerShell) |
| Backup & DR | Backup workspace | sì | |
| Backup & DR | Strategy Designer e confronto (v1.4) | sì: PostgreSQL e MongoDB, 6 metodi, valutazione 3-2-1, RPO/RTO, storage, stato di verifica | Kubernetes, RabbitMQ, Redis, Terraform, S3/Glacier; costi calcolati |
| Backup & DR | Backup Validation Lab (v1.4) | sì, eseguito su container: pg_dump, pg_basebackup + WAL (PITR), mongodump --oplog; report BVR | snapshot gestiti (RDS, Atlas), snapshot di filesystem, sharded cluster, restore in ambiente differente |
| Runbook | Editor, versioni, validazione | sì | |
| | Libreria universale | **parziale (v1.3 / M5)** | 18 runbook base in 8 domini + 10 runbook Keycloak (`UNI-KC-001..010`, pack opzionale) + 5 runbook Docker troubleshooting (`UNI-DOCKER-001..005`, 17 scenari §14.10, M5); stato «bozza», non ancora verificati in laboratorio. Mancano gli altri domini della specifica §12.1 |
| | Alberi decisionali interattivi | **sì (v1.3)** | percorso con note, copia in Markdown, link a Command Studio |
| | Tipologie (universale, progetto, componente, incidente) e stati di approvazione | **sì (v1.3)** | regole: approvato → revisore, validato → data ultimo test |
| | Copia di un runbook universale nel workspace | **sì (v1.3)** | `derived_from` registra la versione; la libreria non tocca la copia |
| | Confronto e merge con nuove versioni della libreria; runbook impattati da modifiche all'architettura | no | |
| | Generazione contestuale dal modello | no | |
| Export | PDF A5, A4, booklet A4→A5 | sì | |
| | PDF A4 2-up | **sì (v1.1)** | |
| | Markdown, HTML offline | **sì (v1.3)** | file unico; HTML senza script né risorse esterne, markup dei documenti neutralizzato |
| | Ordine dei capitoli scelto dall'utente | **sì (v1.7)** | nell'Export Builder con riordino su/giù |
| | DOCX, bundle sanitizzato, Export Builder, profili Handbook/Executive/Audit | **sì (v1.7)** | OOXML `.docx` in-process, `.zip` con manifest/hash/SVG, sanitizzazione standard/strict |
| Lab | kind: HTTP 503, OOMKilled | sì | |
| | Architecture Validation Lab (v1.6) | **sì (v1.6)** | 5 scenari su Docker Compose isolato (`instance-crash`, `instance-loss`, `dependency-down`, `network-partition`, `latency` simulata), confronto AS-IS/TO-BE con metriche, report `VLR-…` |
| | K3d, scenari aggiuntivi | no | |
| Governance | Backlog, RACI, rischi, ADR, onboarding, report | sì | |
| | Production Readiness Review | **sì (v1.7)** | 6 pilastri + evidenze automatiche dal workspace, verdetto deterministico |
| | Post-mortem | no | |
| Migration Studio | Piani di migrazione, fasi, rollback, Go/No-Go, valutazione evidenze | **sì (v1.7)** | `MIG-NNN` in `migrations/` |
| Observability Studio | SLO, error budget, burn-rate, Golden Signals, snippet Prometheus/OTel | **sì (v1.7)** | `SLO-NNN` in `observability/` |
| Academy | Percorso Production Engineer + 12 percorsi tecnologici | **sì (v2.1)** | integrata nell'app e presente in ogni workspace; percorso 00 in 20 moduli (§17) con 12 sezioni ciascuno; 33 lezioni totali |
| | Stato di avanzamento delle lezioni | **sì (M4)** | 5 stati salvati nel workspace (`learning/progress.json`), avanzamento per percorso; «validata in pratica» solo con report di laboratorio esistente; metadati estesi (prerequisiti, livelli L1–L4, quiz) non ancora |
| Glossario | Termini con collegamenti | **sì (v2.1)** | 31 termini integrati con esempio, rilevanza operativa e fonti; un termine personalizzato nel workspace sostituisce quello integrato |
| Demo | 5 progetti dimostrativi preinstallati | **sì (v2.0)** | E-Commerce EKS, FinTech DR, Legacy Modernization, SRE Observability, Event-Driven |
| Environment Doctor | Verifica completa CLI, Docker e immagini lab | **sì (v2.0)** | 8 strumenti CLI + stato demone + 5 immagini |
| Sicurezza | Portachiavi, audit, sanitizzazione, CSP, read-only | sì | |
| Portabilità | Installer Windows, CI 3 OS | sì | macOS/Linux non provati su macchina reale |
| UX | Command Palette Ctrl K | **sì (M1.1)** | documenti e azioni (sezioni, crea, importa, backup, tema), fuzzy sulle azioni, recenti, filtri per tipo, acronimi e sinonimi nella ricerca full-text; tecnologie, comandi e sintomi arriveranno con l'indicizzazione di M3/M4 |
| | Navigazione a gruppi comprimibili e personalizzazione | **sì (v2.2)** | 6 gruppi con icone, stato persistito, preferiti fissabili, nascondi/mostra sezioni, recenti, dimensione testo, modalità compatta, breadcrumb e pannelli ridimensionabili |
| | Design token e accessibilità WCAG 2.2 AA | **sì (M5)** | token semantici `--st-*` condivisi in tutta l'UI e nel canvas, focus visibile, reduced-motion globale, audit automatico del contrasto su tutte le 21 aree (inclusi Docker Image Studio e Helm Studio) in Light/Dark e zoom 125%/150% |
| | Dark mode (Chiaro / Scuro / Sistema) | **sì (v2.0)** | persistito in localStorage, sincronizzato con Monaco e React Flow |
