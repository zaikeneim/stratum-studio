# Stratum Studio

Engineering & Product Operations: workstation local-first per Technical Product Owner e Production Engineer.
Specifica: [docs/SPEC.md](docs/SPEC.md).

Stato: **v2.0 Release Completa**. Piano verso la nuova specifica: [docs/IMPLEMENTATION_ROADMAP.md](docs/IMPLEMENTATION_ROADMAP.md), stato: [docs/FEATURE_MATRIX.md](docs/FEATURE_MATRIX.md).

- v0.1: workspace su cartella Git, indice SQLite/FTS5, Academy, glossario, Runbook, ricerca globale, import di procedure da YAML/JSON.
- v0.2: editor di procedure e termini con validazione dal vivo, versioni con storico, export PDF A5, booklet A4 e A4 (Typst incorporato, offline).
- v0.3: inventario asset con ownership, evidenze e dipendenze navigabili (impatto transitivo), registro rischi con matrice 5×5, editor a schema per tutti i tipi, import CSV/YAML/JSON e export CSV.
- v0.4: canvas C4 con React Flow e layout ELK, viste AS-IS/TO-BE, confronto semantico, ADR collegati ad architetture e asset, review contestuale nel backend. Tutto nei file del workspace; nessun comando sull'infrastruttura.
- v0.5: editor Monaco per manifest Kubernetes, chart Helm, moduli Terraform e bundle Fleet in `infrastructure/`; lint e render Helm locali, grafo delle dipendenze Terraform, template EKS e Rancher, blocco dei segreti in chiaro. Nessun binario esterno.
- v0.6: backlog funzionale e infrastrutturale con priorità RICE, WSJF e pesata (formula sempre visibile, escalation in cima), roadmap, registro del debito tecnico, matrici RACI, piano dei primi 90 giorni e report periodico in Markdown per management e team tecnici.
- v0.7: laboratori su kind locale (HTTP 503, OOMKilled) con fasi, diagnosi guidata dal runbook, verifica della correzione e test automatico; cluster e kubeconfig dedicati, audit dei comandi nel workspace.
- v0.8: Live Discovery in sola lettura da Kubernetes (contesti del tuo kubeconfig) e SonarQube (token nel portachiavi), import sanitizzato nell'inventario con evidenza rilevata, vista Quality & Reliability per asset.
- v0.9: connettori in sola lettura per PostgreSQL, MongoDB, RabbitMQ, Rancher e AWS (EKS, RDS, VPC tramite la tua AWS CLI), con rilievi di affidabilità e import generico nell'inventario.
- v2.0: 5 progetti dimostrativi preinstallati, Academy estesa su tutti i 12 percorsi (13 lezioni) e glossario esteso (8 termini), Dark Mode (`Chiaro` / `Scuro` / `Sistema`, sincronizzato con Monaco e React Flow), Environment Doctor completo (8 CLI, Docker, cache immagini), connettori read-only Prometheus e Grafana, **import di procedure, inventario, rischi e glossario anche da Markdown (`.md`), Word (`.docx`) e PDF (`.pdf`) con template scaricabili per ogni tipologia**.
- v1.7: Migration Studio (`MIG-NNN`, fasi/rollback/Go-No-Go e incrocio evidenze), Observability Studio (`SLO-NNN`, error budget, burn-rate multi-finestra, copertura Golden Signals, snippet Prometheus/OTel), Production Readiness Review (`PRR-NNN` in Product Governance), Export Builder multi-area con **DOCX** offline e **Document Bundle (.zip) sanitizzato** con manifest e hash.
- v1.6: Architecture Validation Lab: avvio della vista salvata su Docker Compose isolato, 5 scenari di fault injection (crash, perdita istanza, dipendenza giù, partizione di rete, latenza simulata), confronto AS-IS/TO-BE con metriche misurate, report `VLR-…` immutabili con rilevazione di obsolescenza.
- v1.5: Configuration Studio: manifest Kubernetes, chart Helm e Docker Compose generati dal modello senza segreti, con validazione statica e conflitti con le modifiche manuali; import di Compose, YAML Kubernetes, chart Helm e Terraform plan JSON in viste AS-IS.
- v1.4: Backup & DR Studio con strategie PostgreSQL e MongoDB, confronto e Backup Validation Lab: backup e restore reali su container Docker isolati, RPO/RTO misurati e report.
- v1.3: libreria universale di 18 runbook inclusa nell'app (Kubernetes, Helm, PostgreSQL, MongoDB, RabbitMQ, AWS, Linux, incident; in bozza), alberi decisionali interattivi, tipologie e stati di approvazione, copia nel workspace, export Markdown e HTML offline.
- v1.2: palette di 99 componenti con proprietà tipizzate, relazioni tipizzate, blast radius, snapshot immutabili e alternative TO-BE con promozione controllata, rischi introdotti/mitigati nel confronto, annulla/ripeti, minimappa, export SVG/PNG.
- v1.1: Command Studio, 59 comandi operativi per 9 tecnologie con parametri dall'inventario, rischio a 4 livelli ed export Bash/PowerShell/Markdown (mai eseguiti); export runbook A4 2-up.
- v1.0: backup e ripristino del workspace senza state, segreti né indice; CSP più stretta e crash log locale; installer Windows per utente; CI e release su Windows, macOS e Linux.

