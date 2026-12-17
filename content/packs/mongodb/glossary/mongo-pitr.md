---
id: term-mongo-pitr
kind: term
title: "Point-in-time recovery MongoDB"
aliases: ["PITR"]
tech: ["mongodb"]
tags: ["backup", "disaster-recovery"]
links: ["mongo-backup-restore"]
sources:
  - title: "MongoDB docs — Backup Methods"
    url: https://www.mongodb.com/docs/manual/core/backups/
last_reviewed: 2026-12-17
---

Il ripristino del database a un istante preciso, ottenuto da un backup completo più l'oplog continuo fino a quell'istante.

## Esempio

Ripristino a un istante prima di una cancellazione errata delle 14:32, in un ambiente isolato.

## Rilevanza operativa

Richiede di conservare l'oplog senza interruzioni fra un backup e il successivo; la finestra dell'oplog va confrontata con l'RPO.
