# Decisioni architetturali

Decisioni sull'evoluzione di Stratum dopo la v1.0. Formato breve: contesto, decisione, conseguenze.

## AD-001 — Evolvere, non riscrivere

Contesto: la nuova specifica chiede molte funzioni nuove; lo stack esistente (Tauri, Rust, React, file nel workspace) è funzionante e testato. Decisione: nessuna sostituzione di tecnologie; nuovi motori come moduli Rust e nuove aree React. Conseguenze: compatibilità totale dei workspace v1.0.

## AD-002 — Il workspace resta la fonte di verità

Contesto: la specifica elenca molte entità (Snapshot, Branch, BackupStrategy, Runbook…). Decisione: ogni entità persistente è un documento Markdown/YAML con `kind` proprio; SQLite resta indice ricostruibile. Niente database applicativo da migrare. Conseguenze: Git, backup e diff funzionano su tutto; le entità derivate (comandi generati, report) non si salvano se si possono ricalcolare.

## AD-003 — Comandi generati, mai eseguiti (Command Studio)

Contesto: la specifica ammette l'esecuzione con molte cautele. Decisione: v1.1 genera e mostra soltanto; nessun percorso di esecuzione. I comandi sono argomenti strutturati da un catalogo dichiarativo incluso nell'app, resi in Bash e PowerShell con quoting per shell; parametri presi dall'inventario; mai credenziali (password via prompt dello strumento o variabili d'ambiente dell'utente). Parametri mancanti restano segnaposto visibili e gli script esportati si fermano prima del primo comando. Conseguenze: nessuna superficie di command injection verso il sistema dell'utente; l'esecuzione resta una decisione futura esplicita.

## AD-004 — Catalogo comandi in `content/commands/*.yaml`

Decisione: un file per tecnologia, incorporato con `include_dir` come i laboratori. Ogni voce: id stabile, operazione, classe di rischio a 4 livelli, metadati operativi, riferimenti ufficiali, passi come vettori di argomenti con segnaposto `{param}`. Validazione al caricamento nei test: segnaposto noti, riferimenti presenti, rollback per le operazioni non read-only.

## AD-005 — Imposizione 2-up distinta dal booklet

Decisione: `a4-2up` affianca le pagine A5 in ordine di lettura su A4 orizzontale (1|2, 3|4…); il booklet resta l'imposizione per piegatura. Stessa sorgente A5 e stesso meccanismo (PDF A5 come immagine vettoriale), test sull'ordine.

## AD-006 — Versionamento architetturale nel workspace, non in un repository interno

Contesto: la specifica chiede snapshot, branch e promozione "ispirati a Git". Decisione: ogni snapshot è un documento AS-IS con `snapshot_of` e `snapshot_date`, scritto solo dall'azione dedicata e rifiutato da qualsiasi salvataggio successivo; ogni branch è un TO-BE con `baseline` e `branch_status` (attiva, archiviata, scartata, promossa). La promozione richiede `implemented_on`, `verified_on` e un ADR accettato che citi la proposta, più la conferma nell'interfaccia: congela l'AS-IS corrente, sposta sullo snapshot le alternative sorelle, riscrive l'AS-IS con il contenuto della proposta e rende la proposta storia in sola lettura. Conseguenze: tutto resta Markdown leggibile e versionabile con Git; la storia è navigabile senza strumenti esterni; un test riuscito non promuove nulla da solo. L'immutabilità è garantita da Stratum, non dal file system: chi modifica i file a mano lo fa fuori dalle garanzie, e Git lo rende visibile.

## AD-007 — Palette in `content/components/*.yaml`

Decisione: un file per categoria con `version`, incorporato come catalogo comandi e laboratori. Ogni componente dichiara tipo C4 predefinito, tipo operativo (per le regole di review), tecnologie di Command Studio e proprietà tipizzate (text, number con limiti, bool, enum). Il nodo salva solo l'id del componente e i valori; la validazione rifiuta proprietà sconosciute o di tipo errato. Nessun segreto fra le proprietà: il componente Secret registra solo come è gestito.

## AD-008 — Export diagrammi dal modello, non dallo schermo

Decisione: SVG generato in Rust dal documento salvato (posizioni, tipi, relazioni), PNG con resvg (già nel grafo delle dipendenze tramite Typst) e i font inclusi. Conseguenze: output deterministico e indipendente dalla macchina; il diagramma esportato può differire nell'aspetto dal canvas, mai nel contenuto. Le modifiche non salvate non vengono esportate.

