---
id: term-mongo-wiredtiger-cache
kind: term
title: "Cache WiredTiger"
tech: ["mongodb"]
tags: ["performance", "memory"]
links: ["mongo-troubleshooting"]
sources:
  - title: "MongoDB docs — WiredTiger Storage Engine"
    url: https://www.mongodb.com/docs/manual/core/wiredtiger/
last_reviewed: 2026-12-17
---

La memoria in cui il motore WiredTiger mantiene dati e indici in uso; di default circa il 50% della RAM meno 1 GB.

## Esempio

`db.serverStatus().wiredTiger.cache` mostra byte in cache e byte modificati non ancora scritti su disco.

## Rilevanza operativa

Una cache satura o con molte pagine modificate rallenta tutte le operazioni; in container il limite va calcolato sulla memoria del container.
