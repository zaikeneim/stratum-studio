---
id: "UNI-PG-001"
kind: "procedure"
runbook_type: "universal"
approval: "under-review"
validation: "draft"
version: "0.1.0"
last_reviewed: "2026-12-15"
title: "Backup logico PostgreSQL con pg_dump e oggetti globali"
domain: "postgresql/backup"
category: "backup"
risk: "read-only"
environments: ["lab", "dev", "staging", "prod"]
versions: ["PostgreSQL 13+", "pg_dump della stessa major del server o successiva"]
tech: ["postgresql"]
tags: ["pg_dump", "pg_dumpall", "backup"]
permissions: ["Ruolo con SELECT su tutte le tabelle da salvare (es. membro di pg_read_all_data)", "Per i globali: superuser o ruolo con accesso a pg_authid; altrimenti usare --no-role-passwords"]
prerequisites: ["Spazio disco sufficiente sulla destinazione", "Password fornita tramite ~/.pgpass o variabile PGPASSWORD dell'ambiente dell'operatore, mai sulla riga di comando"]
rollback: "Non modifica il database. Il file di backup si elimina se non serve."
sources: [{"title": "PostgreSQL docs — pg_dump", "url": "https://www.postgresql.org/docs/current/app-pgdump.html"}, {"title": "PostgreSQL docs — pg_dumpall", "url": "https://www.postgresql.org/docs/current/app-pg-dumpall.html"}, {"title": "PostgreSQL docs — SQL Dump", "url": "https://www.postgresql.org/docs/current/backup-dump.html"}]
---

## Scopo

Produrre un backup logico consistente di un database PostgreSQL e degli oggetti globali (ruoli, tablespace) necessari a ripristinarlo.

## Quando usarla

Backup prima di una modifica rischiosa, migrazione tra versioni o piattaforme, copia di un database per test. Non sostituisce il backup fisico con WAL archiving quando serve un recupero a un istante preciso.

## Checklist preliminare

- [ ] Dimensione del database nota (`SELECT pg_size_pretty(pg_database_size('<db>'));`).
- [ ] Versione di pg_dump uguale o successiva a quella del server.
- [ ] Destinazione con spazio e permessi corretti, cifrata se esce dalla macchina.

## Procedura

1. Backup in formato custom (compresso, ripristinabile in modo selettivo e in parallelo).

```
pg_dump -h <host> -p 5432 -U <utente> -d <db> -Fc -f <db>-$(date +%F).dump
```

Per database grandi, formato directory con job paralleli:

```
pg_dump -h <host> -U <utente> -d <db> -Fd -j 4 -f <db>-$(date +%F).dir
```

2. Oggetti globali: ruoli e tablespace non fanno parte di pg_dump.

```
pg_dumpall -h <host> -U <utente> --globals-only -f globals-$(date +%F).sql
```

3. Verifica che l'archivio sia leggibile ed elenchi gli oggetti attesi.

```
pg_restore --list <db>-$(date +%F).dump | head -50
```

## Output atteso e interpretazione

- pg_dump termina con codice 0 senza output: backup completato.
- `pg_restore --list` mostra la TOC: tabelle, indici, vincoli. Un errore qui significa archivio corrotto o incompleto.
- Il dump è consistente al momento dell'avvio (snapshot di transazione), anche se il database è in uso.

## Errori frequenti

- Salvare solo il database dimenticando i ruoli: il restore fallisce sui GRANT.
- Usare il formato plain per database grandi: niente restore selettivo né parallelo.
- Passare la password nella stringa di connessione: finisce nella cronologia della shell.
- Considerare valido un backup mai ripristinato: vedere UNI-PG-002.

## Verifiche finali e criteri di successo

- [ ] File di backup e globali presenti, con dimensione plausibile.
- [ ] `pg_restore --list` eseguito senza errori.
- [ ] Backup registrato (data, origine, dimensione, checksum `sha256sum`).

## Rollback

Procedura in sola lettura sul database: nulla da annullare. Un dump lungo mantiene uno snapshot aperto che può ritardare il VACUUM: interromperlo con Ctrl+C se impatta la produzione.

## Escalation

DBA se il dump fallisce per permessi o lock (`lock_timeout`), o se la durata supera la finestra di backup: valutare backup fisico.
