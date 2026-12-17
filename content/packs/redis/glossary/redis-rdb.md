---
id: term-redis-rdb
kind: term
title: "RDB"
aliases: ["snapshot Redis"]
tech: ["redis"]
tags: ["persistence", "backup"]
links: ["redis-persistence"]
sources:
  - title: "Redis docs — Redis persistence"
    url: https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/
last_reviewed: 2026-12-17
---

Snapshot periodico del dataset in un file compatto, creato da un processo figlio con fork.

## Esempio

`save 3600 1 300 100 60 10000` crea uno snapshot secondo il numero di modifiche nel tempo.

## Rilevanza operativa

Si perde quanto scritto dopo l'ultimo snapshot; il fork richiede memoria aggiuntiva sotto carico di scritture.
