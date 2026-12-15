# Changelog

Formato: [Keep a Changelog](https://keepachangelog.com/it/1.1.0/). Versioni: [SemVer](https://semver.org/lang/it/).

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
