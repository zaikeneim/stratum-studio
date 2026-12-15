---
id: "UNI-PG-003"
kind: "procedure"
runbook_type: "universal"
approval: "under-review"
validation: "draft"
version: "0.1.0"
last_reviewed: "2026-12-15"
title: "Connessioni esaurite e lock in PostgreSQL"
domain: "postgresql/performance"
category: "triage"
risk: "read-only"
environments: ["lab", "dev", "staging", "prod"]
versions: ["PostgreSQL 13+"]
tech: ["postgresql"]
tags: ["connections", "locks", "pg_stat_activity"]
permissions: ["Membro di pg_monitor per vedere tutte le sessioni"]
prerequisites: ["Accesso psql all'istanza"]
rollback: "Non applicabile: procedura solo diagnostica."
sources: [{"title": "PostgreSQL docs — pg_stat_activity", "url": "https://www.postgresql.org/docs/current/monitoring-stats.html#MONITORING-PG-STAT-ACTIVITY-VIEW"}, {"title": "PostgreSQL docs — pg_locks", "url": "https://www.postgresql.org/docs/current/view-pg-locks.html"}]
decision_tree: {"title": "Database lento o connessioni rifiutate", "start": "conn", "nodes": [{"id": "conn", "question": "I client ricevono 'too many clients already' o 'remaining connection slots are reserved'?", "command": "pg-activity", "answers": [{"label": "Sì", "next": "idle"}, {"label": "No, le query sono lente", "next": "locks"}]}, {"id": "idle", "question": "La maggior parte delle sessioni è in stato 'idle in transaction'?", "command": "pg-activity", "answers": [{"label": "Sì", "outcome": "L'applicazione apre transazioni e non le chiude: correggere il codice; impostare idle_in_transaction_session_timeout."}, {"label": "No, molte sessioni idle", "outcome": "Pool di connessioni sovradimensionato o assente: ridurre il pool per istanza applicativa o introdurre PgBouncer."}]}, {"id": "locks", "question": "Ci sono sessioni in attesa di lock (wait_event_type = 'Lock')?", "command": "pg-locks", "answers": [{"label": "Sì", "outcome": "Individuare la sessione bloccante con pg_blocking_pids(); valutare con il team applicativo se attendere o terminarla (pg_cancel_backend prima di pg_terminate_backend)."}, {"label": "No", "outcome": "Lentezza non dovuta a lock: analizzare piani di esecuzione (EXPLAIN ANALYZE) e risorse dell'host."}]}]}
---

## Scopo

Capire se un degrado di PostgreSQL dipende da connessioni esaurite, transazioni lasciate aperte o lock.

## Quando usarla

Errori di connessione rifiutata, timeout applicativi, query che restano in attesa.

## Checklist preliminare

- [ ] Connessione di amministrazione disponibile (gli slot `superuser_reserved_connections` restano liberi per i superuser).

## Procedura

1. Sessioni per stato.

```
psql -h <host> -U <utente> -d <db> -c "SELECT state, count(*) FROM pg_stat_activity GROUP BY state ORDER BY 2 DESC;"
```

2. Limite configurato.

```
psql -h <host> -U <utente> -d <db> -c "SHOW max_connections;"
```

3. Sessioni bloccate e chi le blocca.

```
psql -h <host> -U <utente> -d <db> -c "SELECT pid, pg_blocking_pids(pid) AS bloccata_da, state, now()-xact_start AS durata, left(query,80) FROM pg_stat_activity WHERE cardinality(pg_blocking_pids(pid)) > 0;"
```

4. Transazioni più vecchie.

```
psql -h <host> -U <utente> -d <db> -c "SELECT pid, usename, application_name, state, now()-xact_start AS durata FROM pg_stat_activity WHERE xact_start IS NOT NULL ORDER BY xact_start LIMIT 10;"
```

## Output atteso e interpretazione

- Molte `idle in transaction` di lunga durata: transazioni non chiuse, che tengono lock e impediscono il VACUUM.
- `bloccata_da` non vuoto: catena di lock; la radice è il pid che non è a sua volta bloccato.

## Errori frequenti

- Terminare sessioni senza sapere cosa fanno: si annulla lavoro applicativo.
- Alzare `max_connections` invece di introdurre un pool: ogni connessione consuma memoria.

## Verifiche finali e criteri di successo

- [ ] Nessuna sessione in attesa di lock da più di qualche secondo.
- [ ] Numero di connessioni stabilmente sotto l'80% di `max_connections`.

## Rollback

Diagnostica senza modifiche. `pg_terminate_backend` non si annulla: la transazione della sessione terminata va in rollback.

## Escalation

DBA per lock su DDL o VACUUM; team applicativo per gestione del pool e delle transazioni.
