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