## AD-009 — Libreria universale inclusa nell'app, separata dal workspace

Decisione: i runbook universali stanno in `content/library/<dominio>/UNI-<DOMINIO>-<NNN>.md`, inclusi con `include_dir` e validati al caricamento (sezioni obbligatorie, fonti https, permessi, campi di revisione). Non vengono copiati nel workspace né indicizzati: si leggono dall'app, quindi un aggiornamento di Stratum aggiorna la libreria senza toccare i file dell'utente. Per adattarne uno, l'utente lo copia: nasce un runbook di progetto `RUN-…` in bozza con `derived_from: UNI-…@<versione>`. Conseguenze: nessun conflitto fra libreria e personalizzazioni; il confronto con una nuova versione della libreria è possibile in futuro grazie a `derived_from`, ma non è ancora implementato.

## AD-010 — Alberi decisionali nel frontmatter

Decisione: `decision_tree` (titolo, passo iniziale, passi con domanda, suggerimento, comando del catalogo e risposte che portano a un passo o a un esito) sta nel frontmatter del runbook, validato come grafo aciclico e connesso. Il corpo Markdown resta leggibile da solo; l'export stampa l'albero come passi numerati. Il percorso dell'operatore (risposte e note) non viene salvato nel runbook: si copia in Markdown dove serve (ticket, cronologia dell'incidente).

## AD-011 — Export HTML senza script

Decisione: HTML generato in Rust con pulldown-cmark; l'HTML grezzo dei documenti diventa testo, i link non web diventano `#`, le immagini diventano testo; CSS inline e Content-Security-Policy `default-src 'none'`. Conseguenze: il file si apre offline, non carica nulla dalla rete e non esegue codice, anche se un runbook importato contiene markup ostile.

## AD-012 — Backup Validation Lab su container Docker isolati

Decisione: i restore test girano su container `postgres:17` e `mongo:8.0` avviati da Stratum con `--network none`, senza porte pubblicate e con autenticazione trust confinata al container; ogni oggetto ha la label `stratum.drlab=<run>` e viene rimosso alla fine, anche dopo un errore. `docker` è l'unico programma eseguito, con argomenti strutturati; SQL e script sono costanti più numeri validati, i timestamp letti dal database sono accettati solo se composti da cifre e separatori. Alternativa scartata: kind (già usato per i laboratori Kubernetes) perché aggiunge minuti di avvio senza valore per un database singolo. Conseguenze: nessuna credenziale, nessun dato reale, nessuna connessione verso l'esterno; il test non valida separazione dello storage, rete né topologie sharded, e il report lo dichiara nei limiti.

## AD-013 — RPO e RTO misurati da timestamp, esito che tiene conto del progetto

Decisione: l'RPO osservato è la distanza fra l'istante dell'evento (orologio del database) e l'ultima scrittura confermata presente dopo il restore, su marker scritti prima e dopo il backup; l'RTO va dall'evento al test funzionale superato sul dato ripristinato. Poiché il laboratorio fa un backup appena prima dell'evento, l'RPO osservato descrive il caso migliore: l'esito confronta col requisito anche l'RPO di progetto (frequenza o intervallo del log), e un dump giornaliero contro un RPO di un'ora è *parziale* anche se il restore riesce. Conseguenze: nessun RPO dedotto dalla sola frequenza; l'RTO esclude il provisioning di nuova infrastruttura, dichiarato nei limiti.

## AD-014 — Report generati, immutabili e invalidati dall'impronta

Decisione: il `backup_report` si crea solo dal comando del laboratorio (`edit::store`), e `doc_save` rifiuta ogni modifica o creazione manuale. Il report registra l'impronta della strategia (hash di tecnologia, metodo, frequenza, retention, obiettivi, intervallo del log); se la strategia cambia, la verifica diventa *obsoleta*, e oltre `restore_test_days` *scaduta*. Conseguenze: nessuna evidenza scrivibile a mano; modificare il responsabile o la destinazione non invalida la verifica, cambiare frequenza o metodo sì.

## AD-015 — Configurazioni generate deterministiche, con hash e conflitti

