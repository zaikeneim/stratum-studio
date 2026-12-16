# Roadmap di implementazione

Fasi della nuova specifica mappate su release. Ogni release consegna funzioni verticali complete, test e verifica; niente schermate segnaposto.

| Release | Fase | Contenuto | Stato |
|---|---|---|---|
| v1.0 | — | baseline: tutte le aree v0.1–v0.9, backup workspace, installer | fatto |
| **v1.1** | 0 + 1 (parte) | assessment e documenti; **Command Studio** (catalogo dichiarativo, parametri dall'inventario, rischio a 4 livelli, export Bash/PowerShell/Markdown); export PDF **A4 2-up** | completata |
| **v1.2** | 1 | Architecture Studio: palette tecnologica dichiarativa, relazioni tipizzate (protocollo, porta, cifratura, criticità), blast radius, snapshot AS-IS immutabili e branch TO-BE con promozione controllata, rischi introdotti/mitigati nel confronto, undo/redo, minimap, export SVG/PNG, link a Command Studio | completata |
| **v1.3** | 1 | Runbook Library universale (prima ondata: Kubernetes, PostgreSQL, MongoDB, RabbitMQ, Helm, AWS, Linux, incident), alberi decisionali interattivi, tipologie e stati di approvazione, export Markdown/HTML offline | completata: 18 runbook in bozza, da verificare in laboratorio |
| **v1.4** | 3 | Backup & DR Studio: strategie per PostgreSQL e MongoDB, confronto, Backup Validation Lab su container con RPO/RTO misurati e report | completata: 3 scenari eseguiti su container (pg_dump, PITR, mongodump --oplog) |
| **v1.5** | 2 | Configuration Studio dal modello (Kubernetes, Helm, Compose), import Compose/Helm/Terraform plan JSON, validazione statica | completata: anche import di YAML Kubernetes e `docker compose config` |
| **v1.6** | 4 | Architecture Validation Lab: scenari di fault injection, confronto AS-IS/TO-BE con metriche | completata: 5 scenari eseguiti su Docker Compose, confronto AS-IS/TO-BE, report `VLR-…` |
| **v1.7** | 5 | Migration Studio, Observability Studio, readiness review, Export Builder e Document Bundle sanitizzato, DOCX | completata |
| **v2.0** | 6 | demo preinstallate, Academy estesa, dark mode, Environment Doctor completo, connettori Prometheus/Grafana | completata |

Criterio di uscita di ogni release: criteri di accettazione in SPEC, `cargo test`, `npm test`, build e test desktop verdi, documento `docs/VERIFICATION-vX.Y.md`.
