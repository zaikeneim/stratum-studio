---
id: term-mongo-read-preference
kind: term
title: "Read preference"
tech: ["mongodb"]
tags: ["replication", "consistency"]
links: ["mongo-replica-set-concerns"]
sources:
  - title: "MongoDB docs — Read Preference"
    url: https://www.mongodb.com/docs/manual/core/read-preference/
last_reviewed: 2026-12-17
---

Indica al driver da quale membro del replica set leggere: `primary`, `primaryPreferred`, `secondary`, `secondaryPreferred` o `nearest`.

## Esempio

Una dashboard usa `secondaryPreferred` con `maxStalenessSeconds=90`; il servizio ordini legge dal primary.

## Rilevanza operativa

Le letture dai secondary possono restituire dati vecchi e tolgono capacità ai membri che devono subentrare in un failover.