Decisione: il generatore costruisce i documenti con mappe ordinate (serde_norway) e li serializza senza date né valori casuali; ogni file porta in testa l'hash del proprio contenuto. Rigenerando, un file il cui contenuto non corrisponde più al suo hash è stato modificato a mano: viene mostrato come conflitto con le righe diverse e si sovrascrive solo se l'utente lo sceglie. Alternativa scartata: un manifesto separato delle generazioni, che si disallinea quando i file vengono spostati o copiati. Conseguenze: rigenerare è sicuro e ripetibile; le personalizzazioni vanno fatte nel modello, oppure accettando il conflitto.

## AD-016 — Database non generati su Kubernetes

Decisione: su Kubernetes e Helm Stratum genera solo le applicazioni; PostgreSQL, MongoDB, RabbitMQ e Redis restano dipendenze esterne raggiunte tramite host e Secret, e l'anteprima consiglia un servizio gestito o un operator. In Compose (laboratorio e sviluppo) i database sono generati come istanze singole. Motivazione: uno StatefulSet di database scritto a mano non copre backup, failover e upgrade, e presentarlo come configurazione pronta sarebbe fuorviante.

## AD-017 — Import nel modello solo da riferimenti espliciti

Decisione: l'import crea relazioni solo da riferimenti dichiarati nella fonte (depends_on, selettori, backend Ingress, variabili d'ambiente che nominano esattamente un Service, riferimenti Terraform), mai da somiglianze di nomi; il risultato è una bozza AS-IS da rivedere e salvare, con fonte, metodo, istante e impronta nel corpo. La fonte non viene copiata nel workspace; di un plan si leggono solo tipo, nome e attributi non sensibili in elenco. Conseguenze: un import può mancare dipendenze reali (configurate fuori dai file), e la vista lo dichiara come stato *dichiarato dalla fonte*.

## AD-018 — Architecture Validation Lab su Docker Compose isolato con sostituto applicativo

Decisione: per validare una vista architetturale senza richiedere le immagini applicative reali, il laboratorio avvia un progetto Docker Compose su una rete `internal: true` (unico punto pubblicato: un `edge` su `127.0.0.1`), sostituendo ogni applicazione con un processo `node:24-alpine` (`read_only`, `no-new-privileges`) che risponde `200` solo se tutte le dipendenze modellate rispondono (HTTP o TCP), mentre database e broker usano le immagini ufficiali vuote. I guasti sono limitati a 5 scenari fissi (`instance-crash`, `instance-loss`, `dependency-down`, `network-partition` su container/rete reali; `latency` simulata nel sostituto) e il progetto è rimosso con reti e volumi al termine, anche in caso di errore. I report `VLR-…` sono immutabili e invalidati dall'impronta della vista (come AD-014). Conseguenze: si misurano raggiungibilità, ridondanza e propagazione dei guasti lungo le relazioni modellate (livello 4, integrazione locale); non si validano codice applicativo reale, failover dei database né traffico di produzione, e ogni report lo dichiara esplicitamente nei limiti.

## AD-019 — DOCX OOXML in-process e Document Bundle sanitizzato senza binari esterni

Decisione: l'esportazione `.docx` genera direttamente l'archivio OOXML (`[Content_Types].xml`, `_rels/.rels`, `word/styles.xml`, `word/document.xml`) in Rust tramite il crate `zip` già presente e `pulldown_cmark`, senza dipendere da Pandoc o LibreOffice. Prima di scrivere qualsiasi formato nell'Export Builder (o il bundle `.zip` con `manifest.json`, output combinati, sorgenti e diagrammi SVG), la sanitizzazione (`standard` o `strict`) applica `secrets::scan` e filtri deterministici su IPv4/CIDR, host interni, email, account AWS negli ARN e percorsi locali, restituendo i conteggi esatti nel report e nel manifest. Conseguenze: portabilità offline completa su tutti gli OS e condivisione sicura verso auditor o clienti esterni; formattazione Word essenziale ma pulita e verificabile.

## AD-020 — Academy e glossario integrati nell'eseguibile, sostituibili dal workspace

Contesto: Academy e glossario venivano copiati nel workspace solo alla creazione con *contenuti iniziali*; i workspace creati senza, o prima di un aggiornamento dei contenuti, restavano vuoti o obsoleti.

