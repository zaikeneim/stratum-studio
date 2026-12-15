# Verifica v1.4

Data: 2026-12-15. Windows 11, Docker Desktop 29.9.3 (24 CPU, ~16.6 GB), immagini `postgres:17` (17.12) e `mongo:8.0`.

| Controllo | Esito |
|---|---|
| `cargo test --lib` | 103 superati, 5 ignorati |
| `cargo test --lib drlab -- --ignored` (container reali, 3 scenari) | 1 superato (35 s) |
| `cargo clippy --lib --tests -D warnings` | pulito |
| `npm test` (Vitest) | 61 superati |
| `tsc --noEmit` | ok |
| `npm run test:desktop` (app reale, tutte le spec, laboratori compresi) | 45 superati |

La suite desktop completa è partita mentre veniva aumentata la versione a 1.4.0. Dopo l'aumento sono stati rieseguiti test Rust, clippy, tsc e Vitest. Dopo ogni esecuzione non restano container né volumi con label `stratum.drlab`.

## Cosa copre

- Strategia: validazione di id, compatibilità fra tecnologia e metodo, obiettivi positivi, `log_interval_minutes` solo per i metodi continui, booleani, interi, testi. Creazione dall'editor con campo sì/no.
- Valutazione: RPO teorico, copie conservate, storage con la crescita, 3-2-1, rilievi. Stati *non verificata*, *verificata*, *parziale*, *fallita*, *obsoleta* (impronta cambiata), *scaduta*; la data della prossima verifica tiene conto degli anni bisestili.
- Laboratorio reale, dataset di 1 000 ordini, in un run desktop:

  | Scenario | Esito | RPO osservato | RTO misurato | Scritture perse |
  |---|---|---|---|---|
  | pg_dump (strategia con dump giornaliero e RPO di 60 min) | parziale | 2.7 s | 1.1 s | 5 su 5 dopo il backup |
  | pg_basebackup + WAL, recovery a un istante | superato | 0.3 s | 3.7 s | 0 |
  | mongodump --oplog | superato | 3.2 s | 1.7 s | 5 su 5 dopo il backup |

  Conteggi, checksum ordinati, integrità referenziale, indici, permessi (PostgreSQL), test funzionale e messaggio *recovery stopping before commit* (PITR) verificati. L'esito parziale del dump dipende dal progetto: un dump ogni 24 ore non rispetta un RPO di 60 minuti, anche se il restore riesce. I tempi sono di questo run e cambiano fra esecuzioni.
- Report: generato con id successivo, non modificabile (`doc_save` rifiutato), obsoleto dopo una modifica alla frequenza. Un metodo non coperto e una dimensione di dataset non prevista sono rifiutati prima di avviare container. L'audit `drlab` ha una riga per comando.
- Confronto: strategie della stessa tecnologia o tutte, con stato di verifica, RPO teorico e osservato, RTO stimato e misurato.

## Non verificato o limiti noti

- Dataset da 10 000 a 1 000 000 righe disponibili nell'interfaccia ma non eseguiti nei test automatici (solo 1 000 righe).
- Il backup sta nello stesso container o volume del database: il test valida procedura, integrità e tempi, non la separazione dello storage, la cifratura né la copia fuori sede.
- L'RTO non include il provisioning di nuova infrastruttura. L'RPO osservato descrive un backup appena eseguito; per il caso peggiore conta l'RPO di progetto.
- Il laboratorio non copre snapshot gestiti (RDS, Atlas), snapshot di filesystem, sharded cluster MongoDB, utenti e ruoli MongoDB, restore in un ambiente diverso, pgBackRest e Barman.
- Il Backup Strategy Designer non copre Kubernetes, RabbitMQ, Redis, Terraform e S3/Glacier. I costi sono dichiarati, non calcolati.
- Build release e installer non rifatti per la v1.4.
