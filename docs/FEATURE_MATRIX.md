# Matrice delle funzionalità

Legenda: **sì** implementato e testato; **parziale** implementato in parte (dettaglio in nota); **no** assente. Nessuna voce è segnata come implementata se esiste solo come mockup.

| Area (specifica) | Funzione | Stato | Note |
|---|---|---|---|
| Architecture Studio | Canvas, zoom/pan, drag, auto-layout ELK | sì | React Flow |
| | Livelli L0–L5, drill-down | no | oggi C4 context/container/component |
| | Palette tecnologica dichiarativa | **sì (v1.2)** | 99 componenti in 6 categorie, proprietà tipizzate |
| | Relazioni tipizzate con protocollo/porta/cifratura | **sì (v1.2)** | 14 tipi, porta, autenticazione, cifratura, criticità |
| | Blast radius | **sì (v1.2)** | transitivo, sulle relazioni modellate |
| | AS-IS/TO-BE, baseline, confronto | sì | v1.2: overlay visuale, rischi introdotti e mitigati |
| | Snapshot immutabili, branch, promozione controllata | **sì (v1.2)** | ripristino di uno snapshot: crearne un'alternativa TO-BE e promuoverla |
| | Assessment deterministico contestuale | parziale | 8 regole (v1.2: collegamenti non cifrati, monitoraggio non modellato) |
| | Undo/redo, minimap | **sì (v1.2)** | |
| | Export diagrammi SVG/PNG | **sì (v1.2)** | dal modello salvato, font inclusi |
| | Selezione multipla, raggruppamento, container gerarchici, annotazioni, template, modalità presentazione | no | |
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