Guida d'uso: [docs/GUIDE.md](docs/GUIDE.md). Novità: [CHANGELOG.md](CHANGELOG.md). Sicurezza: [SECURITY.md](SECURITY.md). Rilascio: [docs/RELEASE.md](docs/RELEASE.md).

## Requisiti di sviluppo

- Node.js 20+
- Rust stable (`rustup`) con `~/.cargo/bin` nel PATH
- Windows: Visual Studio Build Tools con workload C++ e WebView2 (già presente su Windows 11)

## Comandi

```
stratum                  # Windows: avvia l'app (build release se presente, altrimenti sviluppo)
stratum dev              # app in sviluppo con ricarica a caldo (= npm start)
stratum build            # build release e installer, poi avvio
npm install
npm run tauri dev        # app desktop in sviluppo
npm test                 # test frontend (Vitest)
cd src-tauri && cargo test   # test backend
npm run tauri build      # installer per l'OS corrente
npm run test:desktop     # Windows: build debug e Playwright sull'app Tauri reale
```

## Struttura

```
docs/SPEC.md              specifica e criteri di accettazione
content/starter/          contenuti iniziali copiati nei nuovi workspace
content/templates/        template di Infrastructure Studio (__NAME__ = nome scelto)
examples/                 file di esempio per l'import (procedure, inventario CSV, rischi)
src/                      frontend React + TypeScript
src-tauri/src/            backend Rust
  doc.rs                  formato documento e validazione
  index.rs                indice SQLite + FTS5
  workspace.rs            creazione, apertura, scansione del workspace
  import.rs               import YAML/JSON/CSV, export CSV dell'inventario
  edit.rs                 creazione e modifica, versioni, scrittura sicura
  architecture.rs         validazione C4, confronto e review contestuale
  infra.rs                file di infrastructure/: percorsi, file vietati, salvataggio, template
  k8s.rs / helm.rs        lint Kubernetes e Fleet, render Helm locale
  terraform.rs            inventario HCL, dipendenze, regole
  secrets.rs              rilevamento di segreti in chiaro
  export.rs               export PDF via Typst, imposizione booklet
  lib.rs                  comandi Tauri
```

Anteprima dei PDF senza avviare l'app:

```
cd src-tauri
$env:STRATUM_EXPORT_DIR = "C:\percorso\cartella"; cargo test --lib write_samples -- --ignored
```

## Import del Pocket Runbook e documenti

