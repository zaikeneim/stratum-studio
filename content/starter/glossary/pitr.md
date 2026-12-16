---
id: term-pitr
kind: term
title: PITR (Point-in-Time Recovery)
aliases: [Point-in-Time Recovery, recovery temporale]
tech: [postgresql, backup]
tags: [wal, restore, dr]
---

Tecnica di ripristino che combina un backup fisico di base (`pg_basebackup`) con la riproduzione continua dei log delle transazioni (WAL in PostgreSQL, oplog in MongoDB) fino a un istante esatto scelto dall'operatore (es. pochi secondi prima di una cancellazione accidentale).
