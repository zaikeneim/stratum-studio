# Changelog

Formato: [Keep a Changelog](https://keepachangelog.com/it/1.1.0/). Versioni: [SemVer](https://semver.org/lang/it/).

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
