# Guida d'uso

Stratum Studio è una workstation locale: tutto ciò che scrivi sta in una cartella del tuo computer (il *workspace*), in file Markdown e YAML leggibili e versionabili con Git. L'app funziona offline; Docker, kind, kubectl e la AWS CLI servono solo ai laboratori e ai connettori che li usano.

## Installazione

- **Windows**: esegui `Stratum Studio_1.0.0_x64-setup.exe`. L'installazione è per l'utente corrente e non chiede privilegi di amministratore. Se l'installer non è firmato, SmartScreen chiede conferma («Ulteriori informazioni» → «Esegui comunque»). Serve WebView2, già presente su Windows 10 aggiornato e su Windows 11.
- **macOS / Linux**: installer dalla release (`.dmg`, `.deb`, `.rpm`, `.AppImage`). Su Linux le credenziali usano il Secret Service (GNOME Keyring o KWallet).
- **Dal sorgente**: vedi [README](../README.md).

## Primo avvio

1. *Nuovo workspace*: scegli una cartella vuota, un nome e il tipo, **Personale** o **Aziendale**. Il tipo non cambia più. Tieni separati studio personale e dati aziendali.
2. *Includi runbook di esempio* aggiunge procedure di esempio. Academy (percorso del Production Engineer in 20 moduli e 12 percorsi tecnologici) e glossario sono integrati nell'app e disponibili in ogni workspace; *Personalizza nel workspace* su un termine ne crea una copia modificabile.
3. *Apri cartella…* riapre un workspace esistente; i recenti compaiono a destra.

Il workspace contiene `stratum.yaml` e una cartella per area. `.stratum/` è l'indice di ricerca: si ricostruisce a ogni apertura e non va versionato.

## Avanzamento nell'Academy

In ogni lezione il riquadro *Avanzamento della lezione* registra lo stato: *In corso*, *Completata* o *Validata in pratica*. Quest'ultimo richiede un report del workspace (Validation Lab o test di restore) che dimostri l'esercitazione; se quel report viene eliminato, la lezione torna *Da rivedere*. Lo stato è salvato in `learning/progress.json` nel workspace, quindi è incluso nei backup e non modifica i contenuti integrati. La pagina del percorso mostra quante lezioni sono completate.

## Aree

| Area | A cosa serve |
|---|---|
| Technology Catalog | Catalogo dei Technology Pack (`stratum.io/v1`): attivazione per workspace, Technology Dashboard con evidenze reali, import/export `.zip` con SHA-256, rollback e Pack Builder |
| Academy, Glossario | Percorsi formativi e termini, con fonti e data di verifica |
| Runbook Studio | Procedure del workspace e libreria universale inclusa (offline), alberi decisionali interattivi, tipologie e stati di approvazione; export PDF A5, A4 2-up, booklet A4, A4, HTML offline, Markdown |
| Asset Inventory, Registro rischi | Censimento con ownership, dipendenze ed evidenze; rischi in matrice 5×5; import/export CSV |
| Architecture Studio, Decisioni | Diagrammi C4 con palette tecnologica, relazioni tipizzate, blast radius, snapshot, alternative TO-BE e promozione, confronto dei rischi, export SVG/PNG; ADR |
| Command Studio | Comandi operativi per 9 tecnologie con parametri dall'inventario, rischio e rollback; copia o export Bash, PowerShell, Markdown. Non esegue nulla |
| Configuration Studio (da Architecture Studio) | Manifest Kubernetes, chart Helm e Docker Compose generati da una vista, senza segreti, con valori ipotizzati, validazione statica e conflitti con le modifiche manuali; import di Compose, Kubernetes, Helm e plan Terraform in viste AS-IS |
| Infrastructure Studio | Manifest Kubernetes, chart Helm, moduli Terraform; lint, render e grafo, senza eseguire nulla |
| Backup & DR | Strategie di backup PostgreSQL e MongoDB con valutazione e confronto; Backup Validation Lab che esegue backup e restore reali su container locali e produce un report con RPO e RTO misurati |
| Product Governance | Backlog con RICE, WSJF o modello pesato, debito tecnico, RACI, piano 90 giorni, report |
| Engineering Lab | Incidenti simulati su un cluster kind locale, con diagnosi guidata e verifica |
| Live Discovery | Letture in sola lettura da Kubernetes, SonarQube, PostgreSQL, MongoDB, RabbitMQ, Rancher, AWS |
| Quality & Reliability | Per asset: qualità, rilievi live e rischi, in ordine di attenzione |

