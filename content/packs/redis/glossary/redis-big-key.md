---
id: term-redis-big-key
kind: term
title: "Big key"
tech: ["redis"]
tags: ["troubleshooting", "memory"]
links: ["redis-troubleshooting"]
sources:
  - title: "Redis docs — redis-cli"
    url: https://redis.io/docs/latest/develop/tools/cli/
last_reviewed: 2026-12-17
---

Una chiave con un valore molto grande, come un sorted set di milioni di elementi o una stringa di decine di MB.

## Esempio

`redis-cli --bigkeys -i 0.1` su una replica trova le chiavi più grandi per tipo.

## Rilevanza operativa

Lettura, cancellazione con `DEL` e migrazione bloccano il thread principale; si cancellano con `UNLINK` e si ridisegnano in chiavi più piccole.
