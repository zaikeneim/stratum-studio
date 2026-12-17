---
id: term-pitr
kind: term
title: "PITR (Point-in-Time Recovery)"
aliases: ["Point-in-Time Recovery", "recovery temporale"]
tech: ["postgresql", "mongodb", "backup"]
tags: ["wal", "restore", "dr"]
links: ["term-wal", "term-oplog", "term-rpo-rto", "UNI-PG-002"]
sources:
  - title: "PostgreSQL docs — Continuous Archiving and Point-in-Time Recovery"
    url: https://www.postgresql.org/docs/current/continuous-archiving.html
last_reviewed: 2026-12-17
---

Ripristino a un istante preciso, ottenuto combinando un backup fisico di base con la riproduzione dei log delle transazioni (WAL in PostgreSQL, oplog in MongoDB) fino al momento scelto.

## Esempio

Una `DROP TABLE` eseguita per errore alle 14:32:10: si ripristina il backup di base in un ambiente isolato e si imposta `recovery_target_time = '14:32:00'`, recuperando tutti i dati fino a dieci secondi prima.

## Rilevanza operativa

Il PITR riduce l'RPO a pochi secondi ma allunga l'RTO: bisogna ripristinare il backup e riprodurre tutto il log accumulato. Va provato periodicamente, perché un singolo segmento mancante lo interrompe. Il ripristino si fa in un ambiente separato, poi si copiano i dati o si promuove l'istanza.