`Ctrl K` apre la Command Palette: cerca nei documenti del workspace (anche per acronimo: `k8s`, `pg`, `DR`, `HA`…) e tra le azioni (*Vai a …*, *Nuovo rischio*, *Importa documenti*, *Backup del workspace*, *Tema scuro*…). A query vuota mostra i recenti; i pulsanti sotto il campo filtrano per tipo. Frecce e `Invio` scelgono, `Esc` chiude.

## Technology Catalog e Technology Pack

> Note: «verificato» accanto a un pack importato significa che il pacchetto conteneva un checksum SHA-256 e coincide con il contenuto: rileva file alterati o corrotti, non garantisce chi ha creato il pack. Le versioni precedenti di un pack aggiornato stanno in `packs/.history/` e viaggiano nei backup. Dopo la prima attivazione o disattivazione la lista dei pack attivi è fissata nel workspace: i pack attivi di default delle versioni future vanno attivati a mano.

In **Knowledge Center → Technology Catalog** (v2.4) gestisci i **Technology Pack** attivi nel workspace:
- I 12 pack core migrati (`kubernetes`, `docker`, `helm`, `postgresql`, `mongodb`, `aws`, `terraform`, `rabbitmq`, `redis`, `linux`, `rancher`, `core-platform`) sono attivi di default, preservando integralmente tutti i riferimenti dei workspace esistenti.
- I pack opzionali come **Keycloak** (`keycloak`) si attivano con un clic previa verifica delle dipendenze (`kubernetes`, `postgresql`), popolando automaticamente palette architetturale, Academy, glossario, Command Studio, Runbook Studio, template di infrastruttura e ricerca `Ctrl K`.
- **Disattivazione sicura**: disattivare un pack non cancella mai i documenti o le personalizzazioni del workspace né invalida le architetture esistenti.
- **Technology Dashboard**: mostra la copertura del pack con denominatore esplicito (`X / 8`) e solo evidenze reali presenti nel workspace (asset, versioni, architetture, runbook, rischi, backup/restore, SLO e personalizzazioni).
- **Import/Export, Rollback e Pack Builder**: esporta e importa pack in `.zip` o cartella con verifica SHA-256 e controlli di sicurezza dichiarativi (nessuna esecuzione di script, blocco path traversal, symlink, file eseguibili e segreti); crea nuovi pack locali in `packs/<id>/` in stato `draft` (bozza) e ripristina versioni precedenti dalla cronologia locale.

## Modificare il diagramma

Nel canvas dell'editor: clic seleziona un elemento o una relazione; `Ctrl`/`Shift`+clic (o `Shift`+trascina) seleziona più elementi aprendo la barra di allineamento e distribuzione; doppio clic sul nome di un elemento lo rinomina sul posto (`Invio` conferma, `Esc` annulla), doppio clic altrove ne apre le proprietà; tasto destro apre il menu contestuale (inclusi *Collega componente*, *Mostra blast radius*, *Modifica protocollo/porta*, *Mostra dipendenza*). I componenti della palette possono essere cliccati oppure trascinati direttamente sul canvas. Gli elementi selezionati si ridimensionano dalle maniglie agli angoli (solo layout visivo: non altera il confronto semantico AS-IS/TO-BE). La toolbar offre *Griglia* (snap 20 px), *Centra*, *Adatta vista*, *Cerca nel diagramma* e *Dettaglio elementi*. Con uno o più elementi selezionati: `F2` rinomina, `Canc` elimina, `Ctrl+C`/`Ctrl+V`/`Ctrl+D` copiano e duplicano (senza relazioni né asset collegato), `Ctrl+Z`/`Ctrl+Y` annullano e ripetono. Dalla barra laterale (*Personalizza*) è possibile fissare sezioni preferite, nascondere quelle non usate, cambiare dimensione del testo, attivare la modalità compatta e ridimensionare i pannelli laterali.

