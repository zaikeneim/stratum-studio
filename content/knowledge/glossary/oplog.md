---
id: term-oplog
kind: term
title: "Oplog"
aliases: ["operation log", "oplog MongoDB"]
tech: ["mongodb", "backup"]
tags: ["replication", "pitr"]
links: ["term-replica-set", "UNI-MONGO-001", "UNI-MONGO-002"]
sources:
  - title: "MongoDB docs — Replica Set Oplog"
    url: https://www.mongodb.com/docs/manual/core/replica-set-oplog/
last_reviewed: 2026-12-17
---

Collection speciale (`local.oplog.rs`) in cui il primary di un replica set MongoDB registra ogni operazione di scrittura; i secondary la leggono e la riapplicano per restare allineati.

## Esempio

`mongodump --oplog` include le operazioni avvenute durante il dump, e `mongorestore --oplogReplay` le riapplica: il risultato è consistente all'istante di fine dump.

## Rilevanza operativa

L'oplog ha dimensione fissa: la sua *finestra* (tempo coperto) decide quanto può restare indietro un secondary prima di dover essere risincronizzato da zero, e quanto indietro si può fare un recovery basato sull'oplog. Va controllata con `rs.printReplicationInfo()`.