Procedure, asset, rischi e termini di glossario si importano da **Markdown (`.md`)**, **Word (`.docx`)**, **PDF (`.pdf`)**, **YAML**, **JSON** e **CSV** tramite la finestra *Importa documenti & Template* (accessibile da *Importa procedure…*, *Runbook Studio*, *Asset Inventory*, *Registro rischi* e *Glossario*). Per ogni tipologia sono scaricabili template pronti in `.md`, `.docx`, `.pdf`, `.yaml` e `.csv` con istruzioni di compilazione, regole dei campi ed esempio valido (`=== STRATUM ENTRY ===`). Restano disponibili anche i file di esempio in `examples/procedures.sample.yaml`.

## Inventario

*Asset Inventory → Importa / Template…* e *Registro rischi → Importa…* accettano `.md`, `.docx`, `.pdf`, `.csv`, `.yaml`, `.yml` e `.json` secondo il template scaricabile per ciascuna tipologia (oltre a `examples/inventory.sample.csv` e `examples/risks.sample.yaml`). *Esporta CSV…* produce lo stesso formato tabellare, reimportabile. L'import non sovrascrive mai file esistenti e scarta chiavi segrete.

## Architecture Studio

*Crea demo* apre una bozza con dati dichiaratamente inventati. Salvarla, eseguire *Review contestuale*, poi *Crea proposta TO-BE* per progettare alternative e confrontarle. *Nuova architettura* parte da una vista vuota. Si possono usare trascinamento e maniglie oppure i moduli per elementi e relazioni. Le viste C4 rappresentano contesto, container applicativi e componenti; il tipo Container non indica Docker.

Dal dettaglio di un elemento si apre l'asset collegato. I fatti dichiarati nella vista sostituiscono quelli dell'inventario solo per la review del progetto. La review segnala rischi e lacune documentali; non controlla sistemi reali e non certifica l'affidabilità. Le decisioni si registrano in *Decisioni (ADR)* con contesto, alternative e conseguenze. I file `architecture/*.md` e `decisions/*.md` seguono le stesse protezioni contro conflitti delle procedure.

Il confronto usa gli id degli elementi: non cambiarli per rappresentare lo stesso componente. Posizioni e ordine delle liste non producono differenze. Git resta lo strumento per la storia completa dei file.

## Infrastructure Studio

I file stanno in `infrastructure/` come sorgenti normali: Stratum li apre, li analizza e li salva, ma kubectl, helm, terraform e Git li usano così come sono. *Da template…* crea un servizio Kubernetes, un chart Helm, un modulo EKS o un bundle Fleet già puliti per l'analisi; i valori dimostrativi (immagini, host, bucket, CIDR) vanno sostituiti. Il template EKS usa `terraform-aws-modules/eks ~> 21.0` e `vpc ~> 6.0`: verificarne gli input sulla documentazione della versione scelta prima di un `terraform plan`.

L'analisi è statica e gira dentro l'app: nessun cluster, nessun cloud, nessun comando. Il render Helm usa release `release-name`, namespace `default` e Kubernetes 1.33; `lookup` restituisce vuoto come in `helm template`. State, plan, `*.tfvars`, `.env`, kubeconfig e chiavi non vengono aperti e sono segnalati se presenti; un valore segreto scritto in chiaro blocca il salvataggio (usare `existingSecret`, riferimenti a Secret Manager o variabili).

## Product Governance

*Backlog → + Nuovo item* registra lavoro funzionale, debito, affidabilità, sicurezza. Le valutazioni (pesata 1–10, RICE, WSJF) sono facoltative e il calcolo si vede mentre si compilano. Un'escalation (incidente, obbligo normativo, vulnerabilità) richiede un motivo e precede qualsiasi punteggio. Collegare asset e rischi mostra la criticità operativa accanto alla priorità. *Roadmap* raggruppa gli item aperti per orizzonte; *Debito tecnico* elenca gli item di tipo debito con il costo del rinvio.