### Gruppi e contenitori

*Aggiungi gruppo* crea un Cloud, una Region, una Zona, una VPC, una Subnet, un Cluster, un Node group, un Worker node, un Namespace o un Security boundary; con elementi selezionati li racchiude. Un gruppo si annida solo dove ha senso (un Namespace in un Cluster, un Cluster in un Cloud o in una Region): le combinazioni non valide sono disattivate in *Contenuto in*. Trascina un elemento dentro o fuori da un riquadro per cambiarne il gruppo; la freccia accanto al titolo comprime il gruppo e mostra le sue relazioni verso l'esterno come una sola freccia «N relazioni». *Rimuovi gruppo* tiene il contenuto. Nella vista, selezionando un gruppo, *Simula guasto del gruppo* mostra cosa cade con lui.

### Tipi di relazione e legenda

Il tipo dice cosa succede quando la destinazione cade. *Controlla*, *Invia telemetria*, *Invia log*, *Ripristina da*, *Failover verso*, monitoraggio, backup, deployment e gestione **non propagano** il guasto (un collector giù non ferma l'applicazione); *Schedulato su* sì (se il nodo cade, cade il Pod). *Provenienza* dice da dove viene la relazione (dichiarata, importata da file, rilevata da Live Discovery, verificata). La legenda in alto a destra del canvas elenca i tipi presenti: togli la spunta per nascondere un livello; il modello non cambia. *Inserisci modello → Workload Kubernetes* disegna Deployment → ReplicaSet → Pod, Service → EndpointSlice → Pod e Pod → Worker node dentro un Namespace.

## Versioni di un'architettura

1. **Congela snapshot** su un AS-IS salva una copia immutabile dello stato attuale.
2. **Crea alternativa TO-BE** (da AS-IS o snapshot) apre una proposta; se ne possono avere più di una per lo stesso AS-IS.
3. **Confronto con la baseline** mostra cosa cambia e quali rischi la proposta introduce o mitiga.
4. Dopo averla realizzata davvero, indica nella proposta le date di implementazione e di verifica, registra un ADR accettato che la cita, poi **Promuovi a AS-IS…**. Lo stato precedente resta in uno snapshot.

Stratum aggiorna solo i file del workspace: non applica nulla all'infrastruttura.

## Libreria universale

La scheda **Libreria universale** di Runbook Studio contiene procedure generali incluse in Stratum, consultabili senza rete e in sola lettura. Sono in stato *bozza*: scritte a partire dalla documentazione ufficiale citata in ciascuna, non ancora provate in laboratorio. Verificarle prima dell'uso in produzione.

- **Albero decisionale**: rispondi a una domanda alla volta, annota cosa hai osservato, torna indietro se serve. *Copia percorso* produce un riepilogo Markdown per il ticket o la cronologia dell'incidente.
- **Copia nel workspace**: crea un runbook di progetto in bozza (`RUN-…`) da adattare all'infrastruttura. La copia ricorda da quale versione della libreria deriva; gli aggiornamenti della libreria non la modificano.

Stati di approvazione: bozza, in revisione, approvato (richiede un revisore), validato (richiede la data dell'ultimo test), obsoleto, archiviato.

## Stampare il runbook

- **HTML offline**: un solo file da aprire nel browser, con indice; si stampa dal browser.
- **Markdown**: un solo file per wiki o repository.
- **A5**: una pagina A5 per facciata, per stampanti che gestiscono l'A5.
- **A4 2-up**: due pagine A5 affiancate su A4 orizzontale, in ordine di lettura. Stampa solo fronte e taglia a metà.
- **Booklet A4**: pagine imposte per un libretto. Stampa fronte-retro capovolgendo sul lato corto, piega a metà e pinza.

## Credenziali

Password e token dei connettori vanno nel portachiavi del sistema, mai nel workspace. Kubernetes usa il tuo kubeconfig e AWS la tua CLI con il profilo indicato: Stratum non copia le loro credenziali. Eliminare una connessione rimuove la sua credenziale.

## Backup e ripristino

- **Backup del workspace…** (barra laterale) salva un `.zip` fuori dal workspace. Contiene documenti, infrastruttura, discovery e audit. Non contiene Terraform state, plan, tfvars, `.terraform/`, `.env`, l'indice e `.git/`: il messaggio finale elenca cosa è stato escluso.
- **Ripristina da backup…** (schermata iniziale): scegli il `.zip`, poi una cartella **vuota** o nuova. Il workspace si apre con lo stesso nome e tipo. Se il file è danneggiato o contiene percorsi non ammessi, il ripristino si ferma e non lascia nulla.

Le credenziali non sono nel backup: dopo un ripristino su un altro computer reinserisci password e token nelle connessioni.

Git resta il modo consigliato per la storia delle modifiche; il backup serve per copie complete, spostamenti e archiviazione.

## Problemi

- **File non validi**: il riquadro in basso nella barra laterale elenca i file del workspace che non rispettano lo schema, con il motivo.
- **Crash**: l'app scrive `crash.log` nella sua cartella log (Windows: `%LOCALAPPDATA%\dev.stratum.studio\logs`). Contiene ora, versione e punto dell'errore, non i tuoi dati: allegalo alla segnalazione.
- **Laboratori**: richiedono Docker in esecuzione e kind; la pagina del laboratorio mostra cosa manca.

## Backup & DR

Una strategia descrive cosa si protegge, con quale metodo, ogni quanto e per quanto tempo, e gli obiettivi di RPO e RTO. Stratum supporta 7 tecnologie (**PostgreSQL, MongoDB, Kubernetes, RabbitMQ, Redis, Keycloak, Terraform state**), 16 metodi e 9 classi di storage (locale, NAS, S3 Standard/IA/Glacier Instant/Flexible/Deep Archive, EBS Snapshot, repository gestito). La valutazione distingue sempre **Target**, **Stima** e **Misurato** (solo da report `BVR-*`), segnala come lacuna critica l'uso di una replica come backup (`replica ≠ backup`), verifica che la finestra di recupero dello storage non superi l'RTO obiettivo e ricorda che un realm export Keycloak non sostituisce il backup del database. Finché non esiste un restore riuscito e recente la strategia resta *non verificata*.

**Esegui validazione** esegue prove isolate con dati sintetici: container senza rete per PostgreSQL (`pg_dump`, `pg_basebackup` + WAL PITR), MongoDB (`mongodump --oplog`) e **Redis** (`RDB`, `AOF`, immagine `redis:7-alpine`), oltre alla **ricostruzione applicativa Kubernetes offline** sui manifest in `infrastructure/` (senza toccare alcun cluster reale). Ogni esecuzione produce un report `BVR-…` immutabile con vincolo di versione/configurazione, controlli passati/falliti/non eseguiti, deviazioni e avviso esplicito che la simulazione di laboratorio non equivale a un restore in produzione.

Il tab **DR Plan & Recovery Graph** permette di definire piani `DRP-NNN` (`dr-plans/`, inclusi nei backup) con trigger, autorità decisionale, contatti, comunicazione, failback e ordine di ripristino derivato automaticamente dal grafo dell'architettura (8 tier infrastrutturali), riordinabile a mano e controllato per dipendenze circolari, repository backup auto-dipendenti, nodi stateful privi di backup e accessi break-glass mancanti.

## Architecture Drift & Impact Analysis

In *Validation & Discovery → Architecture Drift*, seleziona una vista architetturale per confrontare 5 fonti in sola lettura: **modello progettato**, **manifest generati/su disco (`infrastructure/`)**, **Asset Inventory**, **stato Git locale** e **snapshot Discovery sanitizzati**. Il report distingue sempre **Drift confermato**, **Non rilevato** (fonte assente o proprietà non osservabile, mai scambiato per drift o allineamento) e **Allineato**. La sezione *Impact Analysis* elenca runbook, SLO, strategie di backup, ADR e piani DR impattati marcandoli come **Review required** senza mai riscrivere automaticamente le procedure personalizzate.

## Capacity Planning & FinOps

In *Product Governance → Capacity & FinOps* crea piani `CAP-NNN` (`finops/`, inclusi nei backup) importando i workload dall'architettura o definendoli manualmente. Ogni workload e voce di costo dichiara esplicitamente se è una **Stima** o una **Misura**; il motore calcola repliche minime HA, picco con headroom, crescita storage sull'orizzonte e delta **AS-IS vs TO-BE**. Ogni voce di costo richiede **fonte del listino, regione, valuta e data (`YYYY-MM-DD`)** e segnala automaticamente prezzi più vecchi di 180 giorni o valute miste.

## Configurazioni dal modello (Configuration Workbench)

In Architecture Studio, su una vista salvata, **Genera configurazioni** apre il **Configuration Workbench** (v2.3). Scegli destinazione (`Kubernetes`, `Helm chart`, `Docker Compose`), namespace, registro, tag e **profilo di layout** (`Legacy`, `Simple`, `Helm`, `Kustomize`, `GitOps`, `Terraform`, `Monorepo` o `Personalizzato…`):
- **Editor Monaco**: modifica i file generati direttamente in anteprima, aggiungi nuovi file (`+ File`), rinomina, escludi o ripristina il contenuto generato. La validazione multilivello (L1–L5) gira in tempo reale sul contenuto **modificato**; il salvataggio verifica lato Rust l'hash della bozza validata (`validated_hash`).
- **Diff & Merge 3-vie**: quando un file su disco è stato modificato a mano e il modello cambia, il merge a tre versioni (BASE / LOCAL / GENERATED) mostra le differenze affiancate in Monaco e permette di accettare il locale, il generato o applicare il merge 3-vie (anche sui template Go di Helm).
- **Validazione (L1–L5)**: sintassi, schema, semantica (`targetPort`, riferimenti, quantità risorse), tool CLI ufficiali su richiesta (`helm lint`, `helm template`, `kubectl --dry-run=client`, `docker compose config`, più `--dry-run=server` solo con contesto esplicito) e policy/segreti.
- **Layout Designer e cartelle esterne**: personalizza i percorsi con variabili (`${project}`, `${application}`, `${technology}`, `${environment}`, `${namespace}`, `${architecture}`, `${release}`), salva template nel workspace o scrivi verso un repository esterno autorizzato.
- **Divergenze & Git (sola lettura)**: confronta modello e disco, scegli *Mantieni architettura*, *Mantieni configurazione*, *Riconcilia* o *Importa modifiche supportate*, e ispeziona branch, file modificati, diff e cronologia Git senza eseguire commit o push automatici.

Le credenziali non compaiono mai: su Kubernetes servono Secret `<nome>-credentials` creati da te, in Compose le variabili del file `.env` accanto a `compose.yaml` (non metterlo nel workspace). Stratum non applica mai le configurazioni ai cluster.

**Importa…** crea una vista AS-IS da un Compose, un YAML Kubernetes, la cartella di un chart Helm o un plan Terraform in JSON. Il file resta dov'è. La bozza si apre nell'editor: rivedila e salvala. Le dipendenze configurate fuori dai file (variabili da Secret, service mesh, DNS esterni) non vengono dedotte.

## Architecture Validation Lab

In Architecture Studio, su una vista salvata, il tab **Validation Lab** (richiede Docker Desktop in esecuzione) avvia la topologia come progetto Docker Compose isolato (`internal: true`, nessun accesso verso l'esterno) e inietta uno dei 5 scenari di guasto del catalogo: crash di un'istanza, perdita di un'istanza, indisponibilità di una dipendenza, perdita di connettività, o latenza aggiunta (simulata). Le applicazioni sono sostituite da un servizio di prova che verifica le dipendenze modellate; database e broker usano le immagini ufficiali vuote.

Su una vista TO-BE puoi spuntare il confronto con la baseline AS-IS: il laboratorio esegue lo stesso scenario sullo stesso elemento prima sulla baseline e poi sul TO-BE. Al termine container, reti e volumi sono rimossi e nasce un report `VLR-…` non modificabile in `validation-reports/` con metriche di disponibilità, recupero, p50/p95, throughput, CPU/memoria, log dei comandi e limiti del livello 4. Se modifichi una vista dopo il test, i suoi report vengono segnalati come *obsoleti*.

## Migration Studio, Observability Studio e Readiness Review

- **Migration Studio**: crea piani `MIG-NNN` con strategia (blue-green, canary, strangler-fig, parallel-run, expand-contract, big-bang), fasi di cutover con verifica e rollback, abort trigger e checklist Go/No-Go. La valutazione incrocia i report del Validation Lab, i backup verificati e i rischi critici aperti.
- **Observability Studio**: definisce SLO (`SLO-NNN`), calcola error budget e politiche multi-window burn-rate (14.4×, 6×, 1×), mostra la copertura Golden Signals per asset e genera regole Prometheus e snippet OpenTelemetry Collector senza segreti.
- **Readiness Review** (tab in *Product Governance*): checklist sui 6 pilastri affiancata alle evidenze reali del workspace; una deroga richiede sempre una motivazione scritta.

## Export Builder, DOCX e Document Bundle sanitizzato

Da **Export Builder** scegli un profilo (*Technical Handbook*, *Executive Summary*, *Audit & Compliance* o selezione manuale), riordini i capitoli e scegli il formato: **Document Bundle (.zip)**, **Word (.docx)**, **PDF A4**, **HTML offline** o **Markdown**. La sanitizzazione (`Standard` o `Rigorosa`) oscura automaticamente segreti, IP/CIDR, host interni, email, account AWS negli ARN e percorsi locali, mostrando il conteggio esatto delle redazioni e salvando gli hash di tutti i file in `manifest.json`. Il formato **Word (.docx)** è disponibile anche in *Runbook Studio → Esporta…*.

## Demo preinstallate, Environment Doctor, Dark Mode e Prometheus/Grafana

- **Progetti dimostrativi**: nella schermata iniziale scegli uno dei 5 scenari preinstallati (*E-Commerce su EKS*, *Pagamenti Core & DR*, *Modernizzazione Monolite*, *Piattaforma SRE*, *Pipeline Event-Driven*) e una cartella vuota per esplorare subito tutte le aree con dati coerenti.
- **Environment Doctor** (barra laterale): controlla in un'unica schermata gli 8 strumenti CLI, il demone Docker (CPU/RAM) e quali immagini dei laboratori sono già in cache locale.
- **Tema**: il pulsante **Tema: Chiaro / Scuro / Sistema** nella barra laterale e nella schermata iniziale cambia istantaneamente il tema dell'interfaccia, del canvas e di Monaco.
- **Prometheus e Grafana** in *Live Discovery*: lettura in sola lettura di target, regole e alert firing su Prometheus (token facoltativo in locale) e datasource, dashboard e alert su Grafana (API token nel portachiavi).
