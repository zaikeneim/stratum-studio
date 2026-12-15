# Matrice delle funzionalità

Legenda: **sì** implementato e testato; **parziale** implementato in parte (dettaglio in nota); **no** assente. Nessuna voce è segnata come implementata se esiste solo come mockup.

| Area (specifica) | Funzione | Stato | Note |
|---|---|---|---|
| Architecture Studio | Canvas, zoom/pan, drag, auto-layout ELK | sì | React Flow |
| | Livelli L0–L5, drill-down | no | oggi C4 context/container/component |
| | Palette tecnologica dichiarativa | no | |
| | Relazioni tipizzate con protocollo/porta/cifratura | parziale | `label` + `technology` |
| | AS-IS/TO-BE, baseline, confronto | sì | |
| | Snapshot immutabili, branch, ripristino | parziale | baseline + Git |
| | Assessment deterministico contestuale | parziale | 6 regole |
| | Undo/redo, minimap, export diagrammi | no | |
| Discovery | Connettori read-only K8s, Rancher, AWS, PG, Mongo, RabbitMQ, SonarQube | sì | |
| | Import CSV/JSON/YAML inventario | sì | |
| | Import Compose, Helm, Terraform plan, Prometheus, Grafana | no | |
| Command Studio | Catalogo comandi con metadati | **sì (v1.1)** | |
| | Parametri dall'inventario | **sì (v1.1)** | |
| | Export Bash/PowerShell/Markdown | **sì (v1.1)** | |
| | Esecuzione | no | per scelta (AD-003) |
| Configuration Studio | Editor Monaco, lint K8s, render Helm, grafo Terraform | sì | |
| | Generazione dal modello | no | |
| Backup & DR | Backup workspace | sì | |
| | Strategie, confronto, validation lab | no | |
| Runbook | Editor, versioni, validazione | sì | |
| | Libreria universale | parziale | 2 procedure |
| | Alberi decisionali | no | |
| Export | PDF A5, A4, booklet A4→A5 | sì | |
| | PDF A4 2-up | **sì (v1.1)** | |
| | Markdown, HTML, DOCX, bundle | no | i file del workspace sono già Markdown |
| Lab | kind: HTTP 503, OOMKilled | sì | |
| | Compose, K3d, scenari aggiuntivi | no | |
| Governance | Backlog, RACI, rischi, ADR, onboarding, report | sì | |
| | Post-mortem, readiness review | no | |
| Academy | 12 percorsi | parziale | 1 lezione |
| Glossario | Termini con collegamenti | parziale | 1 termine |
| Sicurezza | Portachiavi, audit, sanitizzazione, CSP, read-only | sì | |
| Portabilità | Installer Windows, CI 3 OS | sì | macOS/Linux non provati su macchina reale |
| UX | Ricerca globale Ctrl K | sì | |
| | Dark mode, inspector contestuale | no | |
