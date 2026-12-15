---
id: "UNI-PG-002"
kind: "procedure"
runbook_type: "universal"
approval: "under-review"
validation: "draft"
version: "0.1.0"
last_reviewed: "2026-12-15"
title: "Restore PostgreSQL in ambiente isolato e verifica"
domain: "postgresql/restore"
category: "dr"
risk: "destructive"
environments: ["lab", "dev", "staging"]
versions: ["PostgreSQL 13+"]
tech: ["postgresql"]
tags: ["pg_restore", "restore", "verifica"]
permissions: ["CREATEDB o superuser sull'istanza di destinazione isolata"]
prerequisites: ["Istanza di destinazione isolata, mai quella di produzione", "Backup e globali prodotti con UNI-PG-001"]
rollback: "Eliminare il database di prova: DROP DATABASE <db_restore>; sull'istanza isolata."
sources: [{"title": "PostgreSQL docs — pg_restore", "url": "https://www.postgresql.org/docs/current/app-pgrestore.html"}, {"title": "PostgreSQL docs — Restoring the Dump", "url": "https://www.postgresql.org/docs/current/backup-dump.html#BACKUP-DUMP-RESTORE"}]
---

## Scopo

Dimostrare che un backup logico si ripristina davvero, misurando il tempo e verificando i dati.

## Quando usarla

Test periodico di restore, prova prima di una migrazione, recupero di dati cancellati per errore su una copia.

## Checklist preliminare

- [ ] Host di destinazione verificato due volte: **non** è produzione.
- [ ] Spazio disco almeno pari a 2–3 volte la dimensione del dump.
- [ ] Ora di inizio annotata per misurare l'RTO.

## Procedura

1. Oggetti globali (ruoli già esistenti generano errori innocui).

```
psql -h <host-isolato> -U <utente> -d postgres -f globals-<data>.sql
```

2. Database vuoto e restore in parallelo.

```
createdb -h <host-isolato> -U <utente> <db_restore>
pg_restore -h <host-isolato> -U <utente> -d <db_restore> -j 4 --no-owner --exit-on-error <db>-<data>.dump
```

3. Statistiche aggiornate per il planner.

```
psql -h <host-isolato> -U <utente> -d <db_restore> -c "ANALYZE;"
```

4. Verifica: conteggi delle tabelle principali a confronto con l'origine al momento del backup.

```
psql -h <host-isolato> -U <utente> -d <db_restore> -c "SELECT relname, n_live_tup FROM pg_stat_user_tables ORDER BY n_live_tup DESC LIMIT 20;"
```

## Output atteso e interpretazione

- `pg_restore` senza errori con `--exit-on-error`: restore completo.
- `n_live_tup` è una stima: per un confronto esatto usare `SELECT count(*)` sulle tabelle critiche.
- Durata dall'inizio al primo controllo funzionale superato: RTO misurato per questo metodo e questa dimensione.

## Errori frequenti

- Eseguire il restore sull'host sbagliato.
- Ignorare gli errori senza `--exit-on-error` e considerare riuscito un restore parziale.
- Dimenticare estensioni installate nell'origine (`CREATE EXTENSION` fallisce se il pacchetto manca).

## Verifiche finali e criteri di successo

- [ ] Restore senza errori.
- [ ] Conteggi delle tabelle critiche uguali all'origine al momento del backup.
- [ ] Una query applicativa significativa restituisce dati attesi.
- [ ] Tempo di restore registrato con dimensione del dataset e risorse dell'istanza.

## Rollback

`DROP DATABASE <db_restore>;` sull'istanza isolata. Nessun effetto sull'origine.

## Escalation

DBA se il restore fallisce: un backup che non si ripristina va segnalato subito come rischio aperto.
