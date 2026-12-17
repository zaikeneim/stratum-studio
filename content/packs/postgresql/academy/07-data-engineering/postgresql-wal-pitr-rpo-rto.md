---
id: data-postgresql-wal-pitr-rpo-rto
kind: lesson
title: "PostgreSQL: backup logici, WAL, PITR e verifica di RPO/RTO"
track: track-07
order: 1
level: intermedio
skill_level: L3
diataxis: disaster-recovery
tech: [postgresql, backup]
tags: [pitr, wal, rpo, rto, dr]
sources:
  - title: PostgreSQL docs — Continuous Archiving and Point-in-Time Recovery (PITR)
    url: https://www.postgresql.org/docs/current/continuous-archiving.html
---

## Un backup non testato non è un backup

Un `pg_dump` notturno può proteggere un database piccolo, ma comporta un **RPO teorico di 24 ore** (tutto ciò che viene scritto tra il dump e il guasto va perso) e tempi di restore lunghi all'aumentare dei GB.

## Dump logico vs PITR fisico

| Metodo | RPO teorico | Protezione da `DROP TABLE` | Costo operativo |
|---|---|---|---|
| `pg_dump -Fc` giornaliero | 24 ore | Solo fino all'ultimo dump | Basso |
| `pg_basebackup` + archiviazione WAL (PITR) | Minuti (intervallo WAL) | Sì, fermando il recovery prima dell'errore (`recovery_target_time`) | Medio |

## Verifica oggettiva

Usa **Backup & DR Studio** e il **Backup Validation Lab** per misurare davvero RPO (timestamp dell'ultima scrittura confermata recuperata) e RTO (tempo dall'evento al test funzionale superato), verificando conteggi, checksum, FK, indici e permessi.

## Autovalutazione

1. Perché la sola frequenza del backup non basta a certificare l'RTO?
2. Come permette il PITR di recuperare una tabella cancellata per errore alle 14:32?
