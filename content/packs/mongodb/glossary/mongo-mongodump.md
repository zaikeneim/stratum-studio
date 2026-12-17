---
id: term-mongo-mongodump
kind: term
title: "mongodump"
tech: ["mongodb"]
tags: ["backup"]
links: ["mongo-backup-restore"]
sources:
  - title: "MongoDB Database Tools — mongodump"
    url: https://www.mongodb.com/docs/database-tools/mongodump/
last_reviewed: 2026-12-17
---

Lo strumento di backup logico che esporta i documenti in formato BSON; con `--oplog` su un replica set produce un dump consistente all'istante di fine dump.

## Esempio

`mongodump --config /etc/mongo-backup/uri.yaml --oplog --gzip --archive=...` con le credenziali in un file protetto.

## Rilevanza operativa

Adatto a deployment piccoli; su cluster sharded e grandi volumi si usano snapshot coordinati o servizi di backup gestiti.
