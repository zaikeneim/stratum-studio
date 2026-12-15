# Verifica v1.0 Production Release

Data: 2026-12-15. Windows 11, Docker Desktop 29.9.3, kind v0.33.0, kubectl 1.36.1, Node 24.17, Rust stable.

## Esiti

| Controllo | Esito |
|---|---|
| `cargo test --lib` | 80 passati, 4 ignorati (test live dei connettori); compresi i 3 nuovi test del backup |
| `cargo clippy --lib --tests -- -D warnings` | pulito |
| `npm test` | 48 passati |
| `tsc --noEmit`, `npm run build` | ok |
| `npm run tauri build` | `Stratum Studio_1.0.0_x64-setup.exe` (NSIS per utente, 21,3 MiB) e `Stratum Studio_1.0.0_x64_en-US.msi` (29,8 MiB); profilo release con LTO |
| `npm run test:desktop` | 24 passati e 1 fallito in 5,8 min; il test fallito è il laboratorio HTTP 503, rieseguito subito dopo da solo: 3 su 3 passati (4,4 min). In totale 26 test desktop verdi, con la nuova CSP (Monaco, React Flow, eventi del laboratorio) |
| Container `stratum-e2e-*`, voci `stratum-studio-*` nel portachiavi dopo i test | nessuno |

## Cosa provano i test del backup

- Rust: il backup di un workspace aziendale contiene `stratum.yaml`, documenti, `infrastructure/`, `audit/`; non contiene `.stratum/`, `.git/`, `.terraform/`, né il contenuto di state, plan, tfvars e `.env` (verificato sui byte dell'archivio). Il ripristino in una cartella nuova riapre il workspace con tipo `company` e file identici.
- Rust: archivi costruiti a mano con `../`, `C:/`, file `.tfstate`, file non dichiarati, contenuto alterato, file mancanti, manifest assente, dimensione dichiarata oltre il limite, file non zip: tutti rifiutati, senza lasciare la cartella di destinazione.
- Rust: nessun ripristino in una cartella non vuota; nessun backup dentro il workspace; solo `.zip`.
- Desktop (app reale, IPC Tauri): backup di un workspace con asset, modulo Terraform, state e `.env`; i valori segreti non compaiono nell'archivio; ripristino rifiutato sul workspace esistente; ripristino in una cartella nuova, app riaperta sulla copia, asset ritrovato dalla ricerca.

## Nota sul test del laboratorio

Nel primo giro con Docker appena avviato il test HTTP 503 è fallito con la pagina spostata su un'altra area (poi, in un secondo tentativo, con il workspace riaperto). L'audit mostra che il backend aveva completato ogni passo nei tempi. Il comportamento non si riproduce con uno script di diagnosi che esegue gli stessi passi e registra navigazioni, crash ed errori della pagina (nessuno), né nella riesecuzione della suite del laboratorio. La finestra dell'app di test è visibile sul desktop (Tauri la mostra anche se avviata nascosta), quindi un'interazione manuale durante la suite è la spiegazione più probabile. Non è stata fatta alcuna modifica per questo.

## Non verificato qui

- Installer macOS e Linux e firma del codice: la pipeline `release.yml` è pronta ma richiede un repository GitHub e i certificati (Authenticode, Apple Developer ID). Le build "firmate su 3 OS" del criterio originale si ottengono configurando quei segreti.
- `ci.yml` non è stato eseguito: non c'è un remote. `cargo audit` gira in CI; in locale non è installato.
- Installazione dell'installer NSIS su una macchina pulita: da fare prima della pubblicazione (docs/RELEASE.md §5).
