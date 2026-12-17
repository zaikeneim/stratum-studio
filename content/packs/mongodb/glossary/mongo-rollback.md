---
id: term-mongo-rollback
kind: term
title: "Rollback di MongoDB"
aliases: ["rollback del replica set"]
tech: ["mongodb"]
tags: ["replication", "data-loss"]
links: ["mongo-replica-set-concerns"]
sources:
  - title: "MongoDB docs — Rollbacks During Replica Set Failover"
    url: https://www.mongodb.com/docs/manual/core/replica-set-rollbacks/
last_reviewed: 2026-12-17
---

L'annullamento, su un ex primary che rientra nel replica set, delle scritture che aveva accettato ma non replicato sulla maggioranza prima del failover.

## Esempio

Le scritture annullate vengono salvate in file BSON nella cartella `rollback` della directory dati.

## Rilevanza operativa

Si evita con `w: "majority"`; dopo un failover i file di rollback vanno esaminati, perché contengono scritture confermate con livelli più deboli.
