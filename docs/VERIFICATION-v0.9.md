# Verifica v0.9 Connettori

Data: 2026-12-15. Windows 11, Docker Desktop 29.9.3, PostgreSQL 17.12, MongoDB 8.0, RabbitMQ 3.13 (container temporanei).

## Esiti

| Controllo | Esito |
|---|---|
| `cargo test --lib` | 77 passati, 4 ignorati (test live); compresa la cancellazione reale delle letture PostgreSQL e MongoDB contro un server muto |
| `cargo test --lib -- --ignored live_` contro PostgreSQL 17, MongoDB 8.0 (replica set), RabbitMQ 3.13 | 3 passati; PostgreSQL con password con spazi iniziali e finali |
| `cargo clippy --lib --tests -- -D warnings` | pulito |
| `npm test` | 48 passati |
| `tsc --noEmit`, `npm run build` | ok |
| `npm audit --omit=dev` | 0 vulnerabilità |
| `npm run test:desktop` | 25 passati (5,2 min), compresi i 5 nuovi test dei connettori; container con etichetta di esecuzione e porte casuali |
| Portachiavi dopo i test | nessuna voce `stratum-studio-*` |
| Container `stratum-e2e-*` dopo i test | rimossi |

## Cosa provano i test desktop dei connettori

- PostgreSQL letto con un ruolo `pg_monitor` (password nel portachiavi); rilievi `archive_mode` e repliche; import di un asset `database` con `source_ref` e versione.
- MongoDB replica set senza autenticazione; rilievo sui membri votanti; import.
- RabbitMQ con utente di monitoraggio: backlog di 1100 messaggi senza consumer, coda senza dead-letter exchange, nodo singolo.
- Rancher (API simulata su loopback): cluster, progetti, stato non `active`; tutte le richieste `GET` con Bearer.
- AWS senza CLI: errore chiaro, nessun risultato salvato.
- Rifiuto di TLS disattivato verso host remoti e di credenziali nella connection string MongoDB.
- Nessuna password o token in `connections.yaml`, risultati, audit o inventario; eliminazione delle connessioni e delle credenziali.

## Revisione indipendente

Una revisione in sola lettura (Codex) ha segnalato otto rilievi bloccanti o correttivi: bypass TLS MongoDB, collisione di id tra account AWS, path traversal sul risultato, paginazione Rancher, password con spazi, fine supporto PostgreSQL 14, letture parziali, concorrenza. Un nono rilievo riguardava risorse dei test e scadenze dei comandi: container di proprietà della singola esecuzione, salto solo senza Docker, scadenza di 120 s per le letture PostgreSQL e MongoDB con cancellazione effettiva (driver async su un runtime posseduto dalla lettura). Un ulteriore controllo ha chiuso `authMechanismProperties` percent-codificata. Tutti corretti e coperti da test (SPEC §4.9 Concorrenza, §4.10, §9.8).

## Limiti dichiarati

- AWS: parsing e regole verificati su JSON reali dei comandi e sull'assenza della CLI, non contro un account AWS.
- Rancher: verificato su un'API simulata, non su un server Rancher.
- MongoDB con autenticazione: non provata end-to-end (il test desktop usa un replica set senza utenti).
- PostgreSQL con TLS: verificato il rifiuto verso un server senza SSL, non una connessione TLS riuscita con certificato.