*RACI* verifica che ogni attività abbia chi esegue e un solo responsabile del risultato. *Onboarding 90 giorni* crea un piano dai deliverable del ruolo con le domande da porre agli interlocutori; le attività si spuntano dalla vista. *Report* genera il riepilogo del periodo dai file del workspace e lo salva in Markdown, di default in `reports/` (file non indicizzati).

## Engineering Lab

Richiede Docker (Docker Desktop su Windows/macOS), [kind](https://kind.sigs.k8s.io) e kubectl nel PATH. Senza, l'area spiega cosa manca e il resto dell'app funziona. Stratum crea un solo cluster, `stratum-lab`, con un kubeconfig suo nella cartella dati dell'app: il tuo `~/.kube/config` non viene letto né modificato. Al primo avvio vengono scaricati il nodo kind e le immagini del laboratorio (alcuni minuti).

Ogni laboratorio ha tre fasi: ambiente sano, incidente, correzione. Durante la diagnosi i comandi della procedura sono a un clic (sola lettura); la riga mostrata sotto permette di lavorare dal proprio terminale e poi usare *Verifica la mia correzione*. *Esegui tutte le fasi* è il test automatico del laboratorio. Ogni comando è registrato in `audit/lab-YYYY-MM.jsonl` nel workspace. *Elimina cluster* libera le risorse quando non servono.

Inclusi: HTTP 503 dopo un rilascio (RUN-K8S-023) e OOMKilled dopo un cambio di configurazione (RUN-K8S-024).

## Configuration Studio

Da una vista dell'Architecture Studio, *Genera configurazioni* produce manifest Kubernetes, un chart Helm o un Docker Compose in `infrastructure/generated/<vista>/`. La generazione è deterministica e non scrive segreti: le credenziali sono `secretKeyRef` o variabili `${VAR:?…}` da mettere in un `.env` non versionato. Ciò che il modello non dice (risorse, host, versioni) viene ipotizzato ed elencato nell'anteprima e nel README generato. Prima di scrivere girano lint e render; per il Compose c'è *Valida con docker compose config*. Se modifichi a mano un file generato, la rigenerazione lo segnala come conflitto e non lo sovrascrive senza conferma. Stratum non applica i file.

*Importa…* legge un Compose, un YAML Kubernetes, la cartella di un chart Helm o un plan Terraform in JSON (`terraform show -json piano.tfplan > plan.json`, fuori dal workspace) e apre una bozza AS-IS nell'editor. Le relazioni vengono solo da riferimenti espliciti; variabili, Secret e attributi sensibili non vengono letti.

## Backup & DR

Strategie di backup per PostgreSQL e MongoDB in `backup/BKS-NNN.md`, con valutazione (RPO di progetto, 3-2-1, storage, rilievi) e confronto. Il **Backup Validation Lab** richiede solo Docker: avvia container `postgres:17` o `mongo:8.0` senza rete e senza porte pubblicate, genera dati sintetici, esegue backup e restore reali (pg_dump, pg_basebackup + WAL con recovery a un istante, mongodump --oplog), verifica conteggi, checksum, integrità referenziale, indici e permessi, e misura RPO e RTO dai timestamp. I container vengono rimossi alla fine; ogni comando finisce in `audit/drlab-YYYY-MM.jsonl`. Il risultato è un report `backup-reports/BVR-NNN.md` non modificabile, che diventa obsoleto se la strategia cambia.

Test d'integrazione dei tre scenari fuori dall'app: `cargo test --lib drlab -- --ignored` (Docker in esecuzione).

## Command Studio

Dalla scheda di un asset, *Comandi operativi per questo asset* apre il catalogo filtrato sulle sue tecnologie con contesto, namespace, workload, host o regione già compilati dai dati dell'inventario. Ogni comando spiega scopo, rischio, privilegi, output atteso, errori e rollback, con i riferimenti ufficiali. Si copia o si esporta in `.sh`, `.ps1` o `.md`; Stratum non lo esegue. Per aggiungere comandi: [docs/COMMANDS.md](docs/COMMANDS.md).

## Backup

*Backup del workspace…* (barra laterale) salva un `.zip` fuori dal workspace; *Ripristina da backup…* (schermata iniziale) lo riapre in una cartella vuota. Terraform state, plan, tfvars, `.env`, indice e `.git/` restano fuori: il rapporto dice quali file sono stati esclusi. Dettagli in [SPEC §4.11](docs/SPEC.md).

## Live Discovery

*+ Kubernetes* collega un contesto del tuo kubeconfig: Stratum ne legge solo il nome e lascia a kubectl le credenziali (anche plugin come `aws eks get-token`). La lettura usa solo `kubectl get` su workload, Service e Ingress, mai Secret o ConfigMap. Prima di salvare, ogni oggetto viene ricostruito senza variabili d'ambiente, argomenti e annotazioni. Con permessi limitati, elenca i namespace autorizzati.

*Importa selezionati* porta i workload nell'inventario come asset «rilevati»: versione, cluster, namespace e ambiente vengono dal cluster; owner, criticità e il resto restano tuoi. Gli asset spariti dal cluster vengono segnalati, mai cancellati.

*+ SonarQube* chiede URL (HTTPS) e un token utente con permesso Browse: il token va nel portachiavi del sistema, mai nel workspace. Collegando i progetti agli asset, Quality Gate e coverage entrano nelle schede. *Quality & Reliability* mostra per asset qualità, rilievi live e rischi, in ordine di attenzione.

*+ PostgreSQL*, *+ MongoDB*, *+ RabbitMQ* usano un utente di monitoraggio (`pg_monitor`, `clusterMonitor`, tag `monitoring`) con password nel portachiavi; verso host remoti serve TLS con certificato verificato. *+ Rancher* usa un API token. *+ AWS* non chiede chiavi: usa la tua AWS CLI v2 con il profilo indicato (SSO o CLI) ed esegue solo comandi `describe`/`list`. I rilievi segnalano versioni fuori supporto, single point of failure, backup, esposizione e code senza consumer; l'import riusa la stessa tabella di Kubernetes.

Connessioni e ultime letture stanno in `discovery/` nel workspace; ogni comando e richiesta in `audit/discovery-YYYY-MM.jsonl`.

## Test desktop

`npm run test:desktop` richiede Windows e WebView2; avvia una build debug con porta CDP locale 9228, esegue Playwright tramite IPC Tauri reale e chiude il processo. Non richiede Chromium scaricato. Workspace e screenshot dimostrativi restano in `.test-artifacts/`, esclusa da Git. Nessun mock del filesystem o del backend. Per non contendere il profilo WebView, eseguire un solo test desktop alla volta. I test dei laboratori eseguono kind reale se il demone Docker risponde, altrimenti sono saltati e il report lo dice; la prima esecuzione scarica le immagini. I test di Live Discovery leggono il cluster `stratum-lab` con un kubeconfig di prova in `.test-artifacts/` (il tuo non viene usato), usano un finto SonarQube su loopback e scrivono un token di prova nel portachiavi, rimosso alla fine. I test dei connettori avviano PostgreSQL 17, MongoDB 8.0 e RabbitMQ 3.13 in container Docker temporanei (`stratum-e2e-*`, rimossi alla fine) e un finto Rancher su loopback. Test Rust contro server veri: `cargo test --lib -- --ignored live_` con `STRATUM_IT_PG`, `STRATUM_IT_MONGO`, `STRATUM_IT_RABBIT`.

## Licenza

Tutti i diritti riservati (All Rights Reserved). Vedi [LICENSE](LICENSE): senza previa autorizzazione scritta dell'autore è vietato copiare, fare fork, modificare, distribuire o riutilizzare il codice, in tutto o in parte.