Decisione: `content/knowledge/` (percorsi, lezioni, termini) è incluso nel binario (`include_dir`) e caricato in `knowledge::docs()` con percorso virtuale `bundled/…`. `workspace::load_docs` lo aggiunge a ogni indice dopo i documenti del workspace: un documento del workspace con lo stesso id lo sostituisce. Salvare un termine integrato scrive una copia in `glossary/` (controllo di revisione invariato, nessuna sovrascrittura di file esistenti); percorsi e lezioni integrati sono in sola lettura. Un test verifica unicità degli id, collegamenti risolti, le 12 sezioni dei 20 moduli e i termini richiesti.

Conseguenze: contenuti aggiornati con l'app in ogni workspace, ricerca FTS inclusa; la personalizzazione resta un file Markdown del workspace. `content/starter/` contiene ora solo i runbook di esempio.

## AD-021 — Tipi di relazione con semantica infrastrutturale

Decisione: oltre ai 14 tipi esistenti, `containment` (l'origine è contenuta nella destinazione) e `management` (l'origine gestisce la destinazione); `dependency` è presentata come *dipendenza funzionale*, `routing` come *instradamento di rete*. La direzione resta «l'origine dipende dalla destinazione». Il blast radius non propaga `monitoring`, `backup`, `deployment` e `management` (un operator guasto non ferma ciò che gestisce); propaga `containment` (se cade il namespace o il cluster cade il contenuto). La generazione delle configurazioni non crea variabili d'ambiente, NetworkPolicy o dipendenze di laboratorio per `containment` e `management`, che non sono chiamate di rete. I documenti esistenti restano validi.

## AD-022 — Token di colore semantici e nodo del canvas personalizzato

Decisione: i colori del canvas sono variabili CSS `--st-*` definite in `:root` e ridefinite in `html.dark` (`src/index.css`), agganciate anche alle variabili di XYFlow (`--xy-edge-stroke-default`…). Il nodo è un tipo XYFlow personalizzato (`C4NodeView`) che legge solo i token: nessun colore inline. Poiché i nodi sono ricostruiti dal modello a ogni render, `ArchitectureCanvas` conserva le dimensioni misurate da XYFlow (cambi `dimensions`) e le ripassa come `measured`: senza, XYFlow nasconde il nodo finché non lo rimisura e i clic in quel frame cadono sullo sfondo.

Conseguenze: un tema nuovo cambia solo i token; il contrasto del nome è verificato dai test desktop in entrambi i temi. L'export SVG (`diagram.rs`) resta indipendente dal tema, testo scuro su fondo chiaro.

## AD-023 — Icone operative generiche, ridimensionamento nodi come layout e token WCAG 2.2 AA

Contesto: la specifica 3.0 richiede icone vettoriali coerenti (§5.2), ridimensionamento dei nodi (§11.3), badge da evidenze reali (§11.2) e conformità WCAG 2.2 AA in entrambi i temi (§5.3), evitando loghi coperti da marchio registrato senza verifica legale (§11.11).

Decisione: adottiamo `lucide-react` (licenza ISC) mappata sul tipo operativo e sul tipo C4 (`service`, `database`, `queue`, `cache`, `cluster`…), sempre decorativa (`aria-hidden`) con etichetta testuale accessibile. I nodi possono salvare `width` (160–640) e `height` (64–480) opzionali nel frontmatter, validati in `architecture.rs` ed esclusi da `architecture::diff` insieme a `position`, così il ridimensionamento non produce falsi diff semantici; i badge di stato sui nodi provengono esclusivamente da `architecture_review`, relazioni `monitoring`, rischi aperti e SLO collegati all'asset. I token CSS `--st-*` coprono l'intera interfaccia con contrasto verificato automaticamente su tutte le 18 aree in Light e Dark mode (`tests/desktop/m1-ux-accessibility.spec.ts`).

Conseguenze: zero dipendenze da loghi proprietari di vendor, piena retro-compatibilità dei workspace v1.x/v2.x (nessuna migrazione necessaria), regressioni di contrasto rilevate in CI/suite desktop.

## AD-024 — Configuration Workbench: validazione con hash, merge a 3 vie e layout sicuri

Contesto: l'anteprima generata in sola lettura (v1.5) non permetteva modifiche prima del salvataggio, segnalava ogni modifica manuale come conflitto binario e imponeva un solo percorso fisso (`infrastructure/generated/<arch>/<target>`).

