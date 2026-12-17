---
id: term-wal
kind: term
title: "WAL (Write-Ahead Log)"
aliases: ["WAL", "write-ahead log", "log delle transazioni"]
tech: ["postgresql", "backup"]
tags: ["wal", "replication", "pitr"]
links: ["term-pitr", "UNI-PG-001"]
sources:
  - title: "PostgreSQL docs — Continuous Archiving and Point-in-Time Recovery"
    url: https://www.postgresql.org/docs/current/continuous-archiving.html
last_reviewed: 2026-12-17
---

Registro sequenziale in cui PostgreSQL scrive ogni modifica prima di applicarla ai file dei dati. Garantisce la durabilità dopo un crash ed è la base di replica fisica e Point-in-Time Recovery.

## Esempio

Con `archive_mode = on` e un `archive_command` che copia ogni segmento WAL su object storage, un backup di base più i segmenti archiviati permettono di ricostruire il database a un istante qualsiasi successivo al backup.

## Rilevanza operativa

Un archivio WAL incompleto rende inutilizzabile il PITR oltre il primo segmento mancante: va monitorato (`pg_stat_archiver`). Un WAL che cresce senza essere archiviato o consumato da uno slot di replica può riempire il disco e fermare il database.
