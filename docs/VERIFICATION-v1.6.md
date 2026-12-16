# Verifica v1.6

Data: 2026-12-16. Windows 11, Docker Desktop 29.9.3, Docker Compose 5.7.0.

| Controllo | Esito |
|---|---|
| `cargo test --lib` | 117 superati, 6 ignorati |
| `cargo test --lib vlab -- --include-ignored` (Docker reale, 5 scenari) | 5 superati |
| `cargo clippy --lib --tests -- -D warnings` | pulito |
| `npm test` (Vitest) | 67 superati |
| `npm run build` (`tsc --noEmit && vite build`) | ok |
| `npm run test:desktop` (app reale, tutte le spec) | 52 superati |

Versione 1.6.0 già impostata durante la suite completa.

## Cosa copre

- Catalogo dei 5 scenari di fault injection (`instance-crash`, `instance-loss`, `dependency-down`, `network-partition`, `latency` simulata) e selezione dei soli elementi avviabili della vista (`vlab_targets`), con elenco degli elementi non avviati (es. Grafana) e rifiuto di input fuori soglia, scenari sconosciuti e confronto senza baseline sia dal form sia dal backend.
- Topologia generata su Docker Compose confinata: rete `lab` con `internal: true`, unico servizio esposto `edge` su `127.0.0.1` (porta effimera), sostituto applicativo `node:24-alpine` (`read_only`, `no-new-privileges`, `restart: on-failure`, repliche dal modello), immagini ufficiali vuote per database e broker con password effimera generata per l'esecuzione e mai scritta nel report.
- Esecuzione reale su container (`cargo test --lib vlab -- --include-ignored` e `tests/desktop/validation.spec.ts`):
  - `instance-loss` su AS-IS (1 replica) vs TO-BE (2 repliche): 0% di disponibilità durante il guasto su AS-IS (recupero 0.5 s, esito `partial`) contro 100% su TO-BE (recupero 0 s, p95 ~17 ms, esito `passed`), sezione `## Confronto` nel report `VLR-001`.
  - `dependency-down` su PostgreSQL: disponibilità 100% nel riferimento, 0% durante il guasto, recupero dopo `docker start`.
  - `instance-crash`, `network-partition` (disconnessione e riconnessione con alias di servizio) e `latency` (400 ms simulati, esito `partial` quando la p95 supera la soglia): verificati su Docker reale.
- Report `VLR-NNN` (`validation_report` in `validation-reports/`): generato solo dal laboratorio, rifiutato in modifica da `doc_save`, con limiti di livello 4, log dei comandi e audit in `audit/vlab-YYYY-MM.jsonl`. Una modifica successiva alla vista rende i report *obsoleti* (`stale: true`).
- Pulizia: nessun container (`label=stratum.vlab`) né rete (`stratum-vlab-*`) residui al termine dei test.

## Non verificato o limiti noti

- Livello di validazione 4 (integrazione locale su Docker Compose): non verifica il codice reale delle applicazioni, né staging o produzione (livelli 5–6).
- Database e broker vengono avviati come istanze singole vuote: replica, failover e prestazioni dei dati non sono riprodotti.
- Il bilanciamento tra repliche avviene lato client tramite DNS di Compose, non tramite Service Kubernetes o load balancer reale.
- Il client di misura è sequenziale (una richiesta ogni 250 ms): il throughput indica la capacità di risposta durante il guasto, non un test di carico.
- Lo scenario `latency` inietta il ritardo dentro il sostituto applicativo (dichiarato *simulato* in UI e nel report), non a livello di rete (`tc`/`netem`).
- Build release e installer non rifatti per la v1.6.
