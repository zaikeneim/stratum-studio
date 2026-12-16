# Verifica v2.0

Data: 2026-12-16. Windows 11, Docker Desktop 29.9.3.

| Controllo | Esito |
|---|---|
| `cargo test --lib` | 131 superati, 6 ignorati |
| `cargo clippy --lib --tests -- -D warnings` | pulito |
| `npm test` (Vitest) | 72 superati |
| `npm run build` (`tsc --noEmit && vite build`) | ok |
| `npm run test:desktop` (app reale, 15 spec) | 61 superati |

Versione 2.0.0 già impostata durante la suite completa.

## Cosa copre

- **5 progetti dimostrativi preinstallati** (`ecommerce-eks`, `fintech-dr`, `legacy-modernization`, `observability-sre`, `event-driven-pipeline`): tutti e 5 elencati nella schermata iniziale; ciascuno creato e aperto nei test unitari con `issues.is_empty()` e `ecommerce-eks` aperto e navigato nell'app reale.
- **Academy estesa e Glossario**: tutti i 12 percorsi popolati con lezioni pratiche (13 lezioni totali, tutte valide allo schema); glossario esteso a 8 termini operativi chiave (verificati sia nei test unitari di `workspace::create` sia nell'app reale).
- **Dark Mode**: selettore `Chiaro` / `Scuro` / `Sistema` nella barra laterale e nella schermata iniziale, applicazione di `html.dark`, persistenza in `localStorage` dopo ricaricamento, sincronizzazione con Monaco (`vs-dark`) e React Flow.
- **Environment Doctor completo**: ispezione reale degli 8 strumenti CLI (`docker`, `docker compose`, `kind`, `kubectl`, `helm`, `terraform`, `aws`, `git`), stato e risorse del demone Docker e cache locale delle 5 immagini container dei laboratori.
- **Connettori Prometheus e Grafana (sola lettura)**:
  - Unit test e test desktop contro stub HTTP su loopback: Prometheus legge `/api/v1/status/buildinfo`, `/api/v1/targets?state=active`, `/api/v1/rules` (segnalando target `down` e alert `firing`, senza etichette segrete); Grafana legge `/api/health`, `/api/datasources`, `/api/search?type=dash-db&limit=200`, `/api/v1/provisioning/alert-rules` con Bearer token dal portachiavi (rimosso all'eliminazione della connessione), escludendo `basicAuthPassword` e `secureJsonData`, e segnalando datasource remote in chiaro HTTP.
- **Import Markdown (`.md`), Word (`.docx`) e PDF (`.pdf`) + template scaricabili**:
  - Finestra *Importa documenti & Template* con scelta tipologia (`procedure`, `asset`, `risk`, `term`), regole dei campi e download template in `.md`, `.docx`, `.pdf`, `.yaml`, `.csv`.
  - Round-trip verificato in unit test su tutte le 20 combinazioni (`4 tipologie × 5 formati`) e nell'app desktop su PDF (procedure, glossario), DOCX (asset) e Markdown (rischi), con rimozione di eventuali chiavi segrete e senza sovrascrittura di file esistenti.

## Non verificato o limiti noti

- I connettori Prometheus e Grafana sono stati verificati su API stub HTTP su loopback; la prima lettura su un server remoto va eseguita con HTTPS e token di sola lettura (`Viewer` su Grafana).
- Build release e installer MSI/NSIS non generati in questa sessione (`npm run tauri build` disponibile localmente e in CI).
