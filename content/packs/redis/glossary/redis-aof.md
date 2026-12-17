---
id: term-redis-aof
kind: term
title: "AOF"
aliases: ["append only file"]
tech: ["redis"]
tags: ["persistence"]
links: ["redis-persistence"]
sources:
  - title: "Redis docs — Redis persistence"
    url: https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/
last_reviewed: 2026-12-17
---

Registro di tutte le scritture, riapplicato al riavvio; la durabilità dipende da `appendfsync` (`always`, `everysec`, `no`).

## Esempio

`appendonly yes` con `appendfsync everysec`: perdita massima di circa un secondo.

## Rilevanza operativa

Le riscritture periodiche usano il fork come RDB; `aof_last_write_status` in `INFO persistence` segnala errori di scrittura.
