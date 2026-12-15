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
