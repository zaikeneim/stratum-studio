# Verifica v1.3

Data: 2026-12-15. Windows 11, Docker Desktop in esecuzione.

| Controllo | Esito |
|---|---|
| `cargo test --lib` | 99 superati, 4 ignorati |
| `cargo clippy --lib --tests -D warnings` | pulito |
| `npm test` (Vitest) | 58 superati |
| `tsc --noEmit` | ok |
| `npm run test:desktop` (app reale, tutte le spec) | 40 superati |

La run desktop completa è stata eseguita prima dell'aumento di versione a 1.3.0; dopo sono cambiati solo numeri di versione e documentazione, e test Rust, clippy, tsc e Vitest sono stati rieseguiti.

## Cosa copre

- Libreria: 18 runbook caricati e validati (sezioni obbligatorie, fonti https, permessi, campi di revisione), almeno 2 per ciascuno degli 8 domini, 4 alberi decisionali, nessun TODO.
- Alberi decisionali: cicli, passi irraggiungibili, comandi sconosciuti, risposte senza `next`/`outcome` e `start` inesistente rifiutati; stampa a passi numerati senza ripetizioni. Nell'app: percorso con note, indietro, esito, apertura di Command Studio sulla tecnologia del comando.
- Copia nel workspace: id libero successivo, tipologia progetto, bozza, `derived_from`; la libreria resta universale e in sola lettura.
- Regole di approvazione e tipologia al salvataggio (unit test e IPC reale) e filtri nell'interfaccia.
- Export: HTML con CSP `default-src 'none'`, senza script né risorse remote, HTML grezzo e link `javascript:` neutralizzati, titolo con `<` e `>` escapato, capitoli nell'ordine richiesto; Markdown con capitoli e titoli abbassati di livello; PDF di runbook della libreria e del workspace insieme; estensione verificata.

## Non verificato o limiti noti

- **I runbook della libreria non sono stati eseguiti**: sono in stato *bozza*, scritti a partire dalla documentazione ufficiale citata, e il test ne verifica solo struttura e completezza. Comandi e interpretazioni vanno provati in laboratorio prima di dichiararli `lab-tested`.
- Domini della §12.1 non ancora coperti: EC2, S3/Glacier, AWS Backup, Rancher, Terraform, Docker, Redis, Node.js, Java/Spring Boot, PHP, SonarQube, Prometheus, Grafana, OpenTelemetry, ELK, Datadog, Vault, Argo CD, networking, security, DR e migration come manuali dedicati.
- Il percorso di un albero decisionale non viene salvato: si copia in Markdown.
- Gli alberi decisionali non si modificano dall'editor: si scrivono nel frontmatter (vedi [RUNBOOKS.md](RUNBOOKS.md)); l'editor li conserva.
- Non implementati: confronto e merge con una nuova versione della libreria, runbook impattati da modifiche all'architettura, generazione contestuale dal modello, DOCX, Export Builder, riordino dei capitoli dall'interfaccia.
- L'HTML non è stato aperto in un browser esterno durante i test: verificato sul contenuto del file.
- Build release e installer non rifatti per la v1.3.