Decisione: `src-tauri/src/workbench.rs` affianca `config.rs` (mantenendo intatti `config_preview`, `config_write` e `infra::resolve`):
1. **Validazione vincolata da hash**: `workbench_validate` analizza l'insieme esatto di file modificati su 5 livelli (sintassi, schema, semantica estesa con verifica `targetPort`/riferimenti/quantità, tool CLI ufficiali opzionali in directory temporanea isolata, policy/segreti) e restituisce `validated_hash` (SHA-256 deterministico). `workbench_write` ricalcola l'hash e rifiuta il salvataggio se i contenuti differiscono da quelli validati.
2. **Merge a 3 vie (BASE / LOCAL / GENERATED)**: ogni scrittura salva lo stato BASE in `.stratum/generated-base/`; alla rigenerazione, `merge3` separa l'intestazione `# stratum-hash:` dal corpo ed esegue un merge testuale per hunk di righe, sicuro anche per template Go di Helm non renderizzati (mai trattati come YAML puro).
3. **Layout e cartelle esterne**: i workspace esistenti restano sul profilo `legacy`; i profili `simple`, `helm`, `kustomize`, `gitops`, `terraform`, `monorepo` e i template personalizzati (`stratum-layouts.json`) sono validati da `resolve_output_path` (blocco traversal, UNC, symlink, `.git`/`.stratum`/`.env`/`*.tfstate`). Le cartelle esterne richiedono selezione esplicita e audit.
4. **Git in sola lettura**: `workbench_git_status` e `workbench_git_diff` usano solo sottocomandi `git` di lettura (`rev-parse`, `status`, `log`, `diff`) via `exec::run`; nessun commit, push o merge automatico.

Conseguenze: i file scritti coincidono sempre con la bozza validata; le personalizzazioni locali sopravvivono agli aggiornamenti del modello senza falsi conflitti sull'intestazione hash; i workspace v1.x/v2.x restano pienamente compatibili.

## AD-025 — Technology Pack unificati su estensione di AD-020

Contesto: componenti della palette (`content/components/`), comandi (`content/commands/`), Academy e glossario (`content/knowledge/`), runbook universali (`content/library/`), template (`content/templates/`) e laboratori (`content/labs/`) erano distribuiti in sei cartelle indipendenti; aggiungere una nuova tecnologia richiedeva modifiche sparse in più moduli e non consentiva attivazione per workspace, override locali o import/export sicuro.

Decisione (`src-tauri/src/packs.rs`, decisione D-02):
1. **Unica gerarchia di contenuti**: tutti i contenuti integrati migrano in `content/packs/<id>/` (un solo `include_dir!`), preservando integralmente tutti i 259 identificativi preesistenti (verificato da test automatico di non regressione). Un pack collocato nel workspace in `packs/<id>/` con lo stesso id sostituisce quello integrato; `packs/` è esclusa dalla scansione grezza di `workspace::collect_md`.
2. **Manifest dichiarativo `pack.yaml`**: `apiVersion: stratum.io/v1`, `kind: TechnologyPack`, `deny_unknown_fields`. Distingue `packVersion`, `schemaVersion` (`1`), `minStratumVersion`, `contentVersion`, `validationStatus` (`draft` | `documentation-verified` | `lab-validated` | `review-required`) e `spec.supportedVersions` (mai inventate, con `verifiedAt` e fonte ufficiale). Nessuna cartella vuota obbligatoria; le capability dichiarate riflettono i contenuti reali.
3. **Attivazione per workspace, preservazione e rollback**: il campo opzionale `packs` in `stratum.yaml` registra i pack attivi (assente nei workspace v1.x/v2.x, dove restano attivi di default i 12 pack migrati; i nuovi pack come `keycloak` sono opzionali e attivabili dal Technology Catalog). Alla prima attivazione o disattivazione la lista dei pack attivi viene **fissata** in `stratum.yaml`: da quel momento i pack che diventano attivi di default con gli aggiornamenti dell'app non si attivano da soli in quel workspace e vanno attivati dal Catalog. Disattivare un pack non cancella mai i documenti o le personalizzazioni del workspace né invalida le architetture esistenti (la validazione dei nodi riconosce i componenti dei pack attivi, quindi un'architettura non convalida contro un pack personalizzato disattivato). Aggiornamenti e importazioni locali salvano la versione precedente in `packs/.history/<id>/` (e non in `.stratum/`, che i backup escludono) per consentire il rollback anche dopo un ripristino del workspace. Il checksum SHA-256 dei pacchetti esportati rileva alterazioni e corruzione ma non attesta l'autore: l'app segnala «verificato» solo quando un checksum era presente e coincide, e rifiuta un file di checksum privo di hash.
4. **Sicurezza e integrità**: il loader è puramente dichiarativo e non esegue mai script. Verifica path traversal, percorsi assoluti/UNC, symlink/junction, limiti di dimensione e numero di file (500 file, 2 MiB/file, 16 MiB totali), allowlist di estensioni testuali (blocco di `.sh`, `.ps1`, `.bat`, `.exe`, `.py`, `.js`, `.wasm`… e di `.env`, `.key`, `.pem`, `.tfstate`, `kubeconfig`), `secrets::scan`, URL `https://`, dipendenze, riferimenti e integrità SHA-256 (`contentHash`).

