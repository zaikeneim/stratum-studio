# Verifica v1.7

Data: 2026-12-16. Windows 11, Docker Desktop 29.9.3.

| Controllo | Esito |
|---|---|
| `cargo test --lib` | 125 superati, 6 ignorati |
| `cargo clippy --lib --tests -- -D warnings` | pulito |
| `npm test` (Vitest) | 70 superati |
| `npm run build` (`tsc --noEmit && vite build`) | ok |
| `npm run test:desktop` (app reale, 14 spec) | 56 superati |

Versione 1.7.0 già impostata durante la suite completa.

## Cosa copre

- **Migration Studio** (`MIG-NNN` in `migrations/`): creazione e salvataggio del piano di migrazione con strategia (`canary`, `blue-green`, `strangler-fig`, `parallel-run`, `expand-contract`, `big-bang`), fasi di cutover con durata/verifica/rollback, abort trigger e controlli Go/No-Go; spunta live persistita nel file, calcolo durata e prontezza (`not-ready` → `ready`), rilievi su rollback mancanti, Go/No-Go incompleti, validazione architetturale, backup non verificati e rischi critici.
- **Observability Studio** (`SLO-NNN` in `observability/`): calcolo error budget (0.1%, 43.2 min su 30 giorni per 99.9%) e politiche multi-window burn-rate (14.4×, 6×, 1×), generazione YAML Prometheus Alert Rules e OpenTelemetry Collector senza segreti, tabella di copertura Golden Signals per asset.
- **Production Readiness Review** (`PRR-NNN` in `readiness/`, tab *Readiness Review* in Product Governance): checklist sui 6 pilastri, deroghe con motivazione obbligatoria, sintesi automatica delle evidenze reali dal workspace (SLO, runbook approvati, piano di migrazione, strategia backup) e verdetto deterministico (`blocked` finché esistono controlli bloccanti).
- **Export Builder, DOCX e Document Bundle sanitizzato**:
  - Export `.docx` (OOXML generato in-process con `zip`) da *Runbook Studio* e da *Export Builder*.
  - Export Document Bundle `.zip` con `manifest.json` (hash per file e report di sanitizzazione), `README.md`, `document.md`, `document.html`, `document.docx`, `document.pdf`, sorgenti sanitizzati `docs/` e diagrammi `diagrams/*.svg`.
  - Sanitizzazione (`standard` e `strict`): verificata redazione di segreti, IP/CIDR (loopback preservato), host interni, email, account AWS negli ARN e percorsi locali, con conteggi esatti nel report.

## Non verificato o limiti noti

- I file `.docx` sono verificati strutturalmente come archivi OOXML validi con `word/document.xml`, `word/styles.xml`, `[Content_Types].xml` e relazioni; non sono stati aperti automaticamente in Microsoft Word o LibreOffice.
- Gli snippet Prometheus Alert Rules e OpenTelemetry Collector sono generati dal modello e verificati testualmente, non applicati contro un'istanza Prometheus/OTel live (i connettori live Prometheus/Grafana sono previsti in v2.0).
- Build release e installer non rifatti per la v1.7.
