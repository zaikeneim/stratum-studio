# Changelog

Formato: [Keep a Changelog](https://keepachangelog.com/it/1.1.0/). Versioni: [SemVer](https://semver.org/lang/it/).

## [Unreleased]

### Aggiunto
- **Docker Image Studio** (Stratum 3.0 M5, WP-5.1..WP-5.4, AD-027, Decisione D-04):
  - 11 template Dockerfile versionati multi-ecosistema (Node.js Express, Node.js TypeScript, Java Spring Boot Maven/Gradle, Python FastAPI/Flask/Django, PHP-FPM/Laravel, Go Multi-stage Distroless con nota esplicita sui trade-off, Rust Cargo, Frontend React/Vite → Nginx non-root, Keycloak ottimizzato build-time vs runtime, Generic).
  - **Visual Build Stage Designer** (aggiunta, rimozione, riordino stage, base image, digest, comandi `RUN`) e editor **Monaco** sui soli file selezionati (`Dockerfile`, `.dockerignore`, `compose.yaml`, `README.md`, `build.sh`, `build.ps1`) con linter di sicurezza (blocco segreti in `ENV`/`ARG` e Compose, `:latest`, `USER root`, exec-form, `ADD`, `curl | sh`, opzioni Compose non sicure) e persistenza in `containers/<id>/` (inclusa nei backup).
  - **Build locale controllata** (`docker_preflight_build` + `docker_run_build`): verifica Docker/contesto/buildx e file inclusi, conferma esplicita per contesti esterni al workspace, avvio con argomenti strutturati (mai shell), log in streaming sanitizzati (`docker-log`), annullamento, timeout, rimozione prefisso verbatim Windows e audit in `audit/docker-YYYY-MM.jsonl`.
  - **Ispezione immagine e scanner onesti** (`docker_inspect_image`, `docker_scan_image`): analisi layer, utente non-root, entrypoint/cmd, provenienza ed env non sensibili; integrazione opzionale con `trivy`, `docker scout`, `syft` (CycloneDX/SPDX) e `cosign` sempre dichiarati *Non eseguito* quando assenti.
  - **Smoke test in sandbox locale** (`docker_smoke_test`): forza `--cap-drop=ALL`, `--security-opt=no-new-privileges:true`, porte solo su `127.0.0.1`, limiti CPU/RAM, opzionale `--read-only --tmpfs /tmp`, verifica non-root, probe HTTP, arresto `SIGTERM` e rimozione garantita del container; rifiuta credenziali, `privileged`, host network, socket Docker e mount host.
  - **Integrazione Kubernetes, Helm e kind**: associazione immagine → nodo architetturale (`properties.image`), caricamento `kind load docker-image` vincolato esclusivamente al cluster di laboratorio `stratum-lab`, sincronizzazione con release Helm e comando `docker push` solo generato (mai eseguito automaticamente).
- **Disambiguazione applicazione / workload / rete nella generazione configurazioni** (WP-5.4, §16.2): in `src-tauri/src/config.rs` un componente applicativo collegato a `k8s-deployment`/`k8s-statefulset`/`k8s-job`/`k8s-cronjob` e/o `k8s-service` produce un solo workload senza Deployment duplicati, propaga `properties.image` in Kubernetes/Helm/Compose e segnala in `unknowns` eventuali conflitti tra proprietà applicative e di workload; aggiunto `image` ai componenti applicativi, `k8s-job` e `k8s-cronjob`.
- **Helm Studio** (Stratum 3.0 M5, WP-5.5, AD-027):
  - **Release Designer** con distinzione esplicita tra *Chart*, *Release*, *Application version* e *Risorse Kubernetes*, persistenza in `helm-releases/<id>.json` (inclusa nei backup) e scrittura chart in `infrastructure/helm/<chart>/`.
  - Generazione selettiva delle sole risorse abilitate (`Deployment`/`StatefulSet`, `Service`, `ServiceAccount`, `Ingress`, `NetworkPolicy`, `HPA`, `PDB`, `ServiceMonitor`/`PrometheusRule` con avvisi CRD, `NOTES.txt`, `tests/`), `values.schema.json` e `values-<ambiente>.yaml` modificabili in Monaco.
  - Validazione offline (`secrets::scan`, JSON Schema, `helm::analyze`) e CLI opzionale (`helm lint`, `helm template` in directory isolata con rilevamento e note operative Helm 3 e Helm 4), ispezione read-only di repository/OCI (`search repo`, `show chart`, `show values`) e comandi di ciclo di vita (`install`, `upgrade`, `dry-run`, `diff`, `status`, `history`, `rollback`, `uninstall` in Bash e PowerShell) **esclusivamente generati**.
- **Troubleshooting Docker** (WP-5.6, §14.10): 5 nuovi runbook universali nel pack `docker` (`UNI-DOCKER-001..005`, copertura di tutti i 17 scenari di guasto di §14.10 con alberi decisionali interattivi e fonti ufficiali) e 4 comandi read-only (`docker-build-check`, `docker-image-inspect`, `docker-image-history`, `docker-port-events`).
- Report di verifica `docs/VERIFICATION-M5.md` e ADR `AD-027`; audit automatico contrasto WCAG 2.2 AA esteso a tutte le 21 aree in Light e Dark mode.

## [2.4.0] - 2026-12-17

### Aggiunto
- **Technology Pack Foundation unificata** (Stratum 3.0 M3, WP-3.1..WP-3.6, AD-025): schema dichiarativo `pack.yaml` (`apiVersion: stratum.io/v1`, `kind: TechnologyPack`) con distinzione esplicita tra `packVersion`, `schemaVersion`, `minStratumVersion`, `contentVersion`, `validationStatus` e `supportedVersions` (mai inventate); caricatore unico `src-tauri/src/packs.rs` su `content/packs/<id>/` (estensione di AD-020) con override locale da `<workspace>/packs/<id>/`.
- **Migrazione completa dei contenuti integrati in 12 Technology Pack** (WP-3.2): `kubernetes`, `docker`, `helm`, `postgresql`, `mongodb`, `aws`, `terraform`, `rabbitmq`, `redis`, `linux`, `rancher`, `core-platform`, preservando integralmente tutti i 259 identificativi preesistenti (99 componenti, 59 comandi, 18 runbook universali, 77 documenti Academy/glossario, 4 template, 2 laboratori) verificati da test automatico di non regressione.
- **Technology Catalog e lifecycle per workspace** (WP-3.3): ricerca, filtro per categoria e stato (`Tutti / Attivi / Disponibili / Locali`), attivazione/disattivazione salvata in `stratum.yaml` (`packs: [...]`) con controllo compatibilità e dipendenze, preservazione automatica di personalizzazioni e architetture esistenti alla disattivazione, esportazione `.zip` con checksum `SHA-256`, importazione da cartella o `.zip` e rollback da snapshot in `.stratum/pack-history/<id>/`.
- **Technology Dashboard con evidenze reali** (WP-3.4): copertura del pack con denominatore dichiarato (`X / 8 dimensioni coperte`), versioni rilevate nel progetto, asset, architetture, runbook, rischi, strategie di backup con ultimo esito restore test, SLO e override locali calcolati direttamente dall'indice SQLite del workspace.
- **Keycloak Technology Pack modello end-to-end** (WP-3.5): pack opzionale attivabile dal catalogo con 12 componenti architetturali (`Identity & Access`), 10 comandi `kc.sh`/`kcadm.sh`/OIDC/JWKS/health/metrics senza segreti, percorso Academy `track-keycloak` (6 lezioni), 28 termini di glossario (incl. note per versione su Standard Token Exchange V2 in Keycloak 26.2+ vs Legacy V1), 10 runbook/incidenti universali (`UNI-KC-001..010`, incl. Backup/DR con distinzione esplicita dal realm export e Observability) e 2 template (`keycloak-docker` build-time vs runtime ottimizzato + `keycloak-k8s` con probe management 9000 e NetworkPolicy).
- **Technology Pack Builder e sicurezza dichiarativa** (WP-3.6, §6.8, §32.5): wizard guidato per creare pack locali sempre marcati `draft` (bozza) senza fonti inventate; validazione stretta anti path-traversal, anti symlink/junction, anti zip-bomb, blocco file eseguibili/script e segreti in chiaro (`secrets::scan`), URL `https://` e verifica SHA-256.
- Report di verifica `docs/VERIFICATION-v2.4.0.md` e ADR `AD-025`.
- **Gruppi e contenitori sul canvas** (Stratum 3.0 M1.1, WP-1.7): Cloud, Region, Zona, VPC, Subnet, Cluster, Node group, Worker node, Namespace e Security boundary, annidabili secondo regole di compatibilità (un Cluster sta in un Cloud, non il contrario). *Aggiungi gruppo* racchiude la selezione; trascinare un elemento dentro o fuori da un riquadro ne cambia l'appartenenza; la freccia del titolo comprime il gruppo e riassume le relazioni verso l'esterno («N relazioni»); *Layout automatico* dispone i gruppi con ELK gerarchico; *Simula guasto del gruppo* calcola il blast radius di tutto il contenuto. I gruppi sono validati in Rust (tipo, genitore compatibile, nessun ciclo, profondità ≤ 8), esportati in SVG/PNG e confrontati nel diff semantico (spostare o comprimere è layout, cambiare appartenenza è una modifica).
- **Relazioni semantiche estese e legenda** (WP-1.8): 12 nuovi tipi (*Controlla*, *Schedulato su*, *Legge da*, *Scrive su*, *Pubblica su*, *Consuma da*, *Autorizzazione*, *Invia telemetria*, *Invia log*, *Ripristina da*, *Failover verso*, *Si fida di*) con regole esplicite di propagazione del guasto; campi *Ambiente*, *Provenienza* (dichiarata, importata, rilevata, verificata) e *Nota* sulla relazione; legenda nel canvas con i tipi presenti e livelli nascondibili senza modificare il modello; modello *Workload Kubernetes* (Deployment → ReplicaSet → Pod, Service → EndpointSlice → Pod, Pod → Worker node, nel Namespace); componenti di palette *ReplicaSet* ed *EndpointSlice*.
- **Command Palette** (WP-1.9): `Ctrl+K` cerca insieme documenti e azioni (vai a una sezione, crea procedura/termine/asset/rischio/ADR, importa, backup, tema), con ricerca fuzzy sulle azioni, recenti a query vuota, filtri per tipo e acronimi/sinonimi nella ricerca full-text (`k8s` ↔ Kubernetes, `pg` ↔ PostgreSQL, `DR` ↔ disaster recovery…).
- **Avanzamento dell'Academy salvato nel workspace** (Stratum 3.0 M4, WP-4.1 parziale): ogni lezione ha uno stato *Non iniziata / In corso / Completata / Validata in pratica / Da rivedere* in `learning/progress.json` (incluso nei backup, mai nei contenuti integrati); percorsi con conteggio e barra di avanzamento. *Validata in pratica* richiede un report di Validation Lab o di test di restore presente nel workspace, verificato dal backend; se il report viene eliminato la lezione torna *Da rivedere*.

### Corretto
- `Ctrl+Z`/`Ctrl+Y` nell'editor architettura funzionano anche dopo un clic sullo sfondo del canvas.
- **Technology Pack — esito di una revisione di M3**: l'importazione dice «integrità verificata» solo se il pacchetto contiene un checksum che coincide (prima lo diceva sempre); un file di checksum senza hash viene rifiutato; la cronologia di rollback passa da `.stratum/pack-history/` a `packs/.history/`, così è inclusa nei backup del workspace; il registro dei pack è memorizzato e ricostruito solo quando cambiano i pack o la lista dei pack attivi (prima veniva riletto e ricalcolato a ogni chiamata); le architetture non convalidano più contro i componenti di un pack personalizzato disattivato; l'esportazione elimina il file temporaneo se fallisce; SHA-256 testato anche su vettori che attraversano il confine di padding.

## [2.3.0] - 2026-12-17

### Aggiunto
- **Configuration Workbench modificabile con Monaco** (Stratum 3.0 M2, WP-2.1): anteprima modificabile prima del salvataggio con tab per file, indicatore modifiche non salvate (`●`), aggiunta file (`+ File`), rinomina, esclusione, ripristino del generato e confronto affiancato (`DiffEditor.tsx`); supporto Monaco esteso a YAML, JSON, Dockerfile, HCL, Markdown, Shell, PowerShell, SQL, XML e INI/TOML.
- **Salvataggio vincolato da hash validato**: la validazione gira sul contenuto effettivamente modificato e restituisce `validated_hash` (SHA-256), riverificato lato Rust in `workbench_write` prima di scrivere su disco.
- **Gestione conflitti a tre versioni (BASE / LOCAL / GENERATED)** (WP-2.2): snapshot BASE persistiti in `.stratum/generated-base/`, merge testuale a 3 vie sicuro anche per template Go di Helm non renderizzati (intestazione `# stratum-hash:` gestita separatamente senza falsi conflitti), azioni *Accetta locale*, *Accetta generato* e *Applica merge 3-vie* con diff affiancato Monaco.
- **Validazione multilivello L1–L5** (WP-2.3): sintassi (YAML/JSON/Helm/Dockerfile), schema, semantica estesa (verifica `targetPort` contro `containerPort`, riferimenti ConfigMap/Secret/PVC, sintassi quantità risorse Kubernetes), tool CLI ufficiali su richiesta in directory temporanea isolata (`helm lint`, `helm template`, `kubectl --dry-run=client`, `docker compose config`, più `kubectl --dry-run=server` solo con contesto esplicito) e policy/segreti; ogni controllo riporta *Passato / Avviso / Errore / Non eseguito*.
- **Layout di progetto e Layout Designer** (WP-2.4): profili `legacy` (predefinito per i workspace esistenti), `simple`, `helm`, `kustomize`, `gitops`, `terraform`, `monorepo` e `custom` con variabili (`${project}`, `${application}`, `${technology}`, `${environment}`, `${namespace}`, `${architecture}`, `${release}`), template personalizzati salvati in `stratum-layouts.json` e validazione rigorosa dei percorsi in Rust.
- **Source of Truth, divergenze, cartelle esterne e Git in sola lettura** (WP-2.5, WP-2.6): analisi provenienza e divergenze modello ↔ disco (*Mantieni architettura*, *Mantieni configurazione*, *Riconcilia*, *Importa modifiche supportate*), esportazione verso cartelle/repository esterni autorizzati e ispezione Git in sola lettura (branch, file modificati, diff, ultimi 10 commit, messaggio commit suggerito; nessun commit/push automatico).
- Report di verifica `docs/VERIFICATION-v2.3.0.md` e ADR `AD-024`.

## [2.2.0] - 2026-12-17

### Aggiunto
- **Nodi del canvas leggibili, ridimensionabili e con badge da evidenze reali** (Stratum 3.0 M1): nodo custom con tipo, icona operativa (`lucide-react`), nome dominante, tecnologia e versione, proprietà principali, badge di review/monitoraggio/rischi/SLO alimentati solo da dati reali del workspace, densità *Compatta / Standard / Dettagliata* e ridimensionamento persistito (`width`/`height`, ignorato dal diff semantico).
- **Editing diretto completo sul canvas**: rinomina inline (doppio clic sul nome, `F2`, menu), doppio clic altrove per proprietà, `Canc` elimina uno o più nodi selezionati, `Ctrl+C`/`Ctrl+V`/`Ctrl+D` copiano e duplicano, selezione multipla (`Ctrl`/`Shift`+clic o `Shift`+trascina) con barra di allineamento (sinistra/centro/destra/alto/mezzo/basso) e distribuzione orizzontale/verticale, drag-and-drop dalla palette, snap alla griglia 20 px, ricerca nel diagramma (`Invio` centra i risultati), *Centra* e *Adatta vista*. Ogni azione è un passo di Annulla/Ripeti.
- **Menu contestuali completi per nodi e relazioni**: sul nodo aggiunti *Collega componente*, *Centra nel diagramma*, *Mostra blast radius*; sulla relazione aggiunti *Modifica protocollo*, *Modifica porta*, *Mostra dipendenza* e *Analizza blast radius*.
- **Navigazione raggruppata e personalizzazione dell'interfaccia**: 6 gruppi comprimibili con stato persistito, *Preferiti* fissabili, nascondi/mostra sezioni, *Recenti*, scala testo (*Piccolo / Normale / Grande*), *Modalità compatta*, breadcrumb di dominio e pannelli laterali ridimensionabili da mouse e tastiera (`ResizeHandle`).
- **Design system semantico e accessibilità WCAG 2.2 AA**: token CSS `--st-*` condivisi tra interfaccia e canvas in tema chiaro e scuro, focus visibile globale (`:focus-visible`), `prefers-reduced-motion` globale, componenti comuni (`Breadcrumb`, `EmptyState`, `LoadingState`, `ErrorState`, `ResizeHandle`), audit automatico del contrasto su tutte le 18 aree in entrambi i temi e verifica zoom 125%/150%.
- Piano di sviluppo 3.0 in milestone eseguibili (`docs/STRATUM-3.0-MILESTONES.md`) e report di verifica `docs/VERIFICATION-v2.2.0.md`.
- `npm run test:desktop -- -Spec <file>` esegue un solo spec desktop; `-NoBuild` riusa il binario.

### Corretto
- **Nomi dei nodi invisibili in modalità scura** e contrasto testi attenuati/pulsanti distruttivi in tema chiaro e scuro: tutti i colori principali passano il controllo WCAG 2.2 AA (≥ 4,5:1).
- Il secondo clic di un doppio clic su un nodo poteva finire sullo sfondo: i nodi conservano le dimensioni misurate tra un render e l'altro.

## [2.1.0] - 2026-12-17

### Aggiunto
- **Academy e glossario integrati** in ogni workspace, anche senza contenuti iniziali: nuovo percorso *00 · Percorso del Production Engineer* in 20 moduli (mandato, onboarding, stakeholder, censimento, assessment, AS-IS, TO-BE, governance Kubernetes, IaC, CI/CD, backup e DR, SRE, incident management, sicurezza, observability, technical product ownership, ADR, prioritizzazione, roadmap, simulazioni), ciascuno con obiettivi, concetti, scenario, esercitazione, laboratorio, errori comuni, trade-off, checklist, deliverable, runbook, glossario e autovalutazione.
- **Glossario a 31 termini** con esempio, rilevanza operativa, collegamenti e fonti.
- **Editing delle relazioni sul canvas** di Architecture Studio: clic per selezionare (freccia evidenziata), doppio clic per modificare, menu contestuale con *Modifica relazione*, *Inverti direzione ⇄*, *Cambia tipo*, *Cambia origine*, *Cambia destinazione*, *Elimina relazione*; `Canc` elimina; trascinare un'estremità riconnette la freccia. Ogni azione è un passo di Annulla/Ripeti.
- Tipi di relazione **Contenimento** e **Gestione**, con descrizione del verso nel pannello; *Dipendenza* diventa *Dipendenza funzionale*.

### Modificato
- La gestione non propaga i guasti nel blast radius; contenimento e gestione non generano variabili d'ambiente né NetworkPolicy.
- La casella della schermata iniziale diventa *Includi runbook di esempio*.

## [2.0.0] - 2026-12-16

### Aggiunto
- **5 progetti dimostrativi preinstallati** nella schermata iniziale (`E-Commerce su Kubernetes/EKS`, `Pagamenti Core & Disaster Recovery`, `Modernizzazione Monolite → Microservizi`, `Piattaforma SRE & Observability`, `Pipeline Event-Driven`), ciascuno con documenti coerenti e verificati su tutte le aree.
- **Academy estesa e Glossario**: tutti i 12 percorsi includono ora lezioni pratiche (13 lezioni totali) con anti-pattern, fonti ufficiali e autovalutazione; glossario ampliato a 8 termini operativi chiave.
- **Dark Mode**: selettore `Chiaro` / `Scuro` / `Sistema` nella barra laterale e nella schermata iniziale, persistito in `localStorage` e sincronizzato con Monaco Editor e React Flow.
- **Environment Doctor completo**: vista dedicata per verificare in sola lettura 8 strumenti CLI (`docker`, `docker compose`, `kind`, `kubectl`, `helm`, `terraform`, `aws`, `git`), stato/risorse del demone Docker e cache locale delle 5 immagini dei laboratori.
- **Connettori Live Discovery Prometheus e Grafana** (sola lettura, auditati, credenziali nel portachiavi): lettura di target, regole e alert firing su Prometheus; health, datasource (senza segreti), dashboard e alert su Grafana, con import nell'inventario.
- **Import da Markdown (`.md`), Word (`.docx`) e PDF (`.pdf`) con template scaricabili**: procedure, asset, rischi e termini di glossario possono essere importati anche da file `.md`, `.docx` e `.pdf` (via estrazione testo in-process) oltre a YAML/JSON/CSV; finestra dedicata con download dei template ufficiali in `.md`, `.docx`, `.pdf`, `.yaml` e `.csv` completi di istruzioni e voce d'esempio per ciascuna tipologia.

## [1.7.0] - 2026-12-16

### Aggiunto
- **Migration Studio** (`migration_plan`, `MIG-NNN` in `migrations/`): strategie di migrazione, fasi di cutover con durata, verifica e rollback, abort trigger e checklist Go/No-Go aggiornabili dal vivo; valutazione di prontezza incrociata con Validation Lab, backup verificati e rischi critici.
- **Observability Studio** (`slo`, `SLO-NNN` in `observability/`): error budget, politiche multi-window burn-rate (14.4×, 6×, 1×), copertura Golden Signals per asset dell'inventario e generazione deterministica senza segreti di Prometheus Alert Rules e snippet OpenTelemetry Collector.
- **Production Readiness Review** (`readiness_review`, `PRR-NNN` in `readiness/`, tab in *Product Governance*): checklist sui 6 pilastri affiancata alle evidenze reali del workspace, deroghe con motivazione obbligatoria e verdetto deterministico (`approved`, `conditional`, `blocked`).
- **Export Builder & Document Bundle sanitizzato**: selezione multi-area con profili (*Technical Handbook*, *Executive Summary*, *Audit & Compliance*, manuale), riordino capitoli, sanitizzazione (`none`, `standard`, `strict`) con report delle redazioni (segreti, IP, host interni, email, account AWS, percorsi locali), export **Word (.docx)** OOXML in-process, PDF A4, HTML offline, Markdown e archivio **Document Bundle (.zip)** con `manifest.json`, hash e diagrammi SVG. Formato `.docx` aggiunto anche a *Runbook Studio → Esporta…*.

## [1.6.0] - 2026-12-16

### Aggiunto
- Architecture Validation Lab (tab *Validation Lab* in Architecture Studio): avvia una vista salvata, o una proposta TO-BE e la sua baseline AS-IS, come progetto Docker Compose isolato su rete `internal: true` (unico punto esposto: `edge` su `127.0.0.1`). Le applicazioni sono sostituite da un servizio di prova (`node:24-alpine`, `read_only`, `no-new-privileges`) che verifica le dipendenze modellate; database e broker usano le immagini ufficiali vuote.
- Cinque scenari di fault injection del catalogo: crash di un'istanza, perdita di un'istanza, indisponibilità di una dipendenza, perdita di connettività (su container e rete reali) e latenza aggiunta (simulata nel sostituto), con durata e soglie configurabili.
- Misurazione esterna in tre fasi (riferimento, guasto, recupero): disponibilità, error rate, interruzione più lunga, tempo di recupero, latenza p50/p95, throughput durante il guasto, CPU e memoria del progetto (`docker stats`). Confronto AS-IS/TO-BE sequenziale sullo stesso scenario ed elemento.
- Report di validazione `VLR-…` (`validation_report`, cartella `validation-reports/`) generati dal laboratorio, non modificabili, con criteri richiesti/osservati, log dei comandi (audit `vlab`), limiti di livello 4 e stato *obsoleto* se una vista cambia dopo l'esecuzione.

## [1.5.0] - 2026-12-16

### Aggiunto
- Configuration Studio: manifest Kubernetes (Namespace, NetworkPolicy default-deny e per applicazione, Deployment o CronJob, Service, probe, PodDisruptionBudget, Ingress), chart Helm con values e Docker Compose generati in modo deterministico da una vista. Credenziali solo come secretKeyRef o variabili obbligatorie; valori ipotizzati e prerequisiti elencati nell'anteprima e nel README generato.
- Validazione statica dell'anteprima: lint Kubernetes, render Helm in-process, nuovo lint Compose; `docker compose config` a richiesta. I file Compose sono riconosciuti anche in Infrastructure Studio.
- Conflitti con le modifiche manuali: ogni file generato porta l'hash del contenuto; un file cambiato a mano non viene sovrascritto senza una scelta esplicita.
- Import in viste AS-IS da Docker Compose, YAML Kubernetes, chart Helm e Terraform plan JSON, con provenienza e relazioni solo da riferimenti espliciti. Le fonti non vengono copiate nel workspace; valori di variabili, Secret e attributi sensibili non vengono letti.

## [1.4.0] - 2026-12-15

### Aggiunto
- Backup & DR Studio: strategie di backup PostgreSQL e MongoDB (dump logico, PITR, snapshot gestito, mongodump con oplog, snapshot di filesystem, backup gestito) con obiettivi, frequenza, retention, protezione, volumi e costi. Valutazione con RPO di progetto, storage stimato, regola 3-2-1 e rilievi; confronto affiancato.
- Backup Validation Lab: backup e restore reali su container Docker isolati dalla rete (pg_dump, pg_basebackup + WAL con recovery a un istante, mongodump --oplog), dati sintetici da 1 000 a 1 000 000 righe, verifiche di conteggi, checksum, integrità referenziale, indici, permessi e test funzionale, RPO e RTO misurati da timestamp. Container e volumi rimossi alla fine; comandi nell'audit.
- Report di validazione `BVR-…` generati dal laboratorio, non modificabili, con versioni, risorse, limiti e prossima verifica. Una modifica alla strategia rende la verifica obsoleta.
- Campo sì/no nell'editor.

## [1.3.0] - 2026-12-15

### Aggiunto
- Runbook Studio: libreria universale inclusa nell'app e consultabile offline, 18 runbook in 8 domini (Kubernetes, Helm, PostgreSQL, MongoDB, RabbitMQ, AWS, Linux, incident). Ogni runbook ha versioni supportate, permessi, checklist, procedura, interpretazione, errori frequenti, verifiche finali, rollback, escalation e fonti ufficiali. Stato: bozza, non ancora verificati in laboratorio.
- Alberi decisionali interattivi (4 nella libreria): una domanda alla volta, note sul risultato, ritorno indietro, percorso copiabile in Markdown, comando suggerito con apertura di Command Studio. Validati: niente cicli, passi tutti raggiungibili, comandi esistenti nel catalogo.
- Tipologie di runbook (universale, progetto, componente, incidente) e stati di approvazione (bozza, in revisione, approvato, validato, obsoleto, archiviato) con regole: approvato richiede un revisore, validato la data dell'ultimo test, componente almeno un asset.
- Copia di un runbook universale nel workspace come runbook di progetto in bozza, con `derived_from`.
- Export Markdown e HTML offline (file unico, nessuno script né risorsa esterna, markup dei documenti neutralizzato). Il PDF include anche alberi decisionali, versioni supportate, permessi e stato di approvazione; la copertina riporta la versione di Stratum.

### Modificato
- L'export rispetta l'ordine delle procedure ricevuto invece di riordinarle per id.
- Il pulsante «Esporta PDF…» diventa «Esporta…».

## [1.2.0] - 2026-12-15

### Aggiunto
- Architecture Studio: palette dichiarativa di 99 componenti (infrastruttura, Kubernetes, applicazioni, dati e messaging, piattaforma, osservabilità e sicurezza) con proprietà tipizzate e validate.
- Relazioni tipizzate: tipo, protocollo, porta, autenticazione, cifratura, criticità.
- Blast radius di un elemento, in elenco e sul canvas.
- Snapshot AS-IS immutabili; alternative TO-BE con stato; promozione a nuova AS-IS solo con implementazione, verifica e ADR accettato.
- Confronto con rischi introdotti e mitigati e overlay delle differenze sul diagramma.
- Review: collegamenti non cifrati, elementi senza monitoraggio (quando il monitoraggio è modellato).
- Editor: palette con ricerca, annulla/ripeti, minimappa. Export SVG e PNG del diagramma salvato.
- Da un elemento del diagramma, apertura di Command Studio con asset o tecnologie del componente.

### Modificato
- Il confronto restituisce differenze e rischi; le etichette «Crea proposta TO-BE» e «Confronto AS-IS / TO-BE» diventano «Crea alternativa TO-BE» e «Confronto con la baseline».

## [1.1.0] - 2026-12-15

### Aggiunto
- Command Studio: catalogo dichiarativo di 59 comandi (Kubernetes, Helm, PostgreSQL, MongoDB, RabbitMQ, AWS, Docker, Redis, Terraform) con scopo, rischio a quattro livelli, privilegi, output atteso, errori, rollback e riferimenti ufficiali.
- Parametri dei comandi dai fatti dell'asset, con origine visibile e modificabili senza toccare l'inventario.
- Export dei comandi in Bash, PowerShell e Markdown, con destinazione dichiarata, arresto sui parametri mancanti e conferma prima delle modifiche. Nessuna esecuzione.
- Export runbook PDF A4 2-up (due A5 per foglio in ordine di lettura).
- Assessment e piano: `docs/CURRENT_STATE.md`, `TARGET_ARCHITECTURE.md`, `IMPLEMENTATION_ROADMAP.md`, `ARCHITECTURE_DECISIONS.md`, `FEATURE_MATRIX.md`.

## [1.0.0] - 2026-12-15

### Aggiunto
- Backup del workspace in `.zip` con manifest e checksum per file; esclusi indice, `.git/`, Terraform state, plan, tfvars, `.terraform/`, `.env`, temporanei e link.
- Ripristino da backup in una cartella vuota, con controllo di percorsi, file dichiarati e checksum; nessun residuo se fallisce.
- `crash.log` locale per i panic (ora, versione, punto, messaggio).
- Installer Windows NSIS per utente (senza amministratore) e MSI; metadati del pacchetto.
- CI GitHub Actions su Windows, macOS e Linux (test, clippy, build, `npm audit`, `cargo audit`) e pipeline di release con firma opzionale.
- Guida d'uso, politica di sicurezza, procedura di rilascio.

### Modificato
- CSP: `script-src 'self'`, `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`, `frame-ancestors 'none'`, worker e font espliciti.
- Profilo release con LTO, una unità di codegen e simboli rimossi.
- La barra laterale non mostra più la roadmap: tutte le aree previste sono disponibili.

## [0.9.0] - 2026-12-14
- Connettori in sola lettura PostgreSQL, MongoDB, RabbitMQ, Rancher e AWS (EKS, RDS, VPC) con rilievi e import nell'inventario.
- Launcher `stratum.cmd`.

## [0.8.0]
- Live Discovery Kubernetes e SonarQube, credenziali nel portachiavi, Quality & Reliability.

## [0.7.0]
- Engineering Lab su kind: HTTP 503 e OOMKilled con diagnosi guidata e test.

## [0.6.0]
- Product Governance: backlog con RICE/WSJF/pesata, debito tecnico, RACI, onboarding 90 giorni, report.

## [0.5.0]
- Infrastructure Studio: editor Kubernetes, Helm, Terraform, Fleet; template EKS e Rancher; blocco dei segreti.

## [0.4.0]
- Architecture Studio: canvas C4, AS-IS/TO-BE, confronto, ADR, review engine.

## [0.3.0]
- Asset Inventory: censimento, ownership, dipendenze, rischi, import/export.

## [0.2.0]
- Runbook Studio: editor, versioni, export PDF A5, booklet A4, A4.

## [0.1.0]
- Foundation: workspace, indice SQLite/FTS5, Academy, Runbook, ricerca, import.