Conseguenze: nessuna duplicazione dei meccanismi di caricamento; l'attivazione di un pack (es. `keycloak`) popola automaticamente palette, comandi, Academy, glossario, runbook, template, ricerca FTS5 e Technology Dashboard; nessun contenuto malevolo o non verificato può eseguire codice all'importazione.

## AD-026 — Gruppi come entità di primo livello, semantica di propagazione per tipo di relazione, sinonimi nell'indice

Contesto: la specifica 3.0 chiede gerarchie (Cloud → Cluster → Namespace…, §11.6), relazioni che distinguano contenimento logico, controllo e scheduling (§11.8), una legenda (§11.9–11.10) e una palette comandi con acronimi (§5.5), senza migrazioni distruttive dei workspace 2.x.

Decisione: i gruppi sono una lista `groups` del frontmatter (`id`, `name`, `kind`, `parent`, `position`, `width`, `height`, `collapsed`) separata dai nodi; l'appartenenza sta sul nodo (`group`) e sul gruppo figlio (`parent`). Le posizioni restano assolute nel modello (il canvas converte in coordinate relative per i sub-flow XYFlow), così export SVG, layout e diff non dipendono dalla gerarchia. Le regole di annidamento sono una tabella fissa `GROUP_KINDS` in `architecture.rs` (duplicata in `GROUP_PARENTS` per l'interfaccia), con profondità massima 8 e niente cicli. Posizione, dimensioni e compressione sono layout (esclusi dal diff); `group` e `parent` sono modifiche. Il guasto di un gruppo è il guasto simultaneo del suo contenuto. Ogni tipo di relazione dichiara se propaga il guasto (`NON_PROPAGATING` in TS) e se genera una connessione applicativa (`NOT_PROPAGATING` in `config.rs`): *controls* non propaga, *schedules* propaga ma non crea variabili d'ambiente. I sinonimi della ricerca sono gruppi fissi di equivalenze in `index.rs` (`SYNONYMS`), mai inferiti dai nomi delle risorse.

Conseguenze: workspace 2.x aperti senza migrazione (`groups` assente = nessun gruppo); un'unica fonte di verità per la validazione in Rust; le liste di tipi vanno aggiornate insieme in quattro punti (`RELATION_KINDS`, `RELATION_LABEL`, `NON_PROPAGATING`, `NOT_PROPAGATING`), coperti da test. Livelli L0–L5 e drill-down restano fuori da M1.1.

## AD-028 — Recovery & Reliability Engineering: Backup avanzato, DR Plan, Drift epistemico e Capacity/FinOps (M7)

Contesto: Backup & DR copriva solo PostgreSQL e MongoDB (6 metodi) senza distinzione formale tra stime e valori misurati né confronto tra tempi di recupero delle classi di storage e RTO; mancavano un Piano DR con grafo di dipendenze di ripristino, l'analisi di drift multi-sorgente con impatto sui documenti operativi e un modulo Capacity Planning / FinOps con provenienza verificabile dei listini.

Decisione (M7, WP-7.1..WP-7.5 — AD-027 riservata a M5 `feature/docker-image-studio`):
1. **Backup Strategy Designer esteso (`dr.rs`)**: esteso in modo retro-compatibile a 7 tecnologie (`postgresql`, `mongodb`, `kubernetes`, `rabbitmq`, `redis`, `keycloak`, `terraform`), 16 metodi e 9 classi di storage con finestra di recupero (`retrieval_minutes`). Aggiunge campi opzionali (`replica_only`, `rpo_estimate_minutes`, `cross_region`, `cross_account`, `granularity`, `consistency`, `version_compatibility`, `access_control`, `backup_verification`) così le strategie v1.x/v2.x restano valide senza migrazione. Regole bloccanti/esplicite: una replica (`replica_only: true`) produce sempre una lacuna `critical` (`replica-not-backup`); una classe di storage con tempo di recupero superiore all'RTO obiettivo (es. Glacier Deep Archive 12–48h contro RTO 60 min) produce una lacuna `high` (`storage-rto-mismatch`); `keycloak-realm-export` avvisa sempre che non sostituisce il backup del database; la valutazione distingue sempre *Target*, *Stima* e *Misurato* (solo da report `BVR-*`).
2. **Disaster Recovery Plan e Recovery Dependency Graph (`recovery.rs`)**: i piani `DRP-NNN` sono salvati come JSON atomici in `dr-plans/<id>.json` (esclusi da `NOT_DOCUMENTS` per la scansione Markdown ma inclusi automaticamente nei backup del workspace) con scansione segreti su tutti i valori stringa. Il grafo di ripristino inverte le relazioni di dipendenza dell'architettura (escludendo telemetria, log, backup e `controls`), assegna 8 tier infrastrutturali canonici (Rete/DNS → Identità infra/Secret → Storage/Cluster → Database → Servizi Identità come Keycloak → Messaging/Cache → Servizi Core → Edge/Ingress), ordina con Kahn topological sort, consente riordino manuale (`custom_order`) e rileva 6 classi di rischi: dipendenze circolari (`circular-dependency`), repository backup auto-dipendente o bootstrap circolare (`self-dependent-backup`, `bootstrap-dependency`), nodi stateful senza strategia di backup (`unbacked-stateful`), backup non verificati (`unverified-backup`), inversioni nell'ordine manuale (`order-inversion`) e assenza di accessi break-glass (`missing-emergency-access`).
3. **Restore Validation Lab e Recovery Report §22.10 (`drlab.rs`)**: esteso con `redis-rdb` e `redis-aof` su container `redis:7-alpine` senza rete (`--network none`, stessi limiti CPU/RAM e cleanup dei lab esistenti) e con `k8s-reconstruct`, validazione dichiarativa rigorosamente offline dei manifest in `infrastructure/` (YAML + `k8s::lint_manifests` + `secrets::scan` + `kubeconform` se installato, senza mai contattare kubeconfig o API server). Il report `BVR-*` espone `version_binding`, `passed_checks`, `failed_checks`, `not_executed_checks`, `not_executed`, `deviations` e un banner esplicito che distingue la simulazione di laboratorio da una prova di restore in produzione.
4. **Architecture Drift & Impact Analysis (`drift.rs`)**: confronta in sola lettura 5 fonti (Architettura progettata, manifest YAML su disco in `infrastructure/`, Asset Inventory, stato Git in sola lettura via `git -C` e snapshot sanitizzati in `discovery/*.json`). Separa epistemicamente `drift` (contraddizione confermata tra fonti), `not-detected` (proprietà o fonte non rilevata/non osservata, mai mostrata come drift né come allineamento) e `aligned`. L'Impact Analysis individua runbook, SLO, strategie di backup, ADR e piani DR collegati a elementi con drift e li segnala come `Review required` (§19.6) senza mai riscrivere automaticamente procedure personalizzate.
5. **Capacity Planning & FinOps (`finops.rs`)**: piani `CAP-NNN` in `finops/<id>.json` (inclusi nei backup del workspace, bloccati se contengono segreti) con tab dedicato in *Product Governance*. Ogni workload e voce di costo dichiara `basis: "estimate" | "measured"`; ogni voce di costo impone provenienza completa (`source`, `region`, `currency`, `price_date` `YYYY-MM-DD`), calcola fabbisogno HA/picco/headroom/crescita storage e delta AS-IS vs TO-BE, e segnala listini obsoleti (> 180 giorni) o valute miste.

Conseguenze: nessuna rottura dei workspace v1.x/v2.x; `dr-plans/` e `finops/` rientrano automaticamente nei backup e sono protetti da `secrets::scan`; la ricostruzione Kubernetes non tocca mai cluster reali; le stime e le simulazioni restano sempre distinguibili da misure e prove reali.
